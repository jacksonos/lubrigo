// F2: cash register, sales and electronic documents (M-06, M-07, M-08; ADR-003).
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, numeric, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { cents, createdAt, id, tenantId, ts, updatedAt } from './_columns.ts';

// Series exclusive to a terminal (ADR-003). doc_type: boleta | factura | nc_b | nc_f.
export const documentSeries = pgTable(
  'document_series',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    terminalId: uuid('terminal_id').notNull(),
    docType: text('doc_type').notNull(),
    code: text('code').notNull(), // B001, F001, BC01, FC01
    lastNumber: integer('last_number').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('document_series_code_uq').on(t.tenantId, t.code),
    index('document_series_terminal_idx').on(t.terminalId),
    uniqueIndex('document_series_active_uq')
      .on(t.terminalId, t.docType)
      .where(sql`${t.active}`),
  ],
);

export const cashSession = pgTable(
  'cash_session',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    terminalId: uuid('terminal_id').notNull(),
    status: text('status').notNull(), // open | closed
    openingFloatCents: cents('opening_float_cents').notNull(),
    openedBy: uuid('opened_by').notNull(),
    openedAt: ts('opened_at').notNull(),
    expected: jsonb('expected'), // { cash: cents, yape: cents, ... } at close
    counted: jsonb('counted'),
    differenceCents: cents('difference_cents'),
    closedBy: uuid('closed_by'),
    closedAt: ts('closed_at'),
    syncActive: boolean('sync_active').notNull().default(true),
  },
  (t) => [index('cash_session_terminal_idx').on(t.terminalId, t.status)],
);

export const cashMovement = pgTable('cash_movement', {
  id: id(),
  tenantId: tenantId(),
  branchId: uuid('branch_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  direction: text('direction').notNull(), // in | out
  category: text('category').notNull(),
  amountCents: cents('amount_cents').notNull(),
  note: text('note'),
  actorId: uuid('actor_id').notNull(),
  syncActive: boolean('sync_active').notNull().default(true),
  clientTs: ts('client_ts').notNull(),
});

export const sale = pgTable(
  'sale',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    terminalId: uuid('terminal_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    orderId: uuid('order_id'), // null = counter sale
    customerId: uuid('customer_id'),
    grossCents: cents('gross_cents').notNull(),
    discountCents: cents('discount_cents').notNull().default(0),
    totalCents: cents('total_cents').notNull(),
    baseCents: cents('base_cents').notNull(),
    igvCents: cents('igv_cents').notNull(),
    onCredit: boolean('on_credit').notNull().default(false),
    discountApprovedBy: uuid('discount_approved_by'),
    status: text('status').notNull().default('completed'), // completed | credited (fully reversed by NC)
    createdBy: uuid('created_by').notNull(),
    clientTs: ts('client_ts').notNull(),
    syncActive: boolean('sync_active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index('sale_session_idx').on(t.sessionId), index('sale_order_idx').on(t.orderId)],
);

export const saleLine = pgTable('sale_line', {
  id: id(),
  tenantId: tenantId(),
  branchId: uuid('branch_id').notNull(),
  saleId: uuid('sale_id').notNull(),
  itemKind: text('item_kind').notNull(), // service | product | combo
  refId: uuid('ref_id').notNull(),
  orderItemId: uuid('order_item_id'),
  description: text('description').notNull(),
  qty: numeric('qty', { precision: 12, scale: 3, mode: 'number' }).notNull(),
  unitPriceCents: cents('unit_price_cents').notNull(),
  totalCents: cents('total_cents').notNull(),
  syncActive: boolean('sync_active').notNull().default(true),
});

export const payment = pgTable(
  'payment',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    saleId: uuid('sale_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    method: text('method').notNull(), // cash | yape | plin | card | transfer
    amountCents: cents('amount_cents').notNull(), // applied to the sale
    receivedCents: cents('received_cents'), // cash handed over
    changeCents: cents('change_cents').notNull().default(0),
    reference: text('reference'),
    syncActive: boolean('sync_active').notNull().default(true),
    clientTs: ts('client_ts').notNull(),
  },
  (t) => [index('payment_session_idx').on(t.sessionId)],
);

// sunat_status: queued | sending | accepted | observed | rejected | error | voided
export const electronicDocument = pgTable(
  'electronic_document',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    terminalId: uuid('terminal_id').notNull(),
    saleId: uuid('sale_id').notNull(),
    seriesId: uuid('series_id').notNull(),
    docType: text('doc_type').notNull(),
    series: text('series').notNull(),
    number: integer('number').notNull(),
    issueTs: ts('issue_ts').notNull(),
    customerDocType: text('customer_doc_type').notNull().default('NONE'),
    customerDocNumber: text('customer_doc_number'),
    customerName: text('customer_name').notNull(),
    totalCents: cents('total_cents').notNull(),
    baseCents: cents('base_cents').notNull(),
    igvCents: cents('igv_cents').notNull(),
    modifiesId: uuid('modifies_id'),
    reason: text('reason'),
    sunatStatus: text('sunat_status').notNull().default('queued'),
    cdr: text('cdr'),
    providerMessage: text('provider_message'),
    attempts: integer('attempts').notNull().default(0),
    sentAt: ts('sent_at'),
    syncActive: boolean('sync_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('electronic_document_number_uq').on(t.seriesId, t.number), // RN-024
    index('electronic_document_status_idx').on(t.sunatStatus, t.issueTs),
    index('electronic_document_sale_idx').on(t.saleId),
    // One live credit note per original document (RN-025).
    uniqueIndex('electronic_document_modifies_uq')
      .on(t.modifiesId)
      .where(sql`${t.modifiesId} is not null and ${t.sunatStatus} not in ('rejected', 'voided')`),
  ],
);

export const customerCreditLine = pgTable(
  'customer_credit_line',
  {
    id: id(),
    tenantId: tenantId(),
    customerId: uuid('customer_id').notNull(),
    limitCents: cents('limit_cents').notNull(),
    termDays: integer('term_days').notNull().default(30),
    active: boolean('active').notNull().default(true),
    updatedAt: updatedAt(),
  },
  (t) => [unique('customer_credit_line_uq').on(t.customerId)],
);

export const accountReceivable = pgTable(
  'account_receivable',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    saleId: uuid('sale_id').notNull(),
    amountCents: cents('amount_cents').notNull(),
    balanceCents: cents('balance_cents').notNull(),
    dueDate: ts('due_date').notNull(),
    status: text('status').notNull().default('open'), // open | paid
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('account_receivable_customer_idx').on(t.customerId, t.status)],
);
