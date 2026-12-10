import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { and, eq } from 'drizzle-orm';
import { schema, withTenant } from '@lubriflow/db';
import { uuidv7 } from '@lubriflow/domain';
import type { BillingProvider } from '../src/modules/billing/provider.ts';
import { monitorDeadlines, sendDocument } from '../src/modules/billing/sunat.ts';
import { Queues } from '../src/infra/queue.ts';
import { api, createTenant, login, setupApp, truncateAll, type Fixture } from './helpers.ts';

const { app, deps, close } = setupApp();
const {
  terminal,
  documentSeries,
  cashSession,
  cashMovement,
  sale,
  saleLine,
  payment,
  electronicDocument,
  alert,
  outbox,
  accountReceivable,
} = schema;
let f: Fixture;
let token: string;
let call: ReturnType<typeof api>;
let terminalId: string;

beforeAll(async () => {
  await truncateAll();
  f = await createTenant(deps.db);
  token = (await login(app, f.owner.email, f.owner.password)).token;
  call = api(app, token, f.branchId);
  terminalId = uuidv7();
  await withTenant(deps.db, f.tenantId, (tx) =>
    tx.insert(terminal).values({ id: terminalId, tenantId: f.tenantId, branchId: f.branchId, name: 'Caja 1' }),
  );
});
afterAll(close);

const T = () => f.tenantId;

async function seedSeries(docType: string, code: string) {
  const id = uuidv7();
  await withTenant(deps.db, T(), (tx) =>
    tx.insert(documentSeries).values({ id, tenantId: T(), branchId: f.branchId, terminalId, docType, code }),
  );
  return id;
}

async function seedSession(openingFloatCents = 1000) {
  const id = uuidv7();
  await withTenant(deps.db, T(), (tx) =>
    tx.insert(cashSession).values({
      id,
      tenantId: T(),
      branchId: f.branchId,
      terminalId,
      status: 'open',
      openingFloatCents,
      openedBy: f.owner.id,
      openedAt: new Date(),
    }),
  );
  return id;
}

async function seedSale(
  sessionId: string,
  seriesId: string,
  o: { total?: number; status?: string; number?: number; issueTs?: Date; docType?: string } = {},
) {
  const saleId = uuidv7();
  const docId = uuidv7();
  const total = o.total ?? 5000;
  const base = Math.round(total / 1.18);
  await withTenant(deps.db, T(), async (tx) => {
    await tx.insert(sale).values({
      id: saleId,
      tenantId: T(),
      branchId: f.branchId,
      terminalId,
      sessionId,
      grossCents: total,
      totalCents: total,
      baseCents: base,
      igvCents: total - base,
      createdBy: f.owner.id,
      clientTs: new Date(),
    });
    await tx.insert(saleLine).values({
      id: uuidv7(),
      tenantId: T(),
      branchId: f.branchId,
      saleId,
      itemKind: 'service',
      refId: uuidv7(),
      description: 'Cambio de aceite',
      qty: 1,
      unitPriceCents: total,
      totalCents: total,
    });
    await tx.insert(electronicDocument).values({
      id: docId,
      tenantId: T(),
      branchId: f.branchId,
      terminalId,
      saleId,
      seriesId,
      docType: o.docType ?? 'boleta',
      series: 'B001',
      number: o.number ?? 1,
      issueTs: o.issueTs ?? new Date(),
      customerName: 'Cliente',
      totalCents: total,
      baseCents: base,
      igvCents: total - base,
      sunatStatus: o.status ?? 'queued',
    });
  });
  return { saleId, docId };
}

const docStatus = async (id: string) =>
  (
    await withTenant(deps.db, T(), (tx) => tx.select().from(electronicDocument).where(eq(electronicDocument.id, id)))
  )[0]!;

const boletaSeriesId = async () =>
  (await withTenant(deps.db, T(), (tx) => tx.select().from(documentSeries).where(eq(documentSeries.code, 'B001'))))[0]!
    .id;

