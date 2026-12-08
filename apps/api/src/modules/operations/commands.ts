// Commands for customers, vehicles and service orders (M-01, M-03; RN-005..RN-017).
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { schema, type Tx } from '@lubriflow/db';
import {
  canTransition,
  isOpen,
  isValidDoc,
  isValidPlate,
  nextMaintenance,
  normalizePlate,
  ORDER_STATUSES,
  orderCode,
  reject,
  uuidv7,
  VEHICLE_TYPES,
  type OrderStatus,
} from '@lubriflow/domain';
import { defineCommand, type CommandCtx } from '../../sync/registry.ts';
import { deliveryGuards, onCancelled, onDelivered, type OrderRow } from './hooks.ts';
import { orderChanged } from './notify.ts';

const {
  customer,
  vehicle,
  vehicleDriver,
  entityAlias,
  service,
  servicePrice,
  product,
  productPrice,
  combo,
  comboPrice,
  serviceOrder,
  serviceOrderItem,
  orderAssignment,
  orderStatusEvent,
  orderPhoto,
  itemConsumption,
  bay,
  collaborator,
} = schema;

// ---------- alias resolution (offline duplicates) ----------

export async function resolveId(tx: Tx, entity: 'vehicle' | 'customer', id: string): Promise<string> {
  const [a] = await tx
    .select({ t: entityAlias.targetId })
    .from(entityAlias)
    .where(and(eq(entityAlias.entity, entity), eq(entityAlias.aliasId, id)));
  return a?.t ?? id;
}

async function addAlias(tx: Tx, ctx: CommandCtx, entity: 'vehicle' | 'customer', aliasId: string, targetId: string) {
  if (aliasId === targetId) return;
  await tx
    .insert(entityAlias)
    .values({ id: uuidv7(), tenantId: ctx.tenantId, entity, aliasId, targetId })
    .onConflictDoNothing();
}

// ---------- customers and vehicles ----------

const CustomerPayload = z.object({
  customerId: z.uuid(),
  docType: z.enum(['DNI', 'RUC', 'NONE']),
  docNumber: z.string().trim().nullish(),
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(20).nullish(),
  email: z.string().trim().max(120).nullish(),
  address: z.string().trim().max(250).nullish(),
  whatsappConsent: z.boolean().default(false),
});

export async function upsertCustomer(tx: Tx, ctx: CommandCtx, p: z.infer<typeof CustomerPayload>): Promise<string> {
  const docNumber = p.docType === 'NONE' ? null : (p.docNumber ?? null);
  if (!isValidDoc(p.docType, docNumber)) reject('VALIDATION_FAILED', 'documento inválido (RN-008)');
  let targetId = await resolveId(tx, 'customer', p.customerId);
  if (docNumber) {
    const [dup] = await tx
      .select({ id: customer.id })
      .from(customer)
      .where(and(eq(customer.docNumber, docNumber), ne(customer.id, targetId)));
    if (dup) {
      await addAlias(tx, ctx, 'customer', p.customerId, dup.id);
      targetId = dup.id;
    }
  }
  const values = {
    docType: p.docType,
    docNumber,
    name: p.name,
    phone: p.phone ?? null,
    email: p.email ?? null,
    address: p.address ?? null,
    whatsappConsent: p.whatsappConsent,
  };
  await tx
    .insert(customer)
    .values({ id: targetId, tenantId: ctx.tenantId, ...values })
    .onConflictDoUpdate({ target: customer.id, set: { ...values, updatedAt: new Date() } });
  return targetId;
}

defineCommand({
  type: 'UpsertCustomer',
  version: 1,
  cap: 'customers.write',
  schema: CustomerPayload,
  async handle(tx, ctx, p) {
    await upsertCustomer(tx, ctx, p);
  },
});

const VehiclePayload = z.object({
  vehicleId: z.uuid(),
  plate: z.string().trim().min(3).max(12),
  vehicleType: z.enum(VEHICLE_TYPES),
  make: z.string().trim().max(60).nullish(),
  model: z.string().trim().max(60).nullish(),
  year: z.number().int().min(1950).max(2100).nullish(),
  engine: z.string().trim().max(60).nullish(),
  vin: z.string().trim().max(40).nullish(),
  color: z.string().trim().max(30).nullish(),
  customerId: z.uuid().nullish(),
});

