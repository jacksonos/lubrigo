// Order commands with their optimistic projections (mirror of the API handlers).
import { newTrackingToken, trackingHash, uuidv7, type OrderStatus } from '@lubriflow/domain';
import { compressImage, objectKey, queueUpload } from '../../lib/attachments.ts';
import { issue, upsertRow } from '../../lib/commands.ts';
import type { Sellable } from '../../lib/catalog.ts';

export function changeStatus(orderId: string, from: OrderStatus, to: OrderStatus, reason?: string) {
  return issue('ChangeOrderStatus', { orderId, from, to, reason: reason ?? null }, async (tx, c) => {
    const extra =
      to === 'ready'
        ? ', ready_at = ?, qc_by = ?'
        : to === 'delivered'
          ? ', delivered_at = ?, qc_by = qc_by'
          : to === 'cancelled'
            ? ', cancel_reason = ?, qc_by = qc_by'
            : '';
    const params: unknown[] = [to, c.now];
    if (to === 'ready') params.push(c.now, c.actorId);
    if (to === 'delivered') params.push(c.now);
    if (to === 'cancelled') params.push(reason ?? null);
    await tx.execute(`UPDATE service_order SET status = ?, status_since = ?${extra} WHERE id = ?`, [
      ...params,
      orderId,
    ]);
    await tx.execute(
      'INSERT INTO order_status_event (id, tenant_id, branch_id, order_id, from_status, to_status, actor_id, reason, client_ts) VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?, ?)',
      [c.tenantId, c.branchId, orderId, from, to, c.actorId, reason ?? null, c.now],
    );
  });
}

export function assign(orderId: string, bayId: string | null, collaboratorIds: string[]) {
  return issue('AssignOrder', { orderId, bayId, collaboratorIds }, async (tx, c) => {
    await tx.execute('UPDATE service_order SET bay_id = ? WHERE id = ?', [bayId, orderId]);
    await tx.execute('DELETE FROM order_assignment WHERE order_id = ?', [orderId]);
    for (const cid of collaboratorIds) {
      await tx.execute(
        'INSERT INTO order_assignment (id, tenant_id, branch_id, order_id, collaborator_id, assigned_at) VALUES (uuid(), ?, ?, ?, ?, ?)',
        [c.tenantId, c.branchId, orderId, cid, c.now],
      );
    }
  });
}

export function addItem(orderId: string, s: Sellable, qty: number, isExtra: boolean) {
  const itemId = uuidv7();
  return issue(
    'AddOrderItem',
    { orderId, isExtra, item: { itemId, kind: s.kind, refId: s.refId, qty, unitPriceCents: s.priceCents ?? 0 } },
    async (tx, c) => {
      await tx.execute(
        `INSERT INTO service_order_item (id, tenant_id, branch_id, order_id, item_kind, ref_id, description, qty, unit_price_cents, standard_minutes, is_extra, approval, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          c.tenantId,
          c.branchId,
          orderId,
          s.kind,
          s.refId,
          s.name,
          qty,
          s.priceCents ?? 0,
          s.standardMinutes,
          isExtra ? 1 : 0,
          isExtra ? 'pending' : 'approved',
          c.actorId,
          c.now,
        ],
      );
    },
  );
}

export function removeItem(orderId: string, itemId: string) {
  return issue('RemoveOrderItem', { orderId, itemId }, async (tx) => {
    await tx.execute('DELETE FROM service_order_item WHERE id = ?', [itemId]);
    await tx.execute('DELETE FROM item_consumption WHERE order_item_id = ?', [itemId]);
  });
}

export function decideExtra(
  orderId: string,
  itemId: string,
  decision: 'approved' | 'rejected',
  channel: 'presencial' | 'telefono',
) {
  return issue('DecideExtra', { orderId, itemId, decision, channel }, async (tx, c) => {
    await tx.execute('UPDATE service_order_item SET approval = ?, approval_channel = ?, approval_at = ? WHERE id = ?', [
      decision,
      channel,
      c.now,
      itemId,
    ]);
  });
}

export function recordConsumption(
  orderId: string,
  itemId: string,
  productId: string,
  qtyBase: number,
  consumptionId = uuidv7(),
) {
  return issue('RecordConsumption', { consumptionId, orderId, itemId, productId, qtyBase }, async (tx, c) => {
    await upsertRow(tx, 'item_consumption', consumptionId, {
      tenant_id: c.tenantId,
      branch_id: c.branchId,
      order_id: orderId,
      order_item_id: itemId,
      product_id: productId,
      qty_base: qtyBase,
      recorded_by: c.actorId,
      client_ts: c.now,
    });
  });
}

export function removeConsumption(orderId: string, consumptionId: string) {
  return issue('RemoveConsumption', { orderId, consumptionId }, async (tx) => {
    await tx.execute('DELETE FROM item_consumption WHERE id = ?', [consumptionId]);
  });
}

export async function addPhoto(orderId: string, kind: 'work' | 'qc', file: Blob, note: string | null) {
  const photoId = uuidv7();
  const key = objectKey(kind, orderId, photoId);
  await queueUpload(key, await compressImage(file));
  return issue('AddOrderPhoto', { photoId, orderId, kind, objectKey: key, note }, async (tx, c) => {
    await tx.execute(
      'INSERT INTO order_photo (id, tenant_id, branch_id, order_id, kind, object_key, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [photoId, c.tenantId, c.branchId, orderId, kind, key, note, c.actorId, c.now],
    );
  });
}

export function updateNotes(orderId: string, notes: string) {
  return issue('UpdateOrderNotes', { orderId, notes }, async (tx) => {
    await tx.execute('UPDATE service_order SET notes = ? WHERE id = ?', [notes, orderId]);
  });
}

export async function regenerateToken(orderId: string): Promise<string> {
  const token = newTrackingToken();
  const hash = await trackingHash(token);
  await issue('RegenerateTrackingToken', { orderId, trackingTokenHash: hash }, async (tx) => {
    await tx.execute('UPDATE service_order SET tracking_token_hash = ? WHERE id = ?', [hash, orderId]);
    await upsertRow(tx, 'tracking_secret', orderId, { order_id: orderId, token });
  });
  return token;
}

export const trackingUrl = (token: string) => `${location.origin}/t/${token}`;