describe('cash session close', () => {
  it('computes expected per method, difference and raises an alert; closing twice is 409', async () => {
    const sessionId = await seedSession(1000);
    const { saleId } = await seedSale(sessionId, uuidv7(), { number: 100 });
    await withTenant(deps.db, T(), async (tx) => {
      await tx.insert(payment).values(
        [
          { method: 'cash', amountCents: 3000 },
          { method: 'yape', amountCents: 2000 },
        ].map((p) => ({
          id: uuidv7(),
          tenantId: T(),
          branchId: f.branchId,
          saleId,
          sessionId,
          clientTs: new Date(),
          ...p,
        })),
      );
      await tx.insert(cashMovement).values(
        [
          { direction: 'in', amountCents: 500 },
          { direction: 'out', amountCents: 200 },
        ].map((m) => ({
          id: uuidv7(),
          tenantId: T(),
          branchId: f.branchId,
          sessionId,
          category: 'otros',
          actorId: f.owner.id,
          clientTs: new Date(),
          ...m,
        })),
      );
    });
    const res = await call.post(`/api/pos/cash-sessions/${sessionId}/close`, {
      countedCents: { cash: 4200, yape: 2000 },
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { expected: Record<string, number>; differenceCents: number };
    expect(json.expected).toMatchObject({ cash: 4300, yape: 2000, plin: 0, card: 0, transfer: 0 });
    expect(json.differenceCents).toBe(-100);
    const alerts = await withTenant(deps.db, T(), (tx) =>
      tx.select().from(alert).where(eq(alert.kind, 'cash_difference')),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.severity).toBe('warning');
    const again = await call.post(`/api/pos/cash-sessions/${sessionId}/close`, { countedCents: { cash: 1 } });
    expect(again.status).toBe(409);
  });
});

describe('series admin', () => {
  it('validates the code, uniqueness and one active series per terminal and type', async () => {
    const bad = await call.post('/api/admin/series', { terminalId, docType: 'boleta', code: 'F001' });
    expect(bad.status).toBe(422);
    const badNc = await call.post('/api/admin/series', { terminalId, docType: 'nc_f', code: 'BC01' });
    expect(badNc.status).toBe(422);
    const ok = await call.post('/api/admin/series', { terminalId, docType: 'factura', code: 'F001' });
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { lastNumber: number }).lastNumber).toBe(0);
    const taken = await call.post('/api/admin/series', { terminalId, docType: 'factura', code: 'F001' });
    expect(taken.status).toBe(409);
    expect(((await taken.json()) as { error: string }).error).toBe('SERIES_TAKEN');
    const exists = await call.post('/api/admin/series', { terminalId, docType: 'factura', code: 'F002' });
    expect(exists.status).toBe(409);
    expect(((await exists.json()) as { error: string }).error).toBe('SERIES_EXISTS');
    // concurrent creations: the unique indexes turn the race into 409s, never 500
    const t2 = uuidv7();
    await withTenant(deps.db, T(), (tx) =>
      tx.insert(terminal).values({ id: t2, tenantId: T(), branchId: f.branchId, name: 'Caja 2' }),
    );
    const race = await Promise.all(
      ['B7A1', 'B7A2', 'B7A3', 'B7A4'].map((code) =>
        call.post('/api/admin/series', { terminalId: t2, docType: 'boleta', code }),
      ),
    );
    expect(race.filter((r) => r.status === 201)).toHaveLength(1);
    expect(race.filter((r) => r.status === 409)).toHaveLength(3);
    const same = await Promise.all(
      [1, 2, 3].map(() => call.post('/api/admin/series', { terminalId: t2, docType: 'nc_b', code: 'BR01' })),
    );
    expect(same.filter((r) => r.status === 201)).toHaveLength(1);
    expect(same.every((r) => r.status === 201 || r.status === 409)).toBe(true);
    const missing = await call.post('/api/admin/series', { terminalId: uuidv7(), docType: 'boleta', code: 'B009' });
    expect(missing.status).toBe(404);
  });
});