defineCommand({
  type: 'UpsertVehicle',
  version: 1,
  cap: 'customers.write',
  schema: VehiclePayload,
  async handle(tx, ctx, p) {
    const plate = normalizePlate(p.plate);
    if (!isValidPlate(plate)) reject('VALIDATION_FAILED', 'placa inválida');
    let targetId = await resolveId(tx, 'vehicle', p.vehicleId);
    const [dup] = await tx
      .select({ id: vehicle.id })
      .from(vehicle)
      .where(and(eq(vehicle.plate, plate), ne(vehicle.id, targetId)));
    if (dup) {
      // RN-005: the plate already exists (another tablet created it offline): merge.
      await addAlias(tx, ctx, 'vehicle', p.vehicleId, dup.id);
      targetId = dup.id;
    }
    const values = {
      plate,
      vehicleType: p.vehicleType,
      make: p.make ?? null,
      model: p.model ?? null,
      year: p.year ?? null,
      engine: p.engine ?? null,
      vin: p.vin ?? null,
      color: p.color ?? null,
    };
    await tx
      .insert(vehicle)
      .values({ id: targetId, tenantId: ctx.tenantId, ...values })
      .onConflictDoUpdate({ target: vehicle.id, set: { ...values, updatedAt: new Date() } });
    if (p.customerId) {
      const customerId = await resolveId(tx, 'customer', p.customerId);
      await tx
        .insert(vehicleDriver)
        .values({ id: uuidv7(), tenantId: ctx.tenantId, vehicleId: targetId, customerId, isOwner: true })
        .onConflictDoNothing();
    }
  },
});

// ---------- order items ----------

const ItemInput = z.object({
  itemId: z.uuid(),
  kind: z.enum(['service', 'product', 'combo']),
  refId: z.uuid(),
  qty: z.number().positive().max(10000),
  unitPriceCents: z.number().int().nonnegative(),
});
type ItemInput = z.infer<typeof ItemInput>;

/** Validates the catalog entry and its price for the branch and vehicle type (RN-009). */
async function describeItem(tx: Tx, ctx: CommandCtx, vehicleType: string, it: ItemInput) {
  if (it.kind === 'service') {
    const [s] = await tx.select().from(service).where(eq(service.id, it.refId));
    if (!s) reject('NOT_FOUND', 'servicio');
    const [price] = await tx
      .select()
      .from(servicePrice)
      .where(
        and(
          eq(servicePrice.serviceId, it.refId),
          eq(servicePrice.branchId, ctx.branchId),
          eq(servicePrice.vehicleType, vehicleType),
        ),
      );
    if (!price) reject('NO_PRICE', `${s.name} / ${vehicleType}`);
    return { description: s.name, standardMinutes: s.standardMinutes };
  }
  if (it.kind === 'product') {
    const [pr] = await tx.select().from(product).where(eq(product.id, it.refId));
    if (!pr) reject('NOT_FOUND', 'producto');
    const [price] = await tx
      .select()
      .from(productPrice)
      .where(and(eq(productPrice.productId, it.refId), eq(productPrice.branchId, ctx.branchId)));
    if (!price) reject('NO_PRICE', pr.name);
    if (!pr.fractionable && !Number.isInteger(it.qty)) reject('VALIDATION_FAILED', 'el producto no es fraccionable');
    return { description: pr.name, standardMinutes: 0 };
  }
  const [c] = await tx.select().from(combo).where(eq(combo.id, it.refId));
  if (!c) reject('NOT_FOUND', 'combo');
  const [price] = await tx
    .select()
    .from(comboPrice)
    .where(
      and(
        eq(comboPrice.comboId, it.refId),
        eq(comboPrice.branchId, ctx.branchId),
        eq(comboPrice.vehicleType, vehicleType),
      ),
    );
  if (!price) reject('NO_PRICE', `${c.name} / ${vehicleType}`);
  const mins = await tx.execute<{ m: number }>(sql`
    select coalesce(sum(s.standard_minutes), 0)::int as m from combo_item ci join service s on s.id = ci.ref_id
    where ci.combo_id = ${it.refId} and ci.item_kind = 'service'`);
  return { description: c.name, standardMinutes: Number(mins.rows[0]?.m ?? 0) };
}

