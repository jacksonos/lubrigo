// Issues a command: in ONE local transaction, store it as pending and apply the
// optimistic projection with the same shared domain rules the API uses.
import { uuidv7 } from 'uuidv7';
import { canTransition, normalizePlate, type OrderStatus } from '../../shared/domain';
import { db } from './db';
import { device, nextDeviceSeq } from './device';

type Tx = Parameters<Parameters<typeof db.writeTransaction>[0]>[0];

async function record(tx: Tx, type: string, payload: object, clientTs: string) {
  await tx.execute(
    `INSERT INTO command_log (id, tenant_id, branch_id, device_id, device_seq, type, payload, result, client_ts)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [uuidv7(), device.tenantId, device.branchId, device.deviceId, nextDeviceSeq(), type, JSON.stringify(payload), clientTs],
  );
}

export async function createOrder(rawPlate: string): Promise<string> {
  const orderId = uuidv7();
  const plate = normalizePlate(rawPlate);
  const now = new Date().toISOString();
  await db.writeTransaction(async (tx) => {
    await record(tx, 'CreateOrder', { orderId, plate }, now);
    await tx.execute(
      `INSERT INTO service_order (id, tenant_id, branch_id, plate, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'queued', ?, ?)`,
      [orderId, device.tenantId, device.branchId, plate, now, now],
    );
  });
  return orderId;
}

export async function changeStatus(orderId: string, from: OrderStatus, to: OrderStatus) {
  if (!canTransition(from, to)) throw new Error(`invalid transition ${from} -> ${to}`);
  const now = new Date().toISOString();
  await db.writeTransaction(async (tx) => {
    await record(tx, 'ChangeOrderStatus', { orderId, from, to }, now);
    await tx.execute(`UPDATE service_order SET status = ?, updated_at = ? WHERE id = ?`, [to, now, orderId]);
  });
}