describe('credit notes', () => {
  it('numbers sequentially, credits the sale, writes the outbox row; queued original is 409', async () => {
    const bSeries = await seedSeries('boleta', 'B001');
    await seedSeries('nc_b', 'BC01');
    const sessionId = await seedSession();
    const a = await seedSale(sessionId, bSeries, { status: 'accepted', number: 1 });
    const b = await seedSale(sessionId, bSeries, { status: 'accepted', number: 2 });
    const q = await seedSale(sessionId, bSeries, { status: 'queued', number: 3 });

    const r1 = await call.post('/api/pos/credit-notes', { documentId: a.docId, reason: 'Error de cobro' });
    expect(r1.status).toBe(201);
    const nc1 = (await r1.json()) as { id: string; number: number; docType: string; modifiesId: string };
    expect(nc1).toMatchObject({ number: 1, docType: 'nc_b', modifiesId: a.docId });
    await withTenant(deps.db, T(), (tx) =>
      tx.insert(payment).values({
        id: uuidv7(),
        tenantId: T(),
        branchId: f.branchId,
        saleId: b.saleId,
        sessionId,
        method: 'cash',
        amountCents: 5000,
        clientTs: new Date(),
      }),
    );
    const r2 = await call.post('/api/pos/credit-notes', {
      documentId: b.docId,
      reason: 'Devolución',
      refundSessionId: sessionId,
    });
    expect(((await r2.json()) as { number: number }).number).toBe(2);

    await withTenant(deps.db, T(), async (tx) => {
      const [s] = await tx.select().from(sale).where(eq(sale.id, a.saleId));
      expect(s!.status).toBe('credited');
      const ob = await tx
        .select()
        .from(outbox)
        .where(and(eq(outbox.topic, 'sunat-send'), eq(outbox.jobId, nc1.id)));
      expect(ob).toHaveLength(1);
      const mv = await tx.select().from(cashMovement).where(eq(cashMovement.category, 'devolucion'));
      expect(mv).toHaveLength(1);
      expect(mv[0]!.amountCents).toBe(5000);
    });

    const rq = await call.post('/api/pos/credit-notes', { documentId: q.docId, reason: 'No aceptado' });
    expect(rq.status).toBe(409);
    expect(((await rq.json()) as { error: string }).error).toBe('NOT_ACCEPTED');

    // a second credit note for the same document is refused
    const again = await call.post('/api/pos/credit-notes', { documentId: a.docId, reason: 'Otra vez' });
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toBe('ALREADY_CREDITED');
  });

  it('closes the receivable of a credit sale and refunds only the cash portion', async () => {
    const bSeries = await boletaSeriesId();
    const sessionId = await seedSession();
    const c = await seedSale(sessionId, bSeries, { status: 'accepted', number: 20, total: 5000 });
    const customerId = uuidv7();
    await withTenant(deps.db, T(), async (tx) => {
      await tx.update(sale).set({ onCredit: true, customerId }).where(eq(sale.id, c.saleId));
      await tx.insert(payment).values(
        [
          { method: 'cash', amountCents: 1000 },
          { method: 'yape', amountCents: 500 },
        ].map((p) => ({
          id: uuidv7(),
          tenantId: T(),
          branchId: f.branchId,
          saleId: c.saleId,
          sessionId,
          clientTs: new Date(),
          ...p,
        })),
      );
      await tx.insert(accountReceivable).values({
        id: uuidv7(),
        tenantId: T(),
        branchId: f.branchId,
        customerId,
        saleId: c.saleId,
        amountCents: 3500,
        balanceCents: 3500,
        dueDate: new Date(Date.now() + 86_400_000),
      });
    });
    const res = await call.post('/api/pos/credit-notes', {
      documentId: c.docId,
      reason: 'Anulación crédito',
      refundSessionId: sessionId,
    });
    expect(res.status).toBe(201);
    await withTenant(deps.db, T(), async (tx) => {
      const [ar] = await tx.select().from(accountReceivable).where(eq(accountReceivable.saleId, c.saleId));
      expect(ar).toMatchObject({ balanceCents: 0, status: 'paid' });
      const mv = await tx.select().from(cashMovement).where(eq(cashMovement.sessionId, sessionId));
      expect(mv).toHaveLength(1);
      expect(mv[0]!.amountCents).toBe(1000);
    });
    // a fully credited sale cannot be credited again, even when the NC document was rejected
    const [ncDoc] = await withTenant(deps.db, T(), (tx) =>
      tx.select().from(electronicDocument).where(eq(electronicDocument.modifiesId, c.docId)),
    );
    await withTenant(deps.db, T(), (tx) =>
      tx.update(electronicDocument).set({ sunatStatus: 'rejected' }).where(eq(electronicDocument.id, ncDoc!.id)),
    );
    const again = await call.post('/api/pos/credit-notes', { documentId: c.docId, reason: 'Reintento' });
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toBe('ALREADY_CREDITED');
  });
});

