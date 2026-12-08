// Issues a command: in ONE local transaction store it as pending and apply the optimistic
// projection (ADR-002). The connector uploads it; the server result comes back via sync.
import { uuidv7 } from '@lubriflow/domain';
import type { Transaction } from '@powersync/web';
import { db } from './db.ts';
import { nextDeviceSeq } from './device.ts';
import { currentActor, sessionStore } from './session.ts';

export class NotAllowedError extends Error {}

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
