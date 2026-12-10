import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { schema, withTenant } from '@lubriflow/db';
import { newTrackingToken, trackingHash, uuidv7 } from '@lubriflow/domain';
import {
  addUser,
  api,
  command,
  createTenant,
  login,
  seedCatalog,
  setupApp,
  truncateAll,
  type Fixture,
} from './helpers.ts';

const { app, deps, close } = setupApp();
let f: Fixture;
let s: Awaited<ReturnType<typeof login>>;
let s2: Awaited<ReturnType<typeof login>>;
let cat: Awaited<ReturnType<typeof seedCatalog>>;
const termA = uuidv7();
const termB = uuidv7();
const termUnbound = uuidv7();
const serA = { boleta: uuidv7(), factura: uuidv7() };
const serB = uuidv7();
const sessA = uuidv7();
const sessB = uuidv7();

type R = { results: { id: string; result: string; rejectCode?: string; detail?: string }[] };
type Sess = Awaited<ReturnType<typeof login>>;
const base = (sess: Sess, actorId = f.owner.id) => ({
  tenantId: f.tenantId,
  branchId: f.branchId,
  deviceId: sess.deviceId,
  actorId,
});
async function send(sess: Sess, ...cmds: ReturnType<typeof command>[]) {
  return ((await (await api(app, sess.token).post('/api/sync/commands', { commands: cmds })).json()) as R).results;
}
const cmd = (type: string, payload: unknown, sess: Sess = s, actorId = f.owner.id) =>
  command(base(sess, actorId), type, payload);

function validRuc(prefix = '2012345678') {
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = w.reduce((a, x, i) => a + x * Number(prefix[i]), 0);
  const r = 11 - (sum % 11);
  return prefix + String(r === 10 ? 0 : r === 11 ? 1 : r);
}

const sale = (o: {
  session?: string;
  series?: string;
  docType?: 'boleta' | 'factura';
  number: number;
  price?: number;
  qty?: number;
  discount?: number;
  approvedBy?: string;
  customerId?: string;
  orderId?: string;
  onCredit?: boolean;
  payments?: unknown[] | 'auto';
  lineKind?: string;
  refId?: string;
}) => {
  const total = (o.price ?? 10000) * (o.qty ?? 1) - (o.discount ?? 0);
  const saleId = uuidv7();
  const documentId = uuidv7();
  return {
    documentId,
    saleId,
    payload: {
      saleId,
      sessionId: o.session ?? sessA,
      orderId: o.orderId ?? null,
      customerId: o.customerId ?? null,
      lines: [
        {
          lineId: uuidv7(),
          kind: o.lineKind ?? 'product',
          refId: o.refId ?? uuidv7(),
          description: 'Item',
          qty: o.qty ?? 1,
          unitPriceCents: o.price ?? 10000,
        },
      ],
      discountCents: o.discount ?? 0,
      discountApprovedBy: o.approvedBy ?? null,
      onCredit: o.onCredit ?? false,
      payments:
        o.payments === 'auto' || o.payments === undefined
          ? [{ paymentId: uuidv7(), method: 'yape', amountCents: total }]
          : o.payments,
      document: {
        documentId,
        docType: o.docType ?? 'boleta',
        seriesId: o.series ?? serA.boleta,
        number: o.number,
      },
    },
  };
};

/** Next expected correlativo of a series (rejected sales consume theirs, ADR-003). */
const nextNo = (seriesId: string) =>
  withTenant(
    deps.db,
    f.tenantId,
    async (tx) =>
      (await tx.select().from(schema.documentSeries).where(eq(schema.documentSeries.id, seriesId)))[0]!.lastNumber + 1,
  );
const docByNumber = (seriesId: string, number: number) =>
  withTenant(
    deps.db,
    f.tenantId,
    async (tx) =>
      (
        await tx
          .select()
          .from(schema.electronicDocument)
          .where(and(eq(schema.electronicDocument.seriesId, seriesId), eq(schema.electronicDocument.number, number)))
      )[0],
  );