describe('sunat sendDocument', () => {
  let seriesId: string;
  let sessionId: string;
  beforeAll(async () => {
    seriesId = await boletaSeriesId();
    sessionId = await seedSession();
  });

  it('accepts and is idempotent', async () => {
    const { docId } = await seedSale(sessionId, seriesId, { number: 50 });
    await sendDocument(deps, { tenantId: T(), documentId: docId });
    const d = await docStatus(docId);
    expect(d.sunatStatus).toBe('accepted');
    expect(d.cdr).toContain('MOCK-CDR');
    expect(d.attempts).toBe(1);
    expect(await sendDocument(deps, { tenantId: T(), documentId: docId })).toEqual({ skipped: true });
  });

  it('rejects a 13-cent document and raises an alert', async () => {
    const { docId } = await seedSale(sessionId, seriesId, { number: 51, total: 13 });
    await sendDocument(deps, { tenantId: T(), documentId: docId });
    expect((await docStatus(docId)).sunatStatus).toBe('rejected');
    const alerts = await withTenant(deps.db, T(), (tx) =>
      tx.select().from(alert).where(eq(alert.kind, 'sunat_rejected')),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.severity).toBe('critical');
  });

  it('retries transient errors until accepted', async () => {
    const { docId } = await seedSale(sessionId, seriesId, { number: 52 });
    let calls = 0;
    const flaky: BillingProvider = {
      name: 'flaky',
      send: async () =>
        ++calls <= 2 ? { status: 'transient_error', message: 'timeout' } : { status: 'accepted', cdr: 'CDR' },
    };
    const d2 = { ...deps, billing: flaky };
    await expect(sendDocument(d2, { tenantId: T(), documentId: docId })).rejects.toThrow();
    expect((await docStatus(docId)).sunatStatus).toBe('error');
    await expect(sendDocument(d2, { tenantId: T(), documentId: docId })).rejects.toThrow();
    expect((await docStatus(docId)).sunatStatus).toBe('error');
    await sendDocument(d2, { tenantId: T(), documentId: docId });
    const d = await docStatus(docId);
    expect(d.sunatStatus).toBe('accepted');
    expect(d.attempts).toBe(3);
  });

  it('treats a recent sending document as in flight and takes over a stale one', async () => {
    const recent = await seedSale(sessionId, seriesId, { number: 70, status: 'sending' });
    expect(await sendDocument(deps, { tenantId: T(), documentId: recent.docId })).toEqual({ skipped: true });
    expect((await docStatus(recent.docId)).sunatStatus).toBe('sending');
    expect((await docStatus(recent.docId)).attempts).toBe(0);
    await withTenant(deps.db, T(), (tx) =>
      tx
        .update(electronicDocument)
        .set({ updatedAt: new Date(Date.now() - 6 * 60_000) })
        .where(eq(electronicDocument.id, recent.docId)),
    );
    await sendDocument(deps, { tenantId: T(), documentId: recent.docId });
    expect((await docStatus(recent.docId)).sunatStatus).toBe('accepted');
  });

  it('skips a document whose row is locked by another sender', async () => {
    const { docId } = await seedSale(sessionId, seriesId, { number: 71 });
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const ready = new Promise<void>((r) => (locked = r));
    const holder = withTenant(deps.db, T(), async (tx) => {
      await tx.select().from(electronicDocument).where(eq(electronicDocument.id, docId)).for('update');
      locked();
      await hold;
    });
    await ready;
    try {
      expect(await sendDocument(deps, { tenantId: T(), documentId: docId })).toEqual({ skipped: true });
    } finally {
      release();
      await holder;
    }
    expect((await docStatus(docId)).attempts).toBe(0);
    await sendDocument(deps, { tenantId: T(), documentId: docId });
    expect((await docStatus(docId)).sunatStatus).toBe('accepted');
  });

  it('voids the original when its credit note is accepted', async () => {
    const orig = await seedSale(sessionId, seriesId, { number: 53, status: 'accepted' });
    const res = await call.post('/api/pos/credit-notes', { documentId: orig.docId, reason: 'Anulación' });
    const nc = (await res.json()) as { id: string };
    await sendDocument(deps, { tenantId: T(), documentId: nc.id });
    expect((await docStatus(nc.id)).sunatStatus).toBe('accepted');
    expect((await docStatus(orig.docId)).sunatStatus).toBe('voided');
  });
});

