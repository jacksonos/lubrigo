// F1: customers, vehicles, catalog and service orders (M-01..M-05).
import { boolean, index, integer, jsonb, numeric, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { cents, createdAt, id, tenantId, ts, updatedAt } from './_columns.ts';

export const customer = pgTable(
  'customer',
  {
    id: id(),
    tenantId: tenantId(),
    docType: text('doc_type').notNull().default('NONE'), // DNI | RUC | NONE
    docNumber: text('doc_number'),
    name: text('name').notNull(),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    whatsappConsent: boolean('whatsapp_consent').notNull().default(false), // RN-043
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('customer_doc_idx').on(t.tenantId, t.docNumber)],
);

export const vehicle = pgTable(
  'vehicle',
  {
    id: id(),
    tenantId: tenantId(),
    plate: text('plate').notNull(),
    vehicleType: text('vehicle_type').notNull(), // car | suv | pickup | moto (RN-006)
    make: text('make'),
    model: text('model'),
    year: integer('year'),
    engine: text('engine'),
    vin: text('vin'),
    color: text('color'),
    lastKm: integer('last_km'),
    nextServiceKm: integer('next_service_km'),
    nextServiceDate: ts('next_service_date'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique('vehicle_plate_uq').on(t.tenantId, t.plate)], // RN-005
);

export const vehicleDriver = pgTable(
  'vehicle_driver',
  {
    id: id(),
    tenantId: tenantId(),
    vehicleId: uuid('vehicle_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    isOwner: boolean('is_owner').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [unique('vehicle_driver_uq').on(t.vehicleId, t.customerId)],
);

// Offline duplicates are merged: a client id that lost the race maps to the surviving row.
export const entityAlias = pgTable(
  'entity_alias',
  {
    id: id(),
    tenantId: tenantId(),
    entity: text('entity').notNull(), // vehicle | customer
    aliasId: uuid('alias_id').notNull(),
    targetId: uuid('target_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique('entity_alias_uq').on(t.entity, t.aliasId)],
);

export const service = pgTable('service', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  line: text('line').notNull().default('lube'), // lube | wash
  standardMinutes: integer('standard_minutes').notNull().default(30), // supuesto OQ-015
  intervalKm: integer('interval_km'),
  intervalDays: integer('interval_days'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const servicePrice = pgTable(
  'service_price',
  {
    id: id(),
    tenantId: tenantId(),
    serviceId: uuid('service_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    vehicleType: text('vehicle_type').notNull(),
    priceCents: cents('price_cents').notNull(), // IGV included (RN-003)
    updatedAt: updatedAt(),
  },
  (t) => [unique('service_price_uq').on(t.serviceId, t.branchId, t.vehicleType)], // RN-009
);

export const product = pgTable('product', {
  id: id(),
  tenantId: tenantId(),
  sku: text('sku'),
  name: text('name').notNull(),
  brand: text('brand'),
  category: text('category').notNull().default('oil'), // oil | filter | wash_supply | accessory | other
  baseUnit: text('base_unit').notNull().default('und'), // L | und | ml | kg
  fractionable: boolean('fractionable').notNull().default(false),
  viscosity: text('viscosity'),
  spec: text('spec'),
  sellable: boolean('sellable').notNull().default(true),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const productPrice = pgTable(
  'product_price',
  {
    id: id(),
    tenantId: tenantId(),
    productId: uuid('product_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    priceCents: cents('price_cents').notNull(), // per base unit, IGV included
    updatedAt: updatedAt(),
  },
  (t) => [unique('product_price_uq').on(t.productId, t.branchId)],
);

export const serviceRecipe = pgTable(
  'service_recipe',
  {
    id: id(),
    tenantId: tenantId(),
    serviceId: uuid('service_id').notNull(),
    productId: uuid('product_id').notNull(),
    qtyBase: numeric('qty_base', { precision: 12, scale: 3, mode: 'number' }).notNull(),
  },
  (t) => [unique('service_recipe_uq').on(t.serviceId, t.productId)],
);

export const combo = pgTable('combo', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const comboItem = pgTable('combo_item', {
  id: id(),
  tenantId: tenantId(),
  comboId: uuid('combo_id').notNull(),
  itemKind: text('item_kind').notNull(), // service | product
  refId: uuid('ref_id').notNull(),
  qty: numeric('qty', { precision: 12, scale: 3, mode: 'number' }).notNull().default(1),
});

export const comboPrice = pgTable(
  'combo_price',
  {
    id: id(),
    tenantId: tenantId(),
    comboId: uuid('combo_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    vehicleType: text('vehicle_type').notNull(),
    priceCents: cents('price_cents').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [unique('combo_price_uq').on(t.comboId, t.branchId, t.vehicleType)],
);

export const checklistTemplate = pgTable('checklist_template', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  items: jsonb('items').notNull(), // [{ key, label }]
  active: boolean('active').notNull().default(true),
  updatedAt: updatedAt(),
});

// Service order and children carry branch_id and sync_active for Sync Streams filtering
// (open orders and the last 30 days, supuesto OQ-007).
export const serviceOrder = pgTable(
  'service_order',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    code: text('code').notNull(), // short human code derived from the id
    vehicleId: uuid('vehicle_id').notNull(),
    customerId: uuid('customer_id'),
    bayId: uuid('bay_id'),
    status: text('status').notNull(),
    statusSince: ts('status_since').notNull(),
    km: integer('km'),
    fuelLevel: text('fuel_level'),
    checklist: jsonb('checklist').notNull().default({}),
    damages: jsonb('damages').notNull().default([]), // [{ note, photoId }]
    valuables: text('valuables'),
    notes: text('notes'),
    signatureKey: text('signature_key'),
    standardMinutes: integer('standard_minutes').notNull().default(0),
    trackingTokenHash: text('tracking_token_hash'),
    qcBy: uuid('qc_by'),
    cancelReason: text('cancel_reason'),
    createdBy: uuid('created_by').notNull(),
    createdClientTs: ts('created_client_ts').notNull(),
    readyAt: ts('ready_at'),
    deliveredAt: ts('delivered_at'),
    syncActive: boolean('sync_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('service_order_branch_idx').on(t.branchId, t.status),
    unique('service_order_token_uq').on(t.trackingTokenHash),
    index('service_order_vehicle_idx').on(t.vehicleId),
  ],
);

export const serviceOrderItem = pgTable(
  'service_order_item',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    orderId: uuid('order_id').notNull(),
    itemKind: text('item_kind').notNull(), // service | product | combo
    refId: uuid('ref_id').notNull(),
    description: text('description').notNull(),
    qty: numeric('qty', { precision: 12, scale: 3, mode: 'number' }).notNull(),
    unitPriceCents: cents('unit_price_cents').notNull(), // frozen (RN-010)
    standardMinutes: integer('standard_minutes').notNull().default(0),
    isExtra: boolean('is_extra').notNull().default(false),
    approval: text('approval').notNull().default('approved'), // pending | approved | rejected
    approvalChannel: text('approval_channel'), // link | presencial | telefono
    approvalAt: ts('approval_at'),
    createdBy: uuid('created_by').notNull(),
    syncActive: boolean('sync_active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index('service_order_item_order_idx').on(t.orderId)],
);

export const orderAssignment = pgTable(
  'order_assignment',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    orderId: uuid('order_id').notNull(),
    collaboratorId: uuid('collaborator_id').notNull(),
    syncActive: boolean('sync_active').notNull().default(true),
    assignedAt: ts('assigned_at').notNull(),
  },
  (t) => [unique('order_assignment_uq').on(t.orderId, t.collaboratorId)],
);

export const orderStatusEvent = pgTable(
  'order_status_event',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    orderId: uuid('order_id').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorId: uuid('actor_id').notNull(),
    reason: text('reason'),
    syncActive: boolean('sync_active').notNull().default(true),
    clientTs: ts('client_ts').notNull(),
  },
  (t) => [index('order_status_event_order_idx').on(t.orderId)],
);

export const orderPhoto = pgTable('order_photo', {
  id: id(),
  tenantId: tenantId(),
  branchId: uuid('branch_id').notNull(),
  orderId: uuid('order_id').notNull(),
  kind: text('kind').notNull(), // damage | work | qc | signature
  objectKey: text('object_key').notNull(),
  note: text('note'),
  createdBy: uuid('created_by').notNull(),
  syncActive: boolean('sync_active').notNull().default(true),
  createdAt: createdAt(),
});

export const itemConsumption = pgTable('item_consumption', {
  id: id(),
  tenantId: tenantId(),
  branchId: uuid('branch_id').notNull(),
  orderId: uuid('order_id').notNull(),
  orderItemId: uuid('order_item_id').notNull(),
  productId: uuid('product_id').notNull(),
  qtyBase: numeric('qty_base', { precision: 12, scale: 3, mode: 'number' }).notNull(),
  recordedBy: uuid('recorded_by').notNull(),
  syncActive: boolean('sync_active').notNull().default(true),
  clientTs: ts('client_ts').notNull(),
});
