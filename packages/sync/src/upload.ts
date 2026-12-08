// Turns the PowerSync CRUD queue into command envelopes: only new command_log rows are
// uploaded; optimistic projection CRUD is dropped (offline-sync-design, write path).
import type { CrudEntry } from '@powersync/web';

export type UploadEnvelope = {
  id: string;
  type: string;
  version: number;
  payload: unknown;
  tenantId: string;
  branchId: string;
  deviceId: string;
  actorId: string;
  actorKind: string;
  deviceSeq: number;
  clientTs: string;
};

export function commandsFromCrud(entries: readonly CrudEntry[]): UploadEnvelope[] {
  const out: UploadEnvelope[] = [];
  for (const e of entries) {
    if (e.table !== 'command_log' || e.op !== 'PUT' || !e.opData) continue;
    const d = e.opData as Record<string, unknown>;
    if (d.result !== 'pending') continue;
    out.push({
      id: e.id,
      type: String(d.type),
      version: Number(d.version),
      payload: typeof d.payload === 'string' ? JSON.parse(d.payload) : d.payload,
      tenantId: String(d.tenant_id),
      branchId: String(d.branch_id),
      deviceId: String(d.device_id),
      actorId: String(d.actor_id),
      actorKind: String(d.actor_kind),
      deviceSeq: Number(d.device_seq),
      clientTs: String(d.client_ts),
    });
  }
  return out;
}