async function insertItem(
  tx: Tx,
  ctx: CommandCtx,
  order: { id: string; vehicleType: string },
  it: ItemInput,
  isExtra: boolean,
) {
  const d = await describeItem(tx, ctx, order.vehicleType, it);
  await tx.insert(serviceOrderItem).values({
    id: it.itemId,
    tenantId: ctx.tenantId,
    branchId: ctx.branchId,
    orderId: order.id,
    itemKind: it.kind,
    refId: it.refId,
    description: d.description,
    qty: it.qty,
    unitPriceCents: it.unitPriceCents,
    standardMinutes: d.standardMinutes,
    isExtra,
    approval: isExtra ? 'pending' : 'approved',
    createdBy: ctx.actorId,
  });
  return d.standardMinutes * (it.kind === 'product' ? 0 : it.qty);
}

async function refreshStandardMinutes(tx: Tx, orderId: string) {
  await tx.execute(sql`
    update service_order set standard_minutes = coalesce((
      select sum(standard_minutes * qty)::int from service_order_item
      where order_id = ${orderId} and approval <> 'rejected' and item_kind <> 'product'), 0), updated_at = now()
    where id = ${orderId}`);
}

// ---------- orders ----------

async function loadOrder(tx: Tx, ctx: CommandCtx, orderId: string, forUpdate = true) {
  const q = tx
    .select()
    .from(serviceOrder)
    .where(and(eq(serviceOrder.id, orderId), eq(serviceOrder.branchId, ctx.branchId)));
  const [o] = forUpdate ? await q.for('update') : await q;
  if (!o) reject('NOT_FOUND', 'orden');
  return o;
}

function assertEditable(status: string) {
  if (!isOpen(status as OrderStatus)) reject('INVALID_TRANSITION', 'la orden está cerrada (RN-016)');
}

const Damage = z.object({ note: z.string().max(200), photoId: z.uuid().nullish() });

const CreateOrderPayload = z.object({
  orderId: z.uuid(),
  vehicleId: z.uuid(),
  customerId: z.uuid().nullish(),
  km: z.number().int().nonnegative().nullish(),
  kmCorrection: z.boolean().default(false),
  fuelLevel: z.string().max(5).nullish(),
  checklist: z.record(z.string(), z.enum(['ok', 'warn', 'bad', 'na'])).default({}),
  damages: z.array(Damage).max(30).default([]),
  valuables: z.string().max(500).nullish(),
  notes: z.string().max(1000).nullish(),
  signatureKey: z.string().max(300).nullish(),
  trackingTokenHash: z.string().regex(/^[0-9a-f]{64}$/),
  items: z.array(ItemInput).max(50).default([]),
  checkInComplete: z.boolean().default(true),
});

function checkInIssues(p: { km?: number | null; damages: { photoId?: string | null }[] }): string | null {
  if (p.km === null || p.km === undefined) return 'falta el kilometraje (RN-012)';
  if (p.damages.some((d) => !d.photoId)) return 'cada daño marcado necesita una foto (RN-012)';
  return null;
}

defineCommand({
  type: 'CreateOrder',
  version: 1,
  cap: 'orders.create',
  schema: CreateOrderPayload,
  async handle(tx, ctx, p) {
    const vehicleId = await resolveId(tx, 'vehicle', p.vehicleId);
    const [v] = await tx.select().from(vehicle).where(eq(vehicle.id, vehicleId));
    if (!v) reject('NOT_FOUND', 'vehículo');
    if (!v.vehicleType) reject('VALIDATION_FAILED', 'el vehículo no tiene tipo (RN-006)');
    if (p.km !== null && p.km !== undefined && v.lastKm !== null && p.km < v.lastKm) {
      // RN-007: lower km only as a correction by OWN or MGR.
      if (!(p.kmCorrection && (ctx.role === 'OWN' || ctx.role === 'MGR')))
        reject('VALIDATION_FAILED', `km menor al último registrado (${v.lastKm})`);
    }
    if (p.checkInComplete) {
      const issue = checkInIssues(p);
      if (issue) reject('VALIDATION_FAILED', issue);
    }
    const customerId = p.customerId ? await resolveId(tx, 'customer', p.customerId) : null;
    const status: OrderStatus = p.checkInComplete ? 'queued' : 'received';
    await tx.insert(serviceOrder).values({
      id: p.orderId,
      tenantId: ctx.tenantId,
      branchId: ctx.branchId,
      code: orderCode(p.orderId),
      vehicleId,
      customerId,
      status,
      statusSince: ctx.clientTs,
      km: p.km ?? null,
      fuelLevel: p.fuelLevel ?? null,
      checklist: p.checklist,
      damages: p.damages,
      valuables: p.valuables ?? null,
      notes: p.notes ?? null,
      signatureKey: p.signatureKey ?? null,
      trackingTokenHash: p.trackingTokenHash,
      createdBy: ctx.actorId,
      createdClientTs: ctx.clientTs,
    });
    await tx.insert(orderStatusEvent).values({
      id: uuidv7(),
      tenantId: ctx.tenantId,
      branchId: ctx.branchId,
      orderId: p.orderId,
      fromStatus: null,
      toStatus: status,
      actorId: ctx.actorId,
      clientTs: ctx.clientTs,
    });
    for (const it of p.items) await insertItem(tx, ctx, { id: p.orderId, vehicleType: v.vehicleType }, it, false);
    await refreshStandardMinutes(tx, p.orderId);
    if (p.km !== null && p.km !== undefined)
      await tx.update(vehicle).set({ lastKm: p.km, updatedAt: new Date() }).where(eq(vehicle.id, vehicleId));
    orderChanged(ctx, p.orderId);
  },
});

