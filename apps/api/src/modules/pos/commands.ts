// Cash register, sales and electronic documents (M-06, M-07, M-08; RN-015, RN-019..RN-029; ADR-003).
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { schema, type Tx } from '@lubriflow/db';
import {
  can,
  discountRatio,
  isValidDni,
  isValidRuc,
  lineTotal,
  reject,
  resolveSettings,
  totals,
  uuidv7,
} from '@lubriflow/domain';
import { defineCommand, type CommandCtx } from '../../sync/registry.ts';
import { deliveryGuards } from '../operations/hooks.ts';
import { changeStatus, resolveId } from '../operations/commands.ts';

const {
  tenant,
  terminal,
  cashSession,
  cashMovement,
  sale,
  saleLine,
  payment,
  electronicDocument,
  documentSeries,
  customer,
  customerCreditLine,
  accountReceivable,
  serviceOrder,
  userBranchRole,
  collaborator,
  alert,
} = schema;

/**
 * The session must be open, in the branch and on a terminal bound to the calling device.
 * With `allowLate`, a session closed after the command's device time is accepted (the sale
 * was made before closing; ADR-003).
 */
async function requireSession(tx: Tx, ctx: CommandCtx, sessionId: string, allowLate = false) {
  const [s] = await tx
    .select({ session: cashSession, deviceId: terminal.deviceId })
    .from(cashSession)
    .innerJoin(terminal, eq(terminal.id, cashSession.terminalId))
    .where(eq(cashSession.id, sessionId));
  if (!s || s.session.branchId !== ctx.branchId || s.deviceId !== ctx.deviceId) reject('CASH_SESSION_REQUIRED');
  if (s.session.status !== 'open') {
    const closedAt = s.session.closedAt;
    if (!(allowLate && s.session.status === 'closed' && closedAt && ctx.clientTs.getTime() <= closedAt.getTime()))
      reject('CASH_SESSION_REQUIRED');
  }
  return s.session;
}

defineCommand({
  type: 'OpenCashSession',
  version: 1,
  cap: 'cash.operate',
  schema: z.object({
    sessionId: z.uuid(),
    terminalId: z.uuid(),
    openingFloatCents: z.number().int().nonnegative(),
  }),
  async handle(tx, ctx, p) {
    const [t] = await tx.select().from(terminal).where(eq(terminal.id, p.terminalId));
    if (!t || t.branchId !== ctx.branchId || !t.active || t.deviceId !== ctx.deviceId)
      reject('FORBIDDEN_SCOPE', 'terminal no asignado a este dispositivo');
    const [open] = await tx
      .select({ id: cashSession.id })
      .from(cashSession)
      .where(and(eq(cashSession.terminalId, p.terminalId), eq(cashSession.status, 'open')));
    if (open) reject('CASH_SESSION_OPEN');
    await tx.insert(cashSession).values({
      id: p.sessionId,
      tenantId: ctx.tenantId,
      branchId: ctx.branchId,
      terminalId: p.terminalId,
      status: 'open',
      openingFloatCents: p.openingFloatCents,
      openedBy: ctx.actorId,
      openedAt: ctx.clientTs,
    });
  },
});

defineCommand({
  type: 'RegisterCashMovement',
  version: 1,
  cap: 'cash.operate',
  schema: z.object({
    movementId: z.uuid(),
    sessionId: z.uuid(),
    direction: z.enum(['in', 'out']),
    category: z.string().trim().min(1).max(40),
    amountCents: z.number().int().positive(),
    note: z.string().trim().max(200).nullish(),
  }),
  async handle(tx, ctx, p) {
    await requireSession(tx, ctx, p.sessionId);
    await tx.insert(cashMovement).values({
      id: p.movementId,
      tenantId: ctx.tenantId,
      branchId: ctx.branchId,
      sessionId: p.sessionId,
      direction: p.direction,
      category: p.category,
      amountCents: p.amountCents,
      note: p.note ?? null,
      actorId: ctx.actorId,
      clientTs: ctx.clientTs,
    });
  },
});

// ---------- sales ----------

const SaleLineInput = z.object({
  lineId: z.uuid(),
  kind: z.enum(['service', 'product', 'combo']),
  refId: z.uuid(),
  orderItemId: z.uuid().nullish(),
  description: z.string().trim().min(1).max(200),
  qty: z.number().positive().max(10000),
  unitPriceCents: z.number().int().nonnegative().max(100_000_000),
});