describe('sunat monitorDeadlines', () => {
  it('alerts once for a document close to its deadline', async () => {
    const seriesId = await boletaSeriesId();
    const sessionId = await seedSession();
    const { docId } = await seedSale(sessionId, seriesId, {
      number: 60,
      issueTs: new Date(Date.now() - 3 * 86_400_000),
    });
    const stub = { ...deps, queues: { requeue: async () => {} } } as unknown as typeof deps;
    await monitorDeadlines(stub);
    await monitorDeadlines(stub);
    const alerts = await withTenant(deps.db, T(), (tx) =>
      tx
        .select()
        .from(alert)
        .where(eq(alert.dedupeKey, `sunat_deadline:${docId}`)),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: 'sunat_deadline', severity: 'critical' });
  });

  it('requeues stuck sending documents (older than 10 minutes) but not fresh ones', async () => {
    const seriesId = await boletaSeriesId();
    const sessionId = await seedSession();
    const stuck = await seedSale(sessionId, seriesId, { number: 61, status: 'sending' });
    const fresh = await seedSale(sessionId, seriesId, { number: 62, status: 'sending' });
    await withTenant(deps.db, T(), (tx) =>
      tx
        .update(electronicDocument)
        .set({ updatedAt: new Date(Date.now() - 11 * 60_000) })
        .where(eq(electronicDocument.id, stuck.docId)),
    );
    const requeued: string[] = [];
    const stub = {
      ...deps,
      queues: { requeue: async (_t: string, id: string) => void requeued.push(id) },
    } as unknown as typeof deps;
    await monitorDeadlines(stub);
    expect(requeued).toContain(stuck.docId);
    expect(requeued).not.toContain(fresh.docId);
  });
});

describe('queue requeue', () => {
  it('re-adds a job whose id is already failed', async () => {
    const queues = new Queues('redis://127.0.0.1:63791');
    const topic = `requeue-test-${uuidv7()}`;
    const q = queues.queue(topic);
    const jobId = uuidv7();
    await new Promise((r) => setTimeout(r, 300));
    const conn = new Redis('redis://127.0.0.1:63791', { maxRetriesPerRequest: null });
    try {
      await q.add(topic, { x: 1 }, { jobId, attempts: 1 });
      const worker = new Worker(
        topic,
        async () => {
          throw new Error('boom');
        },
        { connection: conn },
      );
      await new Promise<void>((resolve) => worker.on('failed', () => resolve()));
      await worker.close();
      expect(await (await q.getJob(jobId))!.getState()).toBe('failed');
      await queues.add(topic, jobId, { x: 2 });
      expect(await (await q.getJob(jobId))!.getState()).toBe('failed'); // plain add is ignored
      await queues.requeue(topic, jobId, { x: 2 });
      const state = await (await q.getJob(jobId))!.getState();
      expect(['waiting', 'active', 'completed']).toContain(state);
    } finally {
      await q.obliterate({ force: true });
      conn.disconnect();
      await queues.close();
    }
  });
});