defineCommand({
  type: 'CompleteCheckIn',
  version: 1,
  cap: 'orders.create',
  schema: z.object({
    orderId: z.uuid(),
    km: z.number().int().nonnegative(),
    fuelLevel: z.string().max(5).nullish(),
    checklist: z.record(z.string(), z.enum(['ok', 'warn', 'bad', 'na'])).default({}),
    damages: z.array(Damage).max(30).default([]),
    valuables: z.string().max(500).nullish(),
    signatureKey: z.string().max(300).nullish(),
  }),
  async handle(tx, ctx, p) {
    const o = await loadOrder(tx, ctx, p.orderId);
    if (o.status !== 'received') reject('STALE_STATE');
    const issue = checkInIssues(p);
    if (issue) reject('VALIDATION_FAILED', issue);
    await tx
      .update(serviceOrder)
      .set({
        km: p.km,
        fuelLevel: p.fuelLevel ?? null,
        checklist: p.checklist,
        damages: p.damages,
        valuables: p.valuables ?? null,
        signatureKey: p.signatureKey ?? null,
        status: 'queued',
        statusSince: ctx.clientTs,
        updatedAt: new Date(),
      })
      .where(eq(serviceOrder.id, o.id));
    await tx.insert(orderStatusEvent).values({
      id: uuidv7(),
      tenantId: ctx.tenantId,
      branchId: ctx.branchId,
      orderId: o.id,
      fromStatus: 'received',
      toStatus: 'queued',
      actorId: ctx.actorId,
      clientTs: ctx.clientTs,
    });
    await tx.update(vehicle).set({ lastKm: p.km, updatedAt: new Date() }).where(eq(vehicle.id, o.vehicleId));
    orderChanged(ctx, o.id);
  },
});

defineCommand({
  type: 'AddOrderItem',
  version: 1,
  cap: 'orders.work',
  schema: z.object({ orderId: z.uuid(), item: ItemInput, isExtra: z.boolean().default(false) }),
  async handle(tx, ctx, p) {
    const o = await loadOrder(tx, ctx, p.orderId);
    assertEditable(o.status);
    // Items added once work started are extras that need the customer's approval (RN-014).
    const isExtra = p.isExtra || !['received', 'queued'].includes(o.status);
    if (!isExtra && ctx.role === 'OPR') reject('FORBIDDEN', 'el operario solo propone adicionales');
    const [v] = await tx.select({ vehicleType: vehicle.vehicleType }).from(vehicle).where(eq(vehicle.id, o.vehicleId));
    await insertItem(tx, ctx, { id: o.id, vehicleType: v!.vehicleType }, p.item, isExtra);
    await refreshStandardMinutes(tx, o.id);
    orderChanged(ctx, o.id);
  },
});