async function newCustomer(docType: 'DNI' | 'RUC', docNumber: string, name = 'Cliente') {
  const customerId = uuidv7();
  const r = await send(s, cmd('UpsertCustomer', { customerId, docType, docNumber, name }));
  expect(r[0]?.result).toBe('applied');
  return customerId;
}

beforeAll(async () => {
  await truncateAll();
  f = await createTenant(deps.db);
  s = await login(app, f.owner.email, f.owner.password);
  s2 = await login(app, f.owner.email, f.owner.password);
  cat = await seedCatalog(app, s.token, f.branchId);
  await withTenant(deps.db, f.tenantId, async (tx) => {
    const t = { tenantId: f.tenantId, branchId: f.branchId };
    await tx.insert(schema.terminal).values([
      { id: termA, ...t, deviceId: s.deviceId, name: 'Caja 1' },
      { id: termB, ...t, deviceId: s2.deviceId, name: 'Caja 2' },
      { id: termUnbound, ...t, deviceId: null, name: 'Caja 3' },
    ]);
    await tx.insert(schema.documentSeries).values([
      {
        id: serA.boleta,
        tenantId: f.tenantId,
        branchId: f.branchId,
        terminalId: termA,
        docType: 'boleta',
        code: 'B001',
      },
      {
        id: serA.factura,
        tenantId: f.tenantId,
        branchId: f.branchId,
        terminalId: termA,
        docType: 'factura',
        code: 'F001',
      },
      { id: serB, tenantId: f.tenantId, branchId: f.branchId, terminalId: termB, docType: 'boleta', code: 'B002' },
    ]);
  });
});
afterAll(close);

describe('cash sessions', () => {
  it('requires the terminal to be bound to the device and allows one open session', async () => {
    const bad = await send(
      s,
      cmd('OpenCashSession', { sessionId: uuidv7(), terminalId: termUnbound, openingFloatCents: 0 }),
    );
    expect(bad[0]?.rejectCode).toBe('FORBIDDEN_SCOPE');
    const other = await send(
      s,
      cmd('OpenCashSession', { sessionId: uuidv7(), terminalId: termB, openingFloatCents: 0 }),
    );
    expect(other[0]?.rejectCode).toBe('FORBIDDEN_SCOPE');
    const ok = await send(s, cmd('OpenCashSession', { sessionId: sessA, terminalId: termA, openingFloatCents: 5000 }));
    expect(ok[0]?.result).toBe('applied');
    const again = await send(
      s,
      cmd('OpenCashSession', { sessionId: uuidv7(), terminalId: termA, openingFloatCents: 0 }),
    );
    expect(again[0]?.rejectCode).toBe('CASH_SESSION_OPEN');
    const okB = await send(
      s2,
      cmd('OpenCashSession', { sessionId: sessB, terminalId: termB, openingFloatCents: 0 }, s2),
    );
    expect(okB[0]?.result).toBe('applied');
  });

  it('registers cash movements only on an own open session', async () => {
    const mv = (sessionId: string, sess: Sess) =>
      cmd(
        'RegisterCashMovement',
        { movementId: uuidv7(), sessionId, direction: 'out', category: 'gasto', amountCents: 500 },
        sess,
      );
    expect((await send(s, mv(sessA, s)))[0]?.result).toBe('applied');
    expect((await send(s, mv(sessB, s)))[0]?.rejectCode).toBe('CASH_SESSION_REQUIRED');
    expect((await send(s, mv(uuidv7(), s)))[0]?.rejectCode).toBe('CASH_SESSION_REQUIRED');
    const closed = uuidv7();
    await withTenant(deps.db, f.tenantId, (tx) =>
      tx.insert(schema.cashSession).values({
        id: closed,
        tenantId: f.tenantId,
        branchId: f.branchId,
        terminalId: termA,
        status: 'closed',
        openingFloatCents: 0,
        openedBy: f.owner.id,
        openedAt: new Date(Date.now() - 3_600_000),
        closedAt: new Date(Date.now() - 1_800_000),
      }),
    );
    expect((await send(s, mv(closed, s)))[0]?.rejectCode).toBe('CASH_SESSION_REQUIRED');
  });
});

