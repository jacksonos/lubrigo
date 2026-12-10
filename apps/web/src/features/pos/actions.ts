// POS commands with their optimistic projections (mirror of apps/api/src/modules/pos/commands.ts).
import { isValidDni, isValidRuc, lineTotal, totals, uuidv7, type DocType } from '@lubriflow/domain';
import { issue, issueMany, upsertRow, type Step } from '../../lib/commands.ts';

export type PayMethod = 'cash' | 'yape' | 'plin' | 'card' | 'transfer';
export const METHOD_LABEL: Record<PayMethod, string> = {
  cash: 'Efectivo',
  yape: 'Yape',
  plin: 'Plin',
  card: 'Tarjeta',
  transfer: 'Transferencia',
};
export const METHODS = Object.keys(METHOD_LABEL) as PayMethod[];

export function openSession(terminalId: string, openingFloatCents: number) {
  const sessionId = uuidv7();
  return issue('OpenCashSession', { sessionId, terminalId, openingFloatCents }, async (tx, c) => {
    await upsertRow(tx, 'cash_session', sessionId, {
      tenant_id: c.tenantId,
      branch_id: c.branchId,
      terminal_id: terminalId,
      status: 'open',
      opening_float_cents: openingFloatCents,
      opened_by: c.actorId,
      opened_at: c.now,
    });
  });
}

export function registerMovement(
  sessionId: string,
  direction: 'in' | 'out',
  category: string,
  amountCents: number,
  note: string | null,
) {
  const movementId = uuidv7();
  return issue(
    'RegisterCashMovement',
    { movementId, sessionId, direction, category, amountCents, note },
    async (tx, c) => {
      await upsertRow(tx, 'cash_movement', movementId, {
        tenant_id: c.tenantId,
        branch_id: c.branchId,
        session_id: sessionId,
        direction,
        category,
        amount_cents: amountCents,
        note,
        actor_id: c.actorId,
        client_ts: c.now,
      });
    },
  );
}

export type SaleLineInput = {
  kind: 'service' | 'product' | 'combo';
  refId: string;
  orderItemId: string | null;
  description: string;
  qty: number;
  unitPriceCents: number;
};
export type PaymentInput = {
  method: PayMethod;
  amountCents: number;
  receivedCents: number | null;
  reference: string | null;
};
export type NewCustomer = { customerId: string; docType: DocType; docNumber: string | null; name: string };

export type SaleInput = {
  sessionId: string;
  terminalId: string;
  orderId: string | null;
  customerId: string | null;
  newCustomer: NewCustomer | null;
  lines: SaleLineInput[];
  discountCents: number;
  discountApprovedBy: string | null;
  onCredit: boolean;
  payments: PaymentInput[];
  document: { docType: 'boleta' | 'factura'; seriesId: string; number: number; series: string };
  igvRate: number;
};