defineCommand({
  type: 'RemoveOrderItem',
  version: 1,
  cap: 'orders.create',
  schema: z.object({ orderId: z.uuid(), itemId: z.uuid() }),
  async handle(tx, ctx, p) {
    const o = await loadOrder(tx, ctx, p.orderId);
    assertEditable(o.status);
    const rows = await tx
      .delete(serviceOrderItem)
      .where(and(eq(serviceOrderItem.id, p.itemId), eq(serviceOrderItem.orderId, o.id)))
      .returning({ id: serviceOrderItem.id });
    if (!rows.length) reject('NOT_FOUND', 'ítem');
    await tx.delete(itemConsumption).where(eq(itemConsumption.orderItemId, p.itemId));
    await refreshStandardMinutes(tx, o.id);
    orderChanged(ctx, o.id);
  },
});

export async function decideExtra(
  tx: Tx,
  ctx: Pick<CommandCtx, 'branchId'> | null,
  orderId: string,
  itemId: string,
  decision: 'approved' | 'rejected',
  channel: string,
  at: Date,
) {
  const [it] = await tx
    .select()
    .from(serviceOrderItem)
    .where(and(eq(serviceOrderItem.id, itemId), eq(serviceOrderItem.orderId, orderId)))
    .for('update');
  if (!it || (ctx && it.branchId !== ctx.branchId)) reject('NOT_FOUND', 'ítem');
  if (!it.isExtra) reject('VALIDATION_FAILED', 'no es un adicional');
  if (it.approval !== 'pending') reject('STALE_STATE', 'el adicional ya fue decidido');
  const [o] = await tx.select({ status: serviceOrder.status }).from(serviceOrder).where(eq(serviceOrder.id, orderId));
  assertEditable(o!.status);
  await tx
    .update(serviceOrderItem)
    .set({ approval: decision, approvalChannel: channel, approvalAt: at })
    .where(eq(serviceOrderItem.id, itemId));
  await refreshStandardMinutes(tx, orderId);
}

defineCommand({
  type: 'DecideExtra',
  version: 1,
  cap: 'orders.approveExtra',
  schema: z.object({
    orderId: z.uuid(),
    itemId: z.uuid(),
    decision: z.enum(['approved', 'rejected']),
    channel: z.enum(['presencial', 'telefono']),
  }),
  async handle(tx, ctx, p) {
    await decideExtra(tx, ctx, p.orderId, p.itemId, p.decision, p.channel, ctx.clientTs);
    orderChanged(ctx, p.orderId);
  },
});

defineCommand({
  type: 'AssignOrder',
  version: 1,
  cap: 'orders.assign',
  schema: z.object({ orderId: z.uuid(), bayId: z.uuid().nullish(), collaboratorIds: z.array(z.uuid()).max(6) }),
  async handle(tx, ctx, p) {
    const o = await loadOrder(tx, ctx, p.orderId);
    assertEditable(o.status);
    if (ctx.role === 'OPR') {
      // ◐⁴: an operator only takes a free order for themself.
      const current = await tx.select().from(orderAssignment).where(eq(orderAssignment.orderId, o.id));
      if (current.length > 0 || p.collaboratorIds.length !== 1 || p.collaboratorIds[0] !== ctx.actorId)
        reject('FORBIDDEN', 'el operario solo toma órdenes libres para sí');
    }
    if (p.collaboratorIds.length) {
      const cols = await tx
        .select({ id: collaborator.id })
        .from(collaborator)
        .where(
          and(
            inArray(collaborator.id, p.collaboratorIds),
            eq(collaborator.branchId, ctx.branchId),
            eq(collaborator.active, true),
          ),
        );
      if (cols.length !== p.collaboratorIds.length) reject('NOT_FOUND', 'operario');
    }
    if (p.bayId) {
      const [b] = await tx
        .select()
        .from(bay)
        .where(and(eq(bay.id, p.bayId), eq(bay.branchId, ctx.branchId)));
      if (!b) reject('NOT_FOUND', 'bahía');
      const [busy] = await tx
        .select({ id: serviceOrder.id })
        .from(serviceOrder)
        .where(
          and(
            eq(serviceOrder.bayId, p.bayId),
            ne(serviceOrder.id, o.id),
            inArray(serviceOrder.status, ['in_progress', 'quality_check']),
          ),
        );
      if (busy) reject('CONFLICT', 'la bahía está ocupada');
    }
    await tx.delete(orderAssignment).where(eq(orderAssignment.orderId, o.id));
    if (p.collaboratorIds.length) {
      await tx.insert(orderAssignment).values(
        p.collaboratorIds.map((cid) => ({
          id: uuidv7(),
          tenantId: ctx.tenantId,
          branchId: ctx.branchId,
          orderId: o.id,
          collaboratorId: cid,
          assignedAt: ctx.clientTs,
        })),
      );
    }
    await tx
      .update(serviceOrder)
      .set({ bayId: p.bayId ?? null, updatedAt: new Date() })
      .where(eq(serviceOrder.id, o.id));
    orderChanged(ctx, o.id);
  },
});