const PaymentInput = z.object({
  paymentId: z.uuid(),
  method: z.enum(['cash', 'yape', 'plin', 'card', 'transfer']),
  amountCents: z.number().int().positive(),
  receivedCents: z.number().int().nonnegative().nullish(),
  reference: z.string().trim().max(60).nullish(),
});

const CreateSalePayload = z.object({
  saleId: z.uuid(),
  sessionId: z.uuid(),
  orderId: z.uuid().nullish(),
  customerId: z.uuid().nullish(),
  lines: z.array(SaleLineInput).min(1).max(100),
  discountCents: z.number().int().nonnegative().default(0),
  discountApprovedBy: z.uuid().nullish(),
  onCredit: z.boolean().default(false),
  payments: z.array(PaymentInput).max(10).default([]),
  document: z.object({
    documentId: z.uuid(),
    docType: z.enum(['boleta', 'factura']),
    seriesId: z.uuid(),
    number: z.number().int().positive(),
  }),
});

/** RN-019: OWN/MGR approve any discount; others need an OWN/MGR approver in the branch. */
async function discountAllowed(tx: Tx, ctx: CommandCtx, approvedBy: string | null | undefined): Promise<boolean> {
  if (ctx.role === 'OWN' || ctx.role === 'MGR') return true;
  if (!approvedBy) return false;
  const [u] = await tx
    .select({ role: userBranchRole.role })
    .from(userBranchRole)
    .where(and(eq(userBranchRole.userId, approvedBy), eq(userBranchRole.branchId, ctx.branchId)));
  if (u && (u.role === 'OWN' || u.role === 'MGR')) return true;
  const [c] = await tx
    .select({ id: collaborator.id })
    .from(collaborator)
    .where(
      and(
        eq(collaborator.id, approvedBy),
        eq(collaborator.branchId, ctx.branchId),
        eq(collaborator.active, true),
        eq(collaborator.role, 'MGR'),
      ),
    );
  return !!c;
}

