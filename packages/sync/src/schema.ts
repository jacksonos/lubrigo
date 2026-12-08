// Local SQLite schema (PowerSync). Mirrors the synced columns of packages/db; ids are implicit.
// uuid/timestamptz/jsonb arrive as text, booleans as 0/1 integers.
import { column, Schema, Table } from '@powersync/web';

const t = column.text;
const i = column.integer;

export const tables = {
  tenant: new Table({ ruc: t, legal_name: t, trade_name: t, status: t, plan: t, settings: t }),
  branch: new Table({
    tenant_id: t,
    name: t,
    address: t,
    attendance_method: t,
    latitude: t,
    longitude: t,
    geofence_meters: i,
    active: i,
  }),
  bay: new Table({ tenant_id: t, branch_id: t, name: t, kind: t, active: i }, { indexes: { branch: ['branch_id'] } }),
  terminal: new Table({ tenant_id: t, branch_id: t, device_id: t, name: t, active: i }),
  collaborator: new Table(
    { tenant_id: t, branch_id: t, user_id: t, full_name: t, role: t, pin_hash: t, active: i },
    { indexes: { branch: ['branch_id'] } },
  ),
  device: new Table({ tenant_id: t, branch_id: t, name: t, kind: t, revoked_at: t }),
  command_log: new Table(
    {
      tenant_id: t,
      branch_id: t,
      device_id: t,
      actor_id: t,
      actor_kind: t,
      device_seq: i,
      type: t,
      version: i,
      payload: t,
      result: t,
      reject_code: t,
      reject_detail: t,
      client_ts: t,
      server_ts: t,
    },
    { indexes: { result: ['result'], seq: ['device_seq'] } },
  ),
  alert: new Table({
    tenant_id: t,
    branch_id: t,
    kind: t,
    severity: t,
    message: t,
    data: t,
    created_at: t,
    resolved_at: t,
  }),
};

export const AppSchema = new Schema(tables);
export type Database = (typeof AppSchema)['types'];
