// Applies one command: idempotent by command id, validated against current state,
// logged in command_log in the same transaction (ADR-002).
import type postgres from 'postgres';
import {
  CommandEnvelope, canTransition, normalizePlate,
  type Command, type CommandResult, type RejectCode, type OrderStatus,
} from '../shared/domain.ts';

export type Auth = { tenantId: string; branchIds: string[]; deviceId: string };
type Tx = postgres.TransactionSql;

class Rejection extends Error {
  readonly code: RejectCode;
  constructor(code: RejectCode) { super(code); this.code = code; }
}

async function apply(tx: Tx, cmd: Command): Promise<void> {
  switch (cmd.type) {
    case 'CreateOrder': {
      const plate = normalizePlate(cmd.payload.plate);
      const [exists] = await tx`select 1 from service_order where id = ${cmd.payload.orderId}`;
      if (exists) throw new Rejection('ORDER_EXISTS');
      const [open] = await tx`
        select 1 from service_order
        where tenant_id = ${cmd.tenantId} and plate = ${plate}
          and status not in ('delivered', 'cancelled')`;
      if (open) throw new Rejection('DUPLICATE_OPEN_ORDER');
      await tx`
        insert into service_order (id, tenant_id, branch_id, plate, status, created_at)
        values (${cmd.payload.orderId}, ${cmd.tenantId}, ${cmd.branchId}, ${plate}, 'queued', ${cmd.clientTs})`;
      return;
    }
    case 'ChangeOrderStatus': {
      const { orderId, from, to } = cmd.payload;
      const [row] = await tx<{ status: OrderStatus; branch_id: string }[]>`
        select status, branch_id from service_order where id = ${orderId} for update`;
      if (!row || row.branch_id !== cmd.branchId) throw new Rejection('ORDER_NOT_FOUND');
      if (row.status !== from) throw new Rejection('STALE_STATE');
      if (!canTransition(from, to)) throw new Rejection('INVALID_TRANSITION');
      await tx`update service_order set status = ${to}, updated_at = now() where id = ${orderId}`;
      return;
    }
  }
}

export async function processCommand(sql: postgres.Sql, auth: Auth, raw: unknown): Promise<CommandResult> {
  const parsed = CommandEnvelope.safeParse(raw);
  const id = typeof (raw as { id?: unknown })?.id === 'string' ? (raw as { id: string }).id : 'unknown';
  if (!parsed.success) return { id, result: 'rejected', rejectCode: 'INVALID_COMMAND', duplicate: false };
  const cmd = parsed.data;

  return sql.begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${auth.tenantId}, true)`;

    // Idempotency: a command id is processed once; replays return the stored outcome.
    const [prev] = await tx<{ result: 'applied' | 'rejected'; reject_code: RejectCode | null }[]>`
      select result, reject_code from command_log where id = ${cmd.id}`;
    if (prev) {
      return prev.result === 'applied'
        ? { id: cmd.id, result: 'applied', duplicate: true }
        : { id: cmd.id, result: 'rejected', rejectCode: prev.reject_code!, duplicate: true };
    }

    let rejectCode: RejectCode | null = null;
    const scopeOk = cmd.tenantId === auth.tenantId && cmd.deviceId === auth.deviceId
      && auth.branchIds.includes(cmd.branchId);
    if (!scopeOk) {
      rejectCode = 'FORBIDDEN_SCOPE';
    } else {
      try {
        await tx.savepoint((sp) => apply(sp, cmd));
      } catch (err) {
        if (err instanceof Rejection) rejectCode = err.code;
        // Two devices racing past the pre-check hit the partial unique index.
        else if ((err as { code?: string }).code === '23505') rejectCode = 'DUPLICATE_OPEN_ORDER';
        else throw err;
      }
    }

    // A forbidden-scope command is logged under the caller's tenant, never the claimed one.
    await tx`
      insert into command_log
        (id, tenant_id, branch_id, device_id, device_seq, type, payload, result, reject_code, client_ts)
      values
        (${cmd.id}, ${auth.tenantId}, ${scopeOk ? cmd.branchId : auth.branchIds[0]}, ${auth.deviceId},
         ${cmd.deviceSeq}, ${cmd.type}, ${JSON.stringify(cmd.payload)}::jsonb,
         ${rejectCode ? 'rejected' : 'applied'}, ${rejectCode}, ${cmd.clientTs})`;

    return rejectCode
      ? { id: cmd.id, result: 'rejected', rejectCode, duplicate: false }
      : { id: cmd.id, result: 'applied', duplicate: false };
  });
}