describe('sales and series', () => {
  it('numbers boletas 1, 2 and rejects a gap with an alert; terminals do not clash', async () => {
    const s1 = sale({ number: 1 });
    expect((await send(s, cmd('CreateSale', s1.payload)))[0]?.result).toBe('applied');
    expect((await send(s, cmd('CreateSale', sale({ number: 2 }).payload)))[0]?.result).toBe('applied');
    const gap = await send(s, cmd('CreateSale', sale({ number: 4 }).payload));
    expect(gap[0]?.rejectCode).toBe('SERIES_GAP');
    expect(gap[0]?.detail).toContain('3');
    const alerts = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.alert).where(eq(schema.alert.kind, 'series_gap')),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.severity).toBe('critical');

    const b = await send(s2, cmd('CreateSale', sale({ number: 1, session: sessB, series: serB }).payload, s2));
    expect(b[0]?.result).toBe('applied');
    // a series of another terminal is out of scope
    const wrong = await send(s, cmd('CreateSale', sale({ number: 2, series: serB }).payload));
    expect(wrong[0]?.rejectCode).toBe('FORBIDDEN_SCOPE');

    const docs = await withTenant(deps.db, f.tenantId, (tx) => tx.select().from(schema.electronicDocument));
    expect(docs.map((d) => `${d.series}-${d.number}`).sort()).toEqual(['B001-1', 'B001-2', 'B002-1']);
    const ob = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.outbox).where(eq(schema.outbox.jobId, s1.documentId)),
    );
    expect(ob).toHaveLength(1);
    expect(ob[0]?.topic).toBe('sunat-send');
    const doc = docs.find((d) => d.id === s1.documentId);
    expect(doc?.sunatStatus).toBe('queued');
    expect(doc?.customerName).toBe('CLIENTES VARIOS');
    expect(doc?.customerDocType).toBe('NONE');
  });

  it('checks payments and computes cash change; a rejected sale still consumes its correlativo', async () => {
    expect(await nextNo(serA.boleta)).toBe(3);
    const mismatch = sale({ number: 3, payments: [{ paymentId: uuidv7(), method: 'yape', amountCents: 9000 }] });
    expect((await send(s, cmd('CreateSale', mismatch.payload)))[0]?.rejectCode).toBe('PAYMENT_MISMATCH');
    const voided = await docByNumber(serA.boleta, 3);
    expect(voided?.sunatStatus).toBe('voided');
    expect(voided?.saleId).toBe(mismatch.saleId);
    expect(voided?.reason).toContain('PAYMENT_MISMATCH');
    expect(voided?.totalCents).toBe(0);
    const [rej] = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.alert).where(eq(schema.alert.kind, 'sale_rejected')),
    );
    expect(rej?.severity).toBe('critical');
    expect(rej?.message).toBe('Comprobante B001-3 sin venta: gestionar baja');
    const none = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.sale).where(eq(schema.sale.id, mismatch.saleId)),
    );
    expect(none).toHaveLength(0);

    const lowCash = sale({
      number: 4,
      payments: [{ paymentId: uuidv7(), method: 'cash', amountCents: 10000, receivedCents: 9000 }],
    });
    expect((await send(s, cmd('CreateSale', lowCash.payload)))[0]?.rejectCode).toBe('PAYMENT_MISMATCH');
    expect((await docByNumber(serA.boleta, 4))?.sunatStatus).toBe('voided');
    // reusing a consumed number is a gap now
    const reuse = sale({ number: 4 });
    expect((await send(s, cmd('CreateSale', reuse.payload)))[0]?.rejectCode).toBe('SERIES_GAP');
    const paymentId = uuidv7();
    const ok = sale({ number: 5, payments: [{ paymentId, method: 'cash', amountCents: 10000, receivedCents: 20000 }] });
    expect((await send(s, cmd('CreateSale', ok.payload)))[0]?.result).toBe('applied');
    const [p] = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.payment).where(eq(schema.payment.id, paymentId)),
    );
    expect(p?.changeCents).toBe(10000);
    expect(p?.sessionId).toBe(sessA);
  });

  it('rejects zero totals and discounts equal to gross; bounds prices', async () => {
    const full = sale({ number: await nextNo(serA.boleta), discount: 10000, payments: [] });
    expect((await send(s, cmd('CreateSale', full.payload)))[0]?.rejectCode).toBe('VALIDATION_FAILED');
    const free = sale({ number: await nextNo(serA.boleta), price: 0, payments: [] });
    expect((await send(s, cmd('CreateSale', free.payload)))[0]?.rejectCode).toBe('VALIDATION_FAILED');
    const huge = sale({ number: await nextNo(serA.boleta), price: 100_000_001 });
    expect((await send(s, cmd('CreateSale', huge.payload)))[0]?.rejectCode).toBe('INVALID_COMMAND');
    const many = sale({ number: await nextNo(serA.boleta), qty: 10001 });
    expect((await send(s, cmd('CreateSale', many.payload)))[0]?.rejectCode).toBe('INVALID_COMMAND');
  });

  it('requires identity documents (RN-021, RN-022)', async () => {
    const dniCust = await newCustomer('DNI', '45678912');
    const noRuc = sale({
      number: await nextNo(serA.factura),
      docType: 'factura',
      series: serA.factura,
      customerId: dniCust,
    });
    expect((await send(s, cmd('CreateSale', noRuc.payload)))[0]?.rejectCode).toBe('DOC_REQUIRED');
    const big = sale({ number: await nextNo(serA.boleta), price: 80000 });
    expect((await send(s, cmd('CreateSale', big.payload)))[0]?.rejectCode).toBe('DOC_REQUIRED');
    const bigDni = sale({ number: await nextNo(serA.boleta), price: 80000, customerId: dniCust });
    expect((await send(s, cmd('CreateSale', bigDni.payload)))[0]?.result).toBe('applied');
    const rucCust = await newCustomer('RUC', validRuc(), 'Empresa SAC');
    const fac = sale({
      number: await nextNo(serA.factura),
      docType: 'factura',
      series: serA.factura,
      customerId: rucCust,
    });
    expect((await send(s, cmd('CreateSale', fac.payload)))[0]?.result).toBe('applied');
    const [d] = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.electronicDocument).where(eq(schema.electronicDocument.id, fac.documentId)),
    );
    expect(d?.customerDocType).toBe('RUC');
    expect(d?.customerName).toBe('Empresa SAC');
  });

  it('requires approval for discounts above the ratio (RN-019)', async () => {
    const csh = await addUser(deps.db, f.tenantId, [{ branchId: f.branchId, role: 'CSH' }]);
    const sc = await login(app, csh.email, csh.password);
    const cshId = csh.id;
    const termC = uuidv7();
    const serC = uuidv7();
    const sessC = uuidv7();
    await withTenant(deps.db, f.tenantId, async (tx) => {
      await tx.insert(schema.terminal).values({
        id: termC,
        tenantId: f.tenantId,
        branchId: f.branchId,
        deviceId: sc.deviceId,
        name: 'Caja CSH',
      });
      await tx.insert(schema.documentSeries).values({
        id: serC,
        tenantId: f.tenantId,
        branchId: f.branchId,
        terminalId: termC,
        docType: 'boleta',
        code: 'B003',
      });
    });
    const as = (type: string, payload: unknown) => cmd(type, payload, sc, cshId);
    expect(
      (await send(sc, as('OpenCashSession', { sessionId: sessC, terminalId: termC, openingFloatCents: 0 })))[0]?.result,
    ).toBe('applied');
    const mgrCol = uuidv7();
    await withTenant(deps.db, f.tenantId, (tx) =>
      tx.insert(schema.collaborator).values({
        id: mgrCol,
        tenantId: f.tenantId,
        branchId: f.branchId,
        fullName: 'Gerente',
        role: 'MGR',
      }),
    );
    const opts = { session: sessC, series: serC, discount: 2000 };
    const no = sale({ number: await nextNo(serC), ...opts });
    expect((await send(sc, as('CreateSale', no.payload)))[0]?.rejectCode).toBe('DISCOUNT_NEEDS_APPROVAL');
    const yes = sale({ number: await nextNo(serC), ...opts, approvedBy: mgrCol });
    expect((await send(sc, as('CreateSale', yes.payload)))[0]?.result).toBe('applied');
    const small = sale({ number: await nextNo(serC), session: sessC, series: serC, discount: 500 });
    expect((await send(sc, as('CreateSale', small.payload)))[0]?.result).toBe('applied');
  });

  it('enforces credit limits (RN-027)', async () => {
    const cust = await newCustomer('DNI', '11223344', 'Cliente Crédito');
    await withTenant(deps.db, f.tenantId, (tx) =>
      tx
        .insert(schema.customerCreditLine)
        .values({ id: uuidv7(), tenantId: f.tenantId, customerId: cust, limitCents: 20000 }),
    );
    const n = () =>
      withTenant(
        deps.db,
        f.tenantId,
        async (tx) =>
          (await tx.select().from(schema.documentSeries).where(eq(schema.documentSeries.id, serA.boleta)))[0]!
            .lastNumber + 1,
      );
    const over = sale({ number: await n(), price: 30000, onCredit: true, customerId: cust, payments: [] });
    expect((await send(s, cmd('CreateSale', over.payload)))[0]?.rejectCode).toBe('CREDIT_LIMIT');
    const ok = sale({
      number: await n(),
      price: 15000,
      onCredit: true,
      customerId: cust,
      payments: [{ paymentId: uuidv7(), method: 'cash', amountCents: 5000 }],
    });
    expect((await send(s, cmd('CreateSale', ok.payload)))[0]?.result).toBe('applied');
    const [ar] = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.accountReceivable).where(eq(schema.accountReceivable.saleId, ok.saleId)),
    );
    expect(ar?.balanceCents).toBe(10000);
    const again = sale({ number: await n(), price: 15000, onCredit: true, customerId: cust, payments: [] });
    expect((await send(s, cmd('CreateSale', again.payload)))[0]?.rejectCode).toBe('CREDIT_LIMIT');
    const noCust = sale({ number: await n(), onCredit: true, payments: [] });
    expect((await send(s, cmd('CreateSale', noCust.payload)))[0]?.rejectCode).toBe('VALIDATION_FAILED');
  });

  it('creates no receivable when the credit sale is fully paid', async () => {
    const cust = await newCustomer('DNI', '55667788', 'Pagado');
    await withTenant(deps.db, f.tenantId, (tx) =>
      tx
        .insert(schema.customerCreditLine)
        .values({ id: uuidv7(), tenantId: f.tenantId, customerId: cust, limitCents: 20000 }),
    );
    const full = sale({ number: await nextNo(serA.boleta), onCredit: true, customerId: cust });
    expect((await send(s, cmd('CreateSale', full.payload)))[0]?.result).toBe('applied');
    const ar = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.accountReceivable).where(eq(schema.accountReceivable.saleId, full.saleId)),
    );
    expect(ar).toHaveLength(0);
  });

  it('accepts sales made before the session closed and rejects later ones', async () => {
    const tc = uuidv7();
    const sc = uuidv7();
    const ser = uuidv7();
    const sess = uuidv7();
    const closedAt = new Date(Date.now() - 60_000);
    await withTenant(deps.db, f.tenantId, async (tx) => {
      await tx
        .insert(schema.terminal)
        .values({ id: tc, tenantId: f.tenantId, branchId: f.branchId, deviceId: sc, name: 'Caja tarde' });
      await tx.insert(schema.documentSeries).values({
        id: ser,
        tenantId: f.tenantId,
        branchId: f.branchId,
        terminalId: tc,
        docType: 'boleta',
        code: 'B009',
      });
      await tx.insert(schema.cashSession).values({
        id: sess,
        tenantId: f.tenantId,
        branchId: f.branchId,
        terminalId: tc,
        status: 'closed',
        openingFloatCents: 0,
        openedBy: f.owner.id,
        openedAt: new Date(Date.now() - 3_600_000),
        closedAt,
      });
    });
    const late = login(app, f.owner.email, f.owner.password, sc);
    const sl = await late;
    const at = (when: Date, payload: unknown) =>
      command(base(sl), 'CreateSale', payload, { clientTs: when.toISOString() });
    const before = sale({ session: sess, series: ser, number: 1 });
    const r1 = await send(sl, at(new Date(closedAt.getTime() - 1000), before.payload));
    expect(r1[0]?.result).toBe('applied');
    const [al] = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.alert).where(eq(schema.alert.kind, 'late_sale_after_close')),
    );
    expect(al?.severity).toBe('warning');
    expect(al?.data).toMatchObject({ sessionId: sess, saleId: before.saleId, totalCents: 10000 });
    const after = sale({ session: sess, series: ser, number: 2 });
    const r2 = await send(sl, at(new Date(closedAt.getTime() + 1000), after.payload));
    expect(r2[0]?.rejectCode).toBe('CASH_SESSION_REQUIRED');
  });

  it('delivers a ready order and sets the next service km (RN-015)', async () => {
    const vehicleId = uuidv7();
    const customerId = uuidv7();
    const orderId = uuidv7();
    const itemId = uuidv7();
    const created = await send(
      s,
      cmd('UpsertCustomer', { customerId, docType: 'DNI', docNumber: '71234567', name: 'Juan Pérez' }),
      cmd('UpsertVehicle', { vehicleId, plate: 'POS-101', vehicleType: 'car', customerId }),
      cmd('CreateOrder', {
        orderId,
        vehicleId,
        customerId,
        km: 50000,
        trackingTokenHash: await trackingHash(newTrackingToken()),
        items: [{ itemId, kind: 'service', refId: cat.serviceId, qty: 1, unitPriceCents: 12000 }],
      }),
      cmd('AssignOrder', { orderId, bayId: cat.bayId, collaboratorIds: [cat.operatorId] }),
    );
    expect(created.every((r) => r.result === 'applied')).toBe(true);
    const go = (from: string, to: string) => cmd('ChangeOrderStatus', { orderId, from, to });
    const own = (o: { number: number }) => ({
      number: o.number,
      orderId,
      price: 12000,
      customerId,
      lineKind: 'service',
      refId: cat.serviceId,
    });
    const number = () =>
      withTenant(
        deps.db,
        f.tenantId,
        async (tx) =>
          (await tx.select().from(schema.documentSeries).where(eq(schema.documentSeries.id, serA.boleta)))[0]!
            .lastNumber + 1,
      );

    // not ready yet
    const early = sale(own({ number: await number() }));
    expect((await send(s, cmd('CreateSale', early.payload)))[0]?.rejectCode).toBe('STALE_STATE');
    const steps = await send(
      s,
      go('queued', 'in_progress'),
      go('in_progress', 'quality_check'),
      go('quality_check', 'ready'),
    );
    expect(steps.every((r) => r.result === 'applied')).toBe(true);

    const ok = sale(own({ number: await number() }));
    expect((await send(s, cmd('CreateSale', ok.payload)))[0]?.result).toBe('applied');
    const [o] = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.serviceOrder).where(eq(schema.serviceOrder.id, orderId)),
    );
    expect(o?.status).toBe('delivered');
    const [v] = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.vehicle).where(eq(schema.vehicle.id, vehicleId)),
    );
    expect(v?.nextServiceKm).toBe(55000);
    // the order is closed: a second sale cannot be made
    const dup = sale(own({ number: await number() }));
    expect((await send(s, cmd('CreateSale', dup.payload)))[0]?.rejectCode).toBe('STALE_STATE');
  });
});