defineCommand({
  type: 'CreateSale',
  version: 1,
  cap: 'pos.sell',
  schema: CreateSalePayload,
  async handle(tx, ctx, p) {
    // a. cash session
    const session = await requireSession(tx, ctx, p.sessionId, true);
    const late = session.status === 'closed';
    const [tn] = await tx.select({ settings: tenant.settings }).from(tenant).where(eq(tenant.id, ctx.tenantId));
    const settings = resolveSettings(tn?.settings);

    // b. totals
    const t = totals(
      p.lines.map((l) => ({ unitPrice: l.unitPriceCents, qty: l.qty })),
      p.discountCents,
      settings.igvRate,
    );
    if (p.discountCents > t.gross) reject('VALIDATION_FAILED', 'el descuento supera el monto bruto');
    if (t.total <= 0) reject('VALIDATION_FAILED', 'el total debe ser mayor a cero');

    // c. RN-019
    if (discountRatio(t.gross, p.discountCents) > settings.discountApprovalRatio) {
      if (!(await discountAllowed(tx, ctx, p.discountApprovedBy))) reject('DISCOUNT_NEEDS_APPROVAL', 'RN-019');
    }

    // d. RN-020
    const paid = p.payments.reduce((s, x) => s + x.amountCents, 0);
    if (!p.onCredit && paid !== t.total) reject('PAYMENT_MISMATCH', `pagos ${paid} ≠ total ${t.total}`);
    if (p.onCredit && paid > t.total) reject('PAYMENT_MISMATCH', `pagos ${paid} > total ${t.total}`);
    const paymentRows = p.payments.map((x) => {
      let received: number | null = null;
      let change = 0;
      if (x.method === 'cash' && x.receivedCents !== null && x.receivedCents !== undefined) {
        if (x.receivedCents < x.amountCents) reject('PAYMENT_MISMATCH', 'el efectivo recibido es menor al monto');
        received = x.receivedCents;
        change = x.receivedCents - x.amountCents;
      }
      return { ...x, received, change };
    });

    // e. customer and document (RN-021, RN-022)
    let cust: typeof customer.$inferSelect | undefined;
    let customerId: string | null = null;
    if (p.customerId) {
      customerId = await resolveId(tx, 'customer', p.customerId);
      [cust] = await tx.select().from(customer).where(eq(customer.id, customerId));
      if (!cust) reject('NOT_FOUND', 'cliente');
    }
    const hasRuc = cust?.docType === 'RUC' && !!cust.docNumber && isValidRuc(cust.docNumber);
    const hasDni = cust?.docType === 'DNI' && !!cust.docNumber && isValidDni(cust.docNumber);
    if (p.document.docType === 'factura' && !hasRuc) reject('DOC_REQUIRED', 'la factura requiere un cliente con RUC');
    if (p.document.docType === 'boleta' && t.total >= settings.boletaDniThresholdCents && !hasDni && !hasRuc)
      reject('DOC_REQUIRED', 'la boleta de este monto requiere DNI o RUC');
    const snapshot =
      cust && (hasRuc || hasDni)
        ? { type: cust.docType, number: cust.docNumber, name: cust.name }
        : { type: 'NONE', number: null, name: cust?.name ?? 'CLIENTES VARIOS' };

    // f. credit (RN-027)
    let receivable = 0;
    if (p.onCredit) {
      if (!can(ctx.role, 'pos.credit')) reject('FORBIDDEN', 'sin permiso de crédito');
      if (!customerId) reject('VALIDATION_FAILED', 'la venta a crédito requiere cliente');
      // Lock the credit line so concurrent credit sales of the customer are serialized.
      const [line] = await tx
        .select()
        .from(customerCreditLine)
        .where(eq(customerCreditLine.customerId, customerId))
        .for('update');
      if (!line || !line.active) reject('CREDIT_LIMIT', 'el cliente no tiene línea de crédito activa');
      const owed = await tx.execute<{ s: string }>(sql`
        select coalesce(sum(balance_cents), 0)::bigint as s from account_receivable
        where customer_id = ${customerId} and status = 'open'`);
      receivable = t.total - paid;
      if (Number(owed.rows[0]?.s ?? 0) + receivable > line.limitCents)
        reject('CREDIT_LIMIT', `límite ${line.limitCents}`);
    }

    // g. series (ADR-003, RN-023/024)
    const [series] = await tx
      .select()
      .from(documentSeries)
      .where(eq(documentSeries.id, p.document.seriesId))
      .for('update');
    if (!series || !series.active || series.terminalId !== session.terminalId || series.docType !== p.document.docType)
      reject('FORBIDDEN_SCOPE', 'serie no válida para este terminal');
    if (p.document.number !== series.lastNumber + 1)
      reject('SERIES_GAP', `se esperaba el número ${series.lastNumber + 1}`);
    await tx
      .update(documentSeries)
      .set({ lastNumber: p.document.number, updatedAt: new Date() })
      .where(eq(documentSeries.id, series.id));

    // h. order (RN-015)
    if (p.orderId) {
      const [o] = await tx
        .select({ status: serviceOrder.status })
        .from(serviceOrder)
        .where(and(eq(serviceOrder.id, p.orderId), eq(serviceOrder.branchId, ctx.branchId)))
        .for('update');
      if (!o || o.status !== 'ready') reject('STALE_STATE', 'la orden debe estar lista');
      const [done] = await tx
        .select({ id: sale.id })
        .from(sale)
        .where(and(eq(sale.orderId, p.orderId), eq(sale.status, 'completed')));
      if (done) reject('CONFLICT', 'la orden ya tiene una venta');
    }

    // i. inserts
    await tx.insert(sale).values({
      id: p.saleId,
      tenantId: ctx.tenantId,
      branchId: ctx.branchId,
      terminalId: session.terminalId,
      sessionId: p.sessionId,
      orderId: p.orderId ?? null,
      customerId,
      grossCents: t.gross,
      discountCents: t.discount,
      totalCents: t.total,
      baseCents: t.base,
      igvCents: t.igv,
      onCredit: p.onCredit,
      discountApprovedBy: p.discountApprovedBy ?? null,
      createdBy: ctx.actorId,
      clientTs: ctx.clientTs,
    });
    await tx.insert(saleLine).values(
      p.lines.map((l) => ({
        id: l.lineId,
        tenantId: ctx.tenantId,
        branchId: ctx.branchId,
        saleId: p.saleId,
        itemKind: l.kind,
        refId: l.refId,
        orderItemId: l.orderItemId ?? null,
        description: l.description,
        qty: l.qty,
        unitPriceCents: l.unitPriceCents,
        totalCents: lineTotal(l.unitPriceCents, l.qty),
      })),
    );
    if (paymentRows.length)
      await tx.insert(payment).values(
        paymentRows.map((x) => ({
          id: x.paymentId,
          tenantId: ctx.tenantId,
          branchId: ctx.branchId,
          saleId: p.saleId,
          sessionId: p.sessionId,
          method: x.method,
          amountCents: x.amountCents,
          receivedCents: x.received,
          changeCents: x.change,
          reference: x.reference ?? null,
          clientTs: ctx.clientTs,
        })),
      );
    if (p.onCredit && customerId && receivable > 0) {
      const [line] = await tx.select().from(customerCreditLine).where(eq(customerCreditLine.customerId, customerId));
      await tx.insert(accountReceivable).values({
        id: uuidv7(),
        tenantId: ctx.tenantId,
        branchId: ctx.branchId,
        customerId,
        saleId: p.saleId,
        amountCents: receivable,
        balanceCents: receivable,
        dueDate: new Date(ctx.clientTs.getTime() + (line?.termDays ?? settings.defaultCreditTermDays) * 86_400_000),
      });
    }
    await tx.insert(electronicDocument).values({
      id: p.document.documentId,
      tenantId: ctx.tenantId,
      branchId: ctx.branchId,
      terminalId: session.terminalId,
      saleId: p.saleId,
      seriesId: series.id,
      docType: p.document.docType,
      series: series.code,
      number: p.document.number,
      issueTs: ctx.clientTs,
      customerDocType: snapshot.type,
      customerDocNumber: snapshot.number,
      customerName: snapshot.name,
      totalCents: t.total,
      baseCents: t.base,
      igvCents: t.igv,
      sunatStatus: 'queued',
    });
    await ctx.emit('sunat-send', p.document.documentId, { documentId: p.document.documentId });
    if (p.orderId) await changeStatus(tx, ctx, p.orderId, 'ready', 'delivered');
    if (late) {
      await tx.insert(alert).values({
        id: uuidv7(),
        tenantId: ctx.tenantId,
        branchId: ctx.branchId,
        kind: 'late_sale_after_close',
        severity: 'warning',
        message: `Venta registrada en una caja ya cerrada (${series.code}-${p.document.number})`,
        data: { sessionId: p.sessionId, saleId: p.saleId, totalCents: t.total },
      });
    }
  },

  // ADR-003: the receipt already exists on paper, so a rejected sale still consumes its correlativo.
  async onRejected(tx, ctx, p, rejection) {
    if (rejection.code === 'SERIES_GAP') {
      await tx.insert(alert).values({
        id: uuidv7(),
        tenantId: ctx.tenantId,
        branchId: ctx.branchId,
        kind: 'series_gap',
        severity: 'critical',
        message: 'Correlativo fuera de orden',
        data: { commandId: ctx.commandId, detail: rejection.detail },
      });
      return;
    }
    const [s] = await tx
      .select({ terminalId: cashSession.terminalId, branchId: cashSession.branchId, deviceId: terminal.deviceId })
      .from(cashSession)
      .innerJoin(terminal, eq(terminal.id, cashSession.terminalId))
      .where(eq(cashSession.id, p.sessionId));
    if (!s || s.branchId !== ctx.branchId || s.deviceId !== ctx.deviceId) return;
    const [series] = await tx
      .select()
      .from(documentSeries)
      .where(eq(documentSeries.id, p.document.seriesId))
      .for('update');
    if (
      !series ||
      series.terminalId !== s.terminalId ||
      series.docType !== p.document.docType ||
      p.document.number !== series.lastNumber + 1
    )
      return;
    await tx
      .update(documentSeries)
      .set({ lastNumber: p.document.number, updatedAt: new Date() })
      .where(eq(documentSeries.id, series.id));
    await tx.insert(electronicDocument).values({
      id: p.document.documentId,
      tenantId: ctx.tenantId,
      branchId: ctx.branchId,
      terminalId: s.terminalId,
      saleId: p.saleId,
      seriesId: series.id,
      docType: p.document.docType,
      series: series.code,
      number: p.document.number,
      issueTs: ctx.clientTs,
      customerDocType: 'NONE',
      customerDocNumber: null,
      customerName: 'CLIENTES VARIOS',
      totalCents: 0,
      baseCents: 0,
      igvCents: 0,
      reason: `Venta rechazada: ${rejection.code} ${rejection.detail}`,
      sunatStatus: 'voided',
    });
    await tx.insert(alert).values({
      id: uuidv7(),
      tenantId: ctx.tenantId,
      branchId: ctx.branchId,
      kind: 'sale_rejected',
      severity: 'critical',
      message: `Comprobante ${series.code}-${p.document.number} sin venta: gestionar baja`,
      data: { commandId: ctx.commandId, code: rejection.code, detail: rejection.detail },
    });
  },
});

// RN-015: an order is delivered only once it has a completed sale (paid or on credit).
deliveryGuards.push(async (tx, _ctx, order) => {
  const [s] = await tx
    .select({ id: sale.id })
    .from(sale)
    .where(and(eq(sale.orderId, order.id), eq(sale.status, 'completed')))
    .limit(1);
  if (!s) reject('NOT_PAID', 'RN-015');
});