/** One local transaction: optional UpsertCustomer + CreateSale. Returns the new document id. */
export async function createSale(i: SaleInput): Promise<string> {
  const saleId = uuidv7();
  const documentId = uuidv7();
  const lines = i.lines.map((l) => ({ ...l, lineId: uuidv7() }));
  const payments = i.payments.map((p) => ({ ...p, paymentId: uuidv7() }));
  const t = totals(
    lines.map((l) => ({ unitPrice: l.unitPriceCents, qty: l.qty })),
    i.discountCents,
    i.igvRate,
  );
  const paid = payments.reduce((s, p) => s + p.amountCents, 0);
  const steps: Step[] = [];
  const nc = i.newCustomer;
  if (nc) {
    const c = { ...nc, phone: null, whatsappConsent: false };
    steps.push({
      type: 'UpsertCustomer',
      payload: c,
      project: async (tx, ctx) => {
        await upsertRow(tx, 'customer', nc.customerId, {
          tenant_id: ctx.tenantId,
          doc_type: c.docType,
          doc_number: c.docNumber,
          name: c.name,
          phone: null,
          whatsapp_consent: 0,
          created_at: ctx.now,
        });
      },
    });
  }
  steps.push({
    type: 'CreateSale',
    payload: {
      saleId,
      sessionId: i.sessionId,
      orderId: i.orderId,
      customerId: i.customerId,
      lines: lines.map((l) => ({
        lineId: l.lineId,
        kind: l.kind,
        refId: l.refId,
        orderItemId: l.orderItemId,
        description: l.description,
        qty: l.qty,
        unitPriceCents: l.unitPriceCents,
      })),
      discountCents: i.discountCents,
      discountApprovedBy: i.discountApprovedBy,
      onCredit: i.onCredit,
      payments: payments.map((p) => ({
        paymentId: p.paymentId,
        method: p.method,
        amountCents: p.amountCents,
        receivedCents: p.receivedCents,
        reference: p.reference,
      })),
      document: { documentId, docType: i.document.docType, seriesId: i.document.seriesId, number: i.document.number },
    },
    project: async (tx, c) => {
      const base = { tenant_id: c.tenantId, branch_id: c.branchId };
      await upsertRow(tx, 'sale', saleId, {
        ...base,
        terminal_id: i.terminalId,
        session_id: i.sessionId,
        order_id: i.orderId,
        customer_id: i.customerId,
        gross_cents: t.gross,
        discount_cents: t.discount,
        total_cents: t.total,
        base_cents: t.base,
        igv_cents: t.igv,
        on_credit: i.onCredit ? 1 : 0,
        discount_approved_by: i.discountApprovedBy,
        status: 'completed',
        created_by: c.actorId,
        client_ts: c.now,
      });
      for (const l of lines) {
        await upsertRow(tx, 'sale_line', l.lineId, {
          ...base,
          sale_id: saleId,
          item_kind: l.kind,
          ref_id: l.refId,
          order_item_id: l.orderItemId,
          description: l.description,
          qty: l.qty,
          unit_price_cents: l.unitPriceCents,
          total_cents: lineTotal(l.unitPriceCents, l.qty),
        });
      }
      for (const p of payments) {
        const change = p.method === 'cash' && p.receivedCents !== null ? p.receivedCents - p.amountCents : 0;
        await upsertRow(tx, 'payment', p.paymentId, {
          ...base,
          sale_id: saleId,
          session_id: i.sessionId,
          method: p.method,
          amount_cents: p.amountCents,
          received_cents: p.method === 'cash' ? p.receivedCents : null,
          change_cents: change,
          reference: p.reference,
          client_ts: c.now,
        });
      }
      let cust: { doc_type: string; doc_number: string | null; name: string } | null = null;
      if (i.customerId) {
        cust = await tx.getOptional('SELECT doc_type, doc_number, name FROM customer WHERE id = ?', [i.customerId]);
      }
      const hasDoc =
        !!cust &&
        !!cust.doc_number &&
        ((cust.doc_type === 'RUC' && isValidRuc(cust.doc_number)) ||
          (cust.doc_type === 'DNI' && isValidDni(cust.doc_number)));
      await upsertRow(tx, 'electronic_document', documentId, {
        ...base,
        terminal_id: i.terminalId,
        sale_id: saleId,
        series_id: i.document.seriesId,
        doc_type: i.document.docType,
        series: i.document.series,
        number: i.document.number,
        issue_ts: c.now,
        customer_doc_type: hasDoc ? cust!.doc_type : 'NONE',
        customer_doc_number: hasDoc ? cust!.doc_number : null,
        customer_name: cust?.name ?? 'CLIENTES VARIOS',
        total_cents: t.total,
        base_cents: t.base,
        igv_cents: t.igv,
        sunat_status: 'queued',
        attempts: 0,
      });
      await tx.execute('UPDATE document_series SET last_number = ? WHERE id = ?', [
        i.document.number,
        i.document.seriesId,
      ]);
      if (i.onCredit && i.customerId) {
        const line = await tx.getOptional<{ term_days: number }>(
          'SELECT term_days FROM customer_credit_line WHERE customer_id = ?',
          [i.customerId],
        );
        const due = new Date(Date.parse(c.now) + (line?.term_days ?? 30) * 86_400_000).toISOString();
        await upsertRow(tx, 'account_receivable', uuidv7(), {
          ...base,
          customer_id: i.customerId,
          sale_id: saleId,
          amount_cents: t.total - paid,
          balance_cents: t.total - paid,
          due_date: due,
          status: 'open',
        });
      }
      if (i.orderId) {
        await tx.execute(
          "UPDATE service_order SET status = 'delivered', status_since = ?, delivered_at = ? WHERE id = ?",
          [c.now, c.now, i.orderId],
        );
        await tx.execute(
          "INSERT INTO order_status_event (id, tenant_id, branch_id, order_id, from_status, to_status, actor_id, reason, client_ts) VALUES (uuid(), ?, ?, ?, 'ready', 'delivered', ?, NULL, ?)",
          [c.tenantId, c.branchId, i.orderId, c.actorId, c.now],
        );
      }
    },
  });
  await issueMany(steps);
  return documentId;
}
