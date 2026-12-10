// Online POS routes: cash session close (arqueo) and credit notes (RN-025: online only).
import { Hono } from 'hono';
import { and, eq, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { schema, withTenant } from '@lubriflow/db';
import { uuidv7 } from '@lubriflow/domain';
import type { Env } from '../../http/context.ts';
import { httpError } from '../../http/errors.ts';
import { requireCap } from '../../http/security.ts';
import { body } from '../../http/validate.ts';

const {
  cashSession,
  cashMovement,
  payment,
  alert,
  documentSeries,
  electronicDocument,
  sale,
  outbox,
  accountReceivable,
} = schema;

const METHODS = ['cash', 'yape', 'plin', 'card', 'transfer'] as const;

export const posRoutes = new Hono<Env>()
  .post('/cash-sessions/:id/close', requireCap('cash.operate'), async (c) => {
    const { db, cache } = c.get('deps');
    const a = c.get('auth');
    const id = c.req.param('id');
    const input = await body(
      c,
      z.object({ countedCents: z.partialRecord(z.enum(METHODS), z.number().int().nonnegative()) }),
    );
    const release = await cache.lock(cache.tkey(a.tid, `lock:cash:${id}`), 15_000);
    if (!release && cache.ready) httpError(409, 'CONFLICT', 'cash session is being closed');
    try {
      const result = await withTenant(db, a.tid, async (tx) => {
        const [s] = await tx
          .select()
          .from(cashSession)
          .where(and(eq(cashSession.id, id), eq(cashSession.branchId, a.branchId!)))
          .for('update');
        if (!s) httpError(404, 'NOT_FOUND');
        if (s.status !== 'open') httpError(409, 'STALE_STATE', 'cash session is not open');

        const pays = await tx
          .select({ method: payment.method, n: sql<number>`coalesce(sum(${payment.amountCents}), 0)::int` })
          .from(payment)
          .where(eq(payment.sessionId, id))
          .groupBy(payment.method);
        const moves = await tx
          .select({ dir: cashMovement.direction, n: sql<number>`coalesce(sum(${cashMovement.amountCents}), 0)::int` })
          .from(cashMovement)
          .where(and(eq(cashMovement.sessionId, id), eq(cashMovement.syncActive, true)))
          .groupBy(cashMovement.direction);

        const expected: Record<string, number> = Object.fromEntries(METHODS.map((m) => [m, 0]));
        for (const p of pays) expected[p.method] = (expected[p.method] ?? 0) + p.n;
        const movIn = moves.find((m) => m.dir === 'in')?.n ?? 0;
        const movOut = moves.find((m) => m.dir === 'out')?.n ?? 0;
        expected.cash = s.openingFloatCents + (expected.cash ?? 0) + movIn - movOut;

        const counted: Record<string, number> = Object.fromEntries(METHODS.map((m) => [m, input.countedCents[m] ?? 0]));
        const sum = (r: Record<string, number>) => Object.values(r).reduce((x, y) => x + y, 0);
        const differenceCents = sum(counted) - sum(expected);

        await tx
          .update(cashSession)
          .set({ status: 'closed', expected, counted, differenceCents, closedBy: a.sub, closedAt: new Date() })
          .where(eq(cashSession.id, id));
        if (differenceCents !== 0) {
          await tx.insert(alert).values({
            id: uuidv7(),
            tenantId: a.tid,
            branchId: s.branchId,
            kind: 'cash_difference',
            severity: 'warning',
            message: `Diferencia de caja de ${differenceCents} céntimos al cerrar la sesión`,
            data: { sessionId: id, expected, counted, differenceCents },
          });
        }
        return { expected, counted, differenceCents };
      });
      return c.json(result);
    } finally {
      await release?.();
    }
  })

  .post('/credit-notes', requireCap('pos.creditNote'), async (c) => {
    const { db, cache } = c.get('deps');
    const a = c.get('auth');
    const input = await body(
      c,
      z.object({
        documentId: z.uuid(),
        reason: z.string().trim().min(3).max(250),
        refundSessionId: z.uuid().optional(),
      }),
    );
    // Pre-read to find the series for the lock key; everything is re-validated in the transaction.
    const [orig0] = await withTenant(db, a.tid, (tx) =>
      tx
        .select()
        .from(electronicDocument)
        .where(and(eq(electronicDocument.id, input.documentId), eq(electronicDocument.branchId, a.branchId!))),
    );
    if (!orig0) httpError(404, 'NOT_FOUND');
    assertAccepted(orig0);
    const ncType = orig0.docType === 'boleta' ? 'nc_b' : 'nc_f';
    const [series0] = await withTenant(db, a.tid, (tx) =>
      tx
        .select()
        .from(documentSeries)
        .where(
          and(
            eq(documentSeries.terminalId, orig0.terminalId),
            eq(documentSeries.docType, ncType),
            eq(documentSeries.active, true),
          ),
        ),
    );
    if (!series0) httpError(409, 'NO_NC_SERIES', 'the terminal has no active credit note series');

    const release = await cache.lock(cache.tkey(a.tid, `lock:doc:${series0.id}`), 15_000);
    if (!release && cache.ready) httpError(409, 'CONFLICT', 'series is busy');
    try {
      const doc = await withTenant(db, a.tid, async (tx) => {
        const [orig] = await tx
          .select()
          .from(electronicDocument)
          .where(and(eq(electronicDocument.id, input.documentId), eq(electronicDocument.branchId, a.branchId!)))
          .for('update');
        if (!orig) httpError(404, 'NOT_FOUND');
        assertAccepted(orig);
        const [orgSale] = await tx.select().from(sale).where(eq(sale.id, orig.saleId)).for('update');
        if (orgSale?.status === 'credited') httpError(409, 'ALREADY_CREDITED', 'the sale was already credited');
        const [live] = await tx
          .select({ id: electronicDocument.id })
          .from(electronicDocument)
          .where(
            and(
              eq(electronicDocument.modifiesId, orig.id),
              notInArray(electronicDocument.sunatStatus, ['rejected', 'error']),
            ),
          )
          .limit(1);
        if (live) httpError(409, 'ALREADY_CREDITED', 'the document already has a credit note');
        const [series] = await tx.select().from(documentSeries).where(eq(documentSeries.id, series0.id)).for('update');
        if (!series || !series.active) httpError(409, 'NO_NC_SERIES', 'the terminal has no active credit note series');
        const number = series.lastNumber + 1;
        await tx
          .update(documentSeries)
          .set({ lastNumber: number, updatedAt: new Date() })
          .where(eq(documentSeries.id, series.id));

        // Only the cash portion is handed back from the drawer; other methods are refunded elsewhere.
        const [cashRow] = await tx
          .select({ n: sql<number>`coalesce(sum(${payment.amountCents}), 0)::int` })
          .from(payment)
          .where(and(eq(payment.saleId, orig.saleId), eq(payment.method, 'cash')));
        const cashAmount = cashRow?.n ?? 0;
        if (input.refundSessionId && cashAmount > 0) {
          const [s] = await tx
            .select()
            .from(cashSession)
            .where(and(eq(cashSession.id, input.refundSessionId), eq(cashSession.branchId, a.branchId!)));
          if (!s || s.status !== 'open') httpError(409, 'STALE_STATE', 'refund cash session is not open');
          await tx.insert(cashMovement).values({
            id: uuidv7(),
            tenantId: a.tid,
            branchId: orig.branchId,
            sessionId: s.id,
            direction: 'out',
            category: 'devolucion',
            amountCents: cashAmount,
            note: `NC ${series.code}-${number}`,
            actorId: a.sub,
            clientTs: new Date(),
          });
        }

        const [row] = await tx
          .insert(electronicDocument)
          .values({
            id: uuidv7(),
            tenantId: a.tid,
            branchId: orig.branchId,
            terminalId: orig.terminalId,
            saleId: orig.saleId,
            seriesId: series.id,
            docType: ncType,
            series: series.code,
            number,
            issueTs: new Date(),
            customerDocType: orig.customerDocType,
            customerDocNumber: orig.customerDocNumber,
            customerName: orig.customerName,
            totalCents: orig.totalCents,
            baseCents: orig.baseCents,
            igvCents: orig.igvCents,
            modifiesId: orig.id,
            reason: input.reason,
            sunatStatus: 'queued',
          })
          .returning();
        await tx.update(sale).set({ status: 'credited' }).where(eq(sale.id, orig.saleId));
        if (orgSale?.onCredit)
          await tx
            .update(accountReceivable)
            .set({ balanceCents: 0, status: 'paid', updatedAt: new Date() })
            .where(eq(accountReceivable.saleId, orig.saleId));
        await tx.insert(outbox).values({
          id: uuidv7(),
          tenantId: a.tid,
          topic: 'sunat-send',
          jobId: row!.id,
          payload: { documentId: row!.id },
        });
        return row!;
      });
      return c.json(doc, 201);
    } catch (err) {
      if ((err as { code?: string }).code === '23505')
        httpError(409, 'ALREADY_CREDITED', 'the document already has a credit note');
      throw err;
    } finally {
      await release?.();
    }
  });

function assertAccepted(d: { docType: string; sunatStatus: string }) {
  if (!['boleta', 'factura'].includes(d.docType) || !['accepted', 'observed'].includes(d.sunatStatus))
    httpError(409, 'NOT_ACCEPTED', 'only accepted boletas and facturas can be credited');
}