export async function changeStatus(
  tx: Tx,
  ctx: CommandCtx,
  orderId: string,
  from: OrderStatus,
  to: OrderStatus,
  reason?: string | null,
) {
  const o = await loadOrder(tx, ctx, orderId);
  if (o.status !== from) reject('STALE_STATE', `la orden está en ${o.status}`);
  if (!canTransition(from, to)) reject('INVALID_TRANSITION', `${from} → ${to}`);
  const row: OrderRow = {
    id: o.id,
    branchId: o.branchId,
    vehicleId: o.vehicleId,
    customerId: o.customerId,
    km: o.km,
    status: o.status,
  };
  const patch: Partial<typeof serviceOrder.$inferInsert> = {
    status: to,
    statusSince: ctx.clientTs,
    updatedAt: new Date(),
  };

  if (to === 'cancelled') {
    if (ctx.role !== 'OWN' && ctx.role !== 'MGR') reject('FORBIDDEN', 'cancelar requiere OWN o MGR (RN-017)');
    if (!reason?.trim()) reject('VALIDATION_FAILED', 'cancelar exige motivo (RN-017)');
    patch.cancelReason = reason;
  }
  if (from === 'received' && to === 'queued') reject('INVALID_TRANSITION', 'usa CompleteCheckIn');
  if (to === 'in_progress' && from === 'queued') {
    const [a] = await tx
      .select({ id: orderAssignment.id })
      .from(orderAssignment)
      .where(eq(orderAssignment.orderId, o.id))
      .limit(1);
    if (!a || !o.bayId) reject('MISSING_ASSIGNMENT', 'asigna operario y bahía (RN-013)');
  }
  if (from === 'quality_check' && to === 'in_progress' && !reason?.trim())
    reject('VALIDATION_FAILED', 'indica las observaciones');
  if (to === 'ready') {
    const [pending] = await tx
      .select({ id: serviceOrderItem.id })
      .from(serviceOrderItem)
      .where(and(eq(serviceOrderItem.orderId, o.id), eq(serviceOrderItem.approval, 'pending')))
      .limit(1);
    if (pending) reject('VALIDATION_FAILED', 'hay adicionales sin decidir');
    patch.qcBy = ctx.actorId;
    patch.readyAt = ctx.clientTs;
  }
  if (to === 'delivered') {
    for (const g of deliveryGuards) await g(tx, ctx, row);
    patch.deliveredAt = ctx.clientTs;
  }
  await tx.update(serviceOrder).set(patch).where(eq(serviceOrder.id, o.id));
  await tx.insert(orderStatusEvent).values({
    id: uuidv7(),
    tenantId: ctx.tenantId,
    branchId: ctx.branchId,
    orderId: o.id,
    fromStatus: from,
    toStatus: to,
    actorId: ctx.actorId,
    reason: reason ?? null,
    clientTs: ctx.clientTs,
  });

  if (to === 'delivered') {
    const services = await tx.execute<{ interval_km: number | null; interval_days: number | null }>(sql`
      select s.interval_km, s.interval_days from service_order_item i join service s on s.id = i.ref_id
      where i.order_id = ${o.id} and i.item_kind = 'service' and i.approval = 'approved'`);
    const next = nextMaintenance(
      o.km,
      ctx.clientTs,
      services.rows.map((r) => ({ intervalKm: r.interval_km, intervalDays: r.interval_days })),
    );
    if (next.km || next.date)
      await tx
        .update(vehicle)
        .set({ nextServiceKm: next.km, nextServiceDate: next.date, updatedAt: new Date() })
        .where(eq(vehicle.id, o.vehicleId));
    for (const h of onDelivered) await h(tx, ctx, row);
  }
  if (to === 'cancelled') for (const h of onCancelled) await h(tx, ctx, row);
  orderChanged(ctx, o.id);
}

