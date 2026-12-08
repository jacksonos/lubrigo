// Public tracking snapshot (M-05, RN-018): no personal data, plate masked.
import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import { schema, withTenant, type Db } from '@lubriflow/db';
import { etaMinutes, maskPlate, resolveSettings, STATUS_LABEL, totals, type OrderStatus } from '@lubriflow/domain';
import type { Storage } from '../../infra/storage.ts';

const { serviceOrder, serviceOrderItem, orderPhoto, vehicle, branch, tenant, bay } = schema;

export type TrackingSnapshot = {
  orderId: string;
  code: string;
  status: OrderStatus;
  statusLabel: string;
  statusSince: string;
  plate: string;
  vehicle: string;
  business: string;
  branch: string;
  etaMinutes: number | null;
  items: { id: string; description: string; qty: number; unitPriceCents: number; isExtra: boolean; approval: string }[];
  totalCents: number;
  photos: { kind: string; url: string }[];
  readyAt: string | null;
  deliveredAt: string | null;
};

export type Located = { orderId: string; tenantId: string };

export async function locate(db: Db, hash: string): Promise<Located | null> {
  const { rows } = await db.execute<{ order_id: string; tenant_id: string }>(
    sql`select * from tracking_find_order(${hash})`,
  );
  return rows[0] ? { orderId: rows[0].order_id, tenantId: rows[0].tenant_id } : null;
}

export async function buildSnapshot(db: Db, storage: Storage, loc: Located): Promise<TrackingSnapshot | null> {
  return withTenant(db, loc.tenantId, async (tx) => {
    const [o] = await tx.select().from(serviceOrder).where(eq(serviceOrder.id, loc.orderId));
    if (!o) return null;
    const [t] = await tx.select().from(tenant).where(eq(tenant.id, loc.tenantId));
    const settings = resolveSettings(t?.settings);
    if (o.deliveredAt && Date.now() - o.deliveredAt.getTime() > settings.trackingDaysAfterDelivery * 86400_000)
      return null;
    if (o.status === 'cancelled') return null;
    const [v] = await tx.select().from(vehicle).where(eq(vehicle.id, o.vehicleId));
    const [b] = await tx.select().from(branch).where(eq(branch.id, o.branchId));
    const items = await tx
      .select()
      .from(serviceOrderItem)
      .where(eq(serviceOrderItem.orderId, o.id))
      .orderBy(asc(serviceOrderItem.createdAt));
    const photos = await tx
      .select()
      .from(orderPhoto)
      .where(and(eq(orderPhoto.orderId, o.id), inArray(orderPhoto.kind, ['damage', 'work', 'qc'])));

    let eta: number | null = null;
    if (o.status === 'queued' || o.status === 'received') {
      const ahead = await tx
        .select({ m: sql<number>`coalesce(sum(${serviceOrder.standardMinutes}), 0)::int` })
        .from(serviceOrder)
        .where(
          and(
            eq(serviceOrder.branchId, o.branchId),
            inArray(serviceOrder.status, ['queued', 'in_progress']),
            lt(serviceOrder.createdClientTs, o.createdClientTs),
          ),
        );
      const [{ n }] = (await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(bay)
        .where(and(eq(bay.branchId, o.branchId), eq(bay.active, true)))) as [{ n: number }];
      eta = etaMinutes(Number(ahead[0]?.m ?? 0), n, o.standardMinutes);
    } else if (o.status === 'in_progress' || o.status === 'quality_check') {
      const elapsed = (Date.now() - o.statusSince.getTime()) / 60000;
      eta = Math.max(5, Math.ceil(o.standardMinutes - elapsed));
    } else if (o.status === 'ready') eta = 0;

    const billable = items.filter((i) => i.approval === 'approved');
    return {
      orderId: o.id,
      code: o.code,
      status: o.status as OrderStatus,
      statusLabel: STATUS_LABEL[o.status as OrderStatus],
      statusSince: o.statusSince.toISOString(),
      plate: maskPlate(v?.plate ?? ''),
      vehicle: [v?.make, v?.model].filter(Boolean).join(' '),
      business: t?.tradeName ?? t?.legalName ?? '',
      branch: b?.name ?? '',
      etaMinutes: eta,
      items: items.map((i) => ({
        id: i.id,
        description: i.description,
        qty: i.qty,
        unitPriceCents: i.unitPriceCents,
        isExtra: i.isExtra,
        approval: i.approval,
      })),
      totalCents: totals(billable.map((i) => ({ unitPrice: i.unitPriceCents, qty: i.qty }))).total,
      photos: await Promise.all(
        photos.map(async (p) => ({ kind: p.kind, url: await storage.getUrl(p.objectKey, 900) })),
      ),
      readyAt: o.readyAt?.toISOString() ?? null,
      deliveredAt: o.deliveredAt?.toISOString() ?? null,
    };
  });
}
