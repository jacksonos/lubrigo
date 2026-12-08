// Issues a command: in ONE local transaction store it as pending and apply the optimistic
// projection (ADR-002). The connector uploads it; the server result comes back via sync.
import { uuidv7 } from '@lubriflow/domain';
import type { Transaction } from '@powersync/web';
import { db } from './db.ts';
import { nextDeviceSeq } from './device.ts';
import { currentActor, sessionStore } from './session.ts';

export class NotAllowedError extends Error {}

/** PowerSync tables are views: no ON CONFLICT / INSERT OR REPLACE. Update, else insert. */
export async function upsertRow(tx: Transaction, table: string, id: string, cols: Record<string, unknown>) {
  const keys = Object.keys(cols);
  const exists = await tx.getOptional(`SELECT id FROM ${table} WHERE id = ?`, [id]);
  if (exists) {
    await tx.execute(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [
      ...keys.map((k) => cols[k]),
      id,
    ]);
  } else {
    await tx.execute(`INSERT INTO ${table} (id, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`, [
      id,
      ...keys.map((k) => cols[k]),
    ]);
  }
}

export async function issue(
  type: string,
  payload: Record<string, unknown>,
  project?: (
    tx: Transaction,
    ctx: { now: string; actorId: string; branchId: string; tenantId: string },
  ) => Promise<void>,
  version = 1,
): Promise<string> {
  const { session, branchId } = sessionStore.get();
  const actor = currentActor();
  if (!session?.device || !branchId || !actor) throw new NotAllowedError('Sesión o sucursal no seleccionada');
  const id = uuidv7();
  const now = new Date().toISOString();
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO command_log (id, tenant_id, branch_id, device_id, actor_id, actor_kind, device_seq, type, version, payload, result, client_ts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [
        id,
        session.tenant.id,
        branchId,
        session.device!.id,
        actor.id,
        actor.kind,
        nextDeviceSeq(),
        type,
        version,
        JSON.stringify(payload),
        now,
      ],
    );
    if (project) await project(tx, { now, actorId: actor.id, branchId, tenantId: session.tenant.id });
  });
  return id;
}

export type Step = {
  type: string;
  payload: Record<string, unknown>;
  project?: (
    tx: Transaction,
    ctx: { now: string; actorId: string; branchId: string; tenantId: string },
  ) => Promise<void>;
  version?: number;
};

/** Several commands in ONE local transaction (e.g. reception: customer + vehicle + order). */
export async function issueMany(steps: Step[]): Promise<string[]> {
  const { session, branchId } = sessionStore.get();
  const actor = currentActor();
  if (!session?.device || !branchId || !actor) throw new NotAllowedError('Sesión o sucursal no seleccionada');
  const ids: string[] = [];
  const now = new Date().toISOString();
  await db.writeTransaction(async (tx) => {
    for (const s of steps) {
      const id = uuidv7();
      ids.push(id);
      await tx.execute(
        `INSERT INTO command_log (id, tenant_id, branch_id, device_id, actor_id, actor_kind, device_seq, type, version, payload, result, client_ts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [
          id,
          session.tenant.id,
          branchId,
          session.device!.id,
          actor.id,
          actor.kind,
          nextDeviceSeq(),
          s.type,
          s.version ?? 1,
          JSON.stringify(s.payload),
          now,
        ],
      );
      if (s.project) await s.project(tx, { now, actorId: actor.id, branchId, tenantId: session.tenant.id });
    }
  });
  return ids;
}