defineCommand({
  type: 'ChangeOrderStatus',
  version: 1,
  cap: 'orders.work',
  schema: z.object({
    orderId: z.uuid(),
    from: z.enum(ORDER_STATUSES),
    to: z.enum(ORDER_STATUSES),
    reason: z.string().max(500).nullish(),
  }),
  async handle(tx, ctx, p) {
    await changeStatus(tx, ctx, p.orderId, p.from, p.to, p.reason);
  },
});

defineCommand({
  type: 'RecordConsumption',
  version: 1,
  cap: 'orders.work',
  schema: z.object({
    consumptionId: z.uuid(),
    orderId: z.uuid(),
    itemId: z.uuid(),
    productId: z.uuid(),
    qtyBase: z.number().positive().max(10000),
  }),
  async handle(tx, ctx, p) {
    const o = await loadOrder(tx, ctx, p.orderId, false);
    assertEditable(o.status);
    const [it] = await tx
      .select({ id: serviceOrderItem.id })
      .from(serviceOrderItem)
      .where(and(eq(serviceOrderItem.id, p.itemId), eq(serviceOrderItem.orderId, o.id)));
    if (!it) reject('NOT_FOUND', 'ítem');
    const [pr] = await tx.select({ id: product.id }).from(product).where(eq(product.id, p.productId));
    if (!pr) reject('NOT_FOUND', 'producto');
    await tx
      .insert(itemConsumption)
      .values({
        id: p.consumptionId,
        tenantId: ctx.tenantId,
        branchId: ctx.branchId,
        orderId: o.id,
        orderItemId: p.itemId,
        productId: p.productId,
        qtyBase: p.qtyBase,
        recordedBy: ctx.actorId,
        clientTs: ctx.clientTs,
      })
      .onConflictDoUpdate({ target: itemConsumption.id, set: { qtyBase: p.qtyBase, clientTs: ctx.clientTs } });
    orderChanged(ctx, o.id);
  },
});

defineCommand({
  type: 'RemoveConsumption',
  version: 1,
  cap: 'orders.work',
  schema: z.object({ consumptionId: z.uuid(), orderId: z.uuid() }),
  async handle(tx, ctx, p) {
    const o = await loadOrder(tx, ctx, p.orderId, false);
    assertEditable(o.status);
    await tx
      .delete(itemConsumption)
      .where(and(eq(itemConsumption.id, p.consumptionId), eq(itemConsumption.orderId, o.id)));
  },
});

defineCommand({
  type: 'AddOrderPhoto',
  version: 1,
  cap: 'orders.work',
  schema: z.object({
    photoId: z.uuid(),
    orderId: z.uuid(),
    kind: z.enum(['damage', 'work', 'qc', 'signature']),
    objectKey: z.string().max(300),
    note: z.string().max(200).nullish(),
  }),
  async handle(tx, ctx, p) {
    if (!p.objectKey.startsWith(`t/${ctx.tenantId}/`)) reject('FORBIDDEN_SCOPE', 'clave de archivo de otro tenant');
    const o = await loadOrder(tx, ctx, p.orderId, false);
    await tx
      .insert(orderPhoto)
      .values({
        id: p.photoId,
        tenantId: ctx.tenantId,
        branchId: ctx.branchId,
        orderId: o.id,
        kind: p.kind,
        objectKey: p.objectKey,
        note: p.note ?? null,
        createdBy: ctx.actorId,
      })
      .onConflictDoNothing();
    orderChanged(ctx, o.id);
  },
});

defineCommand({
  type: 'UpdateOrderNotes',
  version: 1,
  cap: 'orders.work',
  schema: z.object({ orderId: z.uuid(), notes: z.string().max(1000) }),
  async handle(tx, ctx, p) {
    const o = await loadOrder(tx, ctx, p.orderId);
    await tx.update(serviceOrder).set({ notes: p.notes, updatedAt: new Date() }).where(eq(serviceOrder.id, o.id));
  },
});

defineCommand({
  type: 'RegenerateTrackingToken',
  version: 1,
  cap: 'orders.create',
  schema: z.object({ orderId: z.uuid(), trackingTokenHash: z.string().regex(/^[0-9a-f]{64}$/) }),
  async handle(tx, ctx, p) {
    const o = await loadOrder(tx, ctx, p.orderId);
    await tx
      .update(serviceOrder)
      .set({ trackingTokenHash: p.trackingTokenHash, updatedAt: new Date() })
      .where(eq(serviceOrder.id, o.id));
    orderChanged(ctx, o.id);
  },
});
