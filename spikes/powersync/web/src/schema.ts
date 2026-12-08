import { column, Schema, Table } from '@powersync/web';

// Synced down by the branch_orders stream; written locally only as optimistic projection.
const service_order = new Table(
  {
    tenant_id: column.text,
    branch_id: column.text,
    plate: column.text,
    status: column.text,
    created_at: column.text,
    updated_at: column.text,
  },
  { indexes: { branch: ['branch_id'] } },
);

// Written locally as 'pending' commands (the only rows uploaded); the server version
// with result applied/rejected comes back through the device_commands stream.
const command_log = new Table({
  tenant_id: column.text,
  branch_id: column.text,
  device_id: column.text,
  device_seq: column.integer,
  type: column.text,
  payload: column.text,
  result: column.text,
  reject_code: column.text,
  client_ts: column.text,
  server_ts: column.text,
});

// Tenant-wide directory, used to size the local DB (S6).
const vehicle = new Table(
  {
    tenant_id: column.text,
    plate: column.text,
    vehicle_type: column.text,
    make: column.text,
    model: column.text,
    year: column.integer,
    last_km: column.integer,
  },
  { indexes: { plate: ['plate'] } },
);

export const AppSchema = new Schema({ service_order, command_log, vehicle });
