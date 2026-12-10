// Applies uploaded commands one by one: idempotent, validated, logged (ADR-002 and
// offline-sync-design "Reglas del conector"). Business failures are results, never 5xx.
import { and, eq } from 'drizzle-orm';
import { schema, withTenant } from '@lubriflow/db';
import {
  can,
  CommandEnvelope,
  CommandRejection,
  uuidv7,
  type CommandResult,
  type RejectCode,
  type Role,
} from '@lubriflow/domain';
import type { AccessClaims } from '../auth/tokens.ts';
import type { Deps } from '../http/context.ts';
import { getCommand, type CommandCtx } from './registry.ts';

const { commandLog, collaborator, device, outbox, alert } = schema;
const CLOCK_SKEW_MS = 10 * 60_000;

export class TransientDbError extends Error {}

function isTransient(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  return (
    code.startsWith('08') ||
    code.startsWith('57P') ||
    code.startsWith('53') ||
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === '40001' ||
    code === '40P01'
  );
}

function classify(err: unknown): { code: RejectCode; detail: string } | null {
  if (err instanceof CommandRejection) return { code: err.code, detail: err.detail ?? '' };
  if (isTransient(err)) return null;
  const pg = (err as { code?: string; detail?: string; message?: string }) ?? {};
  if (pg.code?.startsWith('23')) return { code: 'CONFLICT', detail: pg.detail ?? pg.message ?? '' };
  if (pg.code?.startsWith('22')) return { code: 'VALIDATION_FAILED', detail: pg.message ?? '' };
  console.error('command handler failed', err);
  return { code: 'INTERNAL_ERROR', detail: (err as Error)?.message ?? 'unknown' };
}

export async function processCommand(deps: Deps, claims: AccessClaims, raw: unknown): Promise<CommandResult> {
  const env = CommandEnvelope.safeParse(raw);
  const rawId = typeof (raw as { id?: unknown })?.id === 'string' ? (raw as { id: string }).id : 'unknown';
  if (!env.success)
    return {
      id: rawId,
      result: 'rejected',
      rejectCode: 'INVALID_COMMAND',
      detail: env.error.message,
      duplicate: false,
    };
  const cmd = env.data;
  if (cmd.tenantId !== claims.tid || cmd.deviceId !== claims.did) {
    return { id: cmd.id, result: 'rejected', rejectCode: 'FORBIDDEN_SCOPE', duplicate: false };
  }

  const after: (() => Promise<void> | void)[] = [];
  let result: CommandResult;
  try {
    result = await withTenant(deps.db, cmd.tenantId, async (tx) => {
      const [prev] = await tx.select().from(commandLog).where(eq(commandLog.id, cmd.id));
      if (prev) {
        return prev.result === 'applied'
          ? { id: cmd.id, result: 'applied', duplicate: true }
          : {
              id: cmd.id,
              result: 'rejected',
              rejectCode: prev.rejectCode as RejectCode,
              detail: prev.rejectDetail ?? undefined,
              duplicate: true,
            };
      }

      let rejection: { code: RejectCode; detail: string } | null = null;
      let role: Role | null = null;
      const [dev] = await tx.select().from(device).where(eq(device.id, cmd.deviceId));
      if (!dev || dev.revokedAt) rejection = { code: 'DEVICE_REVOKED', detail: '' };
      else if (cmd.actorKind === 'user') {
        role = cmd.actorId === claims.sub ? (claims.roles[cmd.branchId] ?? null) : null;
      } else {
        const [col] = await tx
          .select()
          .from(collaborator)
          .where(
            and(
              eq(collaborator.id, cmd.actorId),
              eq(collaborator.branchId, cmd.branchId),
              eq(collaborator.active, true),
            ),
          );
        role = dev.kind === 'shared' && col ? (col.role as Role) : null;
      }
      if (!rejection && !role) rejection = { code: 'FORBIDDEN_SCOPE', detail: 'actor not allowed in branch' };

      const def = getCommand(cmd.type);
      if (!rejection && !def) rejection = { code: 'UNKNOWN_COMMAND', detail: cmd.type };
      if (!rejection && def && cmd.version !== def.version)
        rejection = { code: 'UNSUPPORTED_VERSION', detail: `expected v${def.version}` };
      let payload: unknown;
      if (!rejection && def) {
        const p = def.schema.safeParse(cmd.payload);
        if (!p.success)
          rejection = {
            code: 'INVALID_COMMAND',
            detail: p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
          };
        else payload = p.data;
      }
      if (!rejection && def && role && !can(role, def.cap))
        rejection = { code: 'FORBIDDEN', detail: `role ${role} lacks ${def.cap}` };

      if (!rejection && def && role) {
        const ctx: CommandCtx = {
          commandId: cmd.id,
          tenantId: cmd.tenantId,
          branchId: cmd.branchId,
          deviceId: cmd.deviceId,
          actorId: cmd.actorId,
          actorKind: cmd.actorKind,
          role,
          userId: claims.sub,
          clientTs: new Date(cmd.clientTs),
          deps,
          emit: async (topic, jobId, data) => {
            await tx
              .insert(outbox)
              .values({ id: uuidv7(), tenantId: cmd.tenantId, topic, jobId, payload: data, commandId: cmd.id });
          },
          afterCommit: (fn) => after.push(fn),
        };
        try {
          await tx.transaction((sp) => def.handle(sp, ctx, payload));
        } catch (err) {
          const c = classify(err);
          if (!c) throw new TransientDbError((err as Error).message);
          rejection = c;
          after.length = 0;
          if (c.code === 'INTERNAL_ERROR') {
            await tx.insert(alert).values({
              id: uuidv7(),
              tenantId: cmd.tenantId,
              branchId: cmd.branchId,
              kind: 'command_internal_error',
              severity: 'critical',
              message: `Error interno al aplicar ${cmd.type}`,
              data: { commandId: cmd.id, detail: c.detail },
            });
          }
          if (def.onRejected) {
            try {
              await tx.transaction((sp) => def.onRejected!(sp, ctx, payload, c));
            } catch (hookErr) {
              console.error('onRejected failed', cmd.type, hookErr);
              if (isTransient(hookErr)) throw new TransientDbError((hookErr as Error).message);
              await tx.insert(alert).values({
                id: uuidv7(),
                tenantId: cmd.tenantId,
                branchId: cmd.branchId,
                kind: 'command_internal_error',
                severity: 'critical',
                message: `Error al registrar el rechazo de ${cmd.type}`,
                data: { commandId: cmd.id, detail: (hookErr as Error)?.message ?? 'unknown' },
              });
            }
          }
        }
      }

      const skew = Math.abs(Date.now() - new Date(cmd.clientTs).getTime());
      if (skew > CLOCK_SKEW_MS) {
        const dedupeKey = `clock_skew:${cmd.deviceId}:${new Date().toISOString().slice(0, 10)}`;
        const [open] = await tx.select({ id: alert.id }).from(alert).where(eq(alert.dedupeKey, dedupeKey));
        if (!open) {
          await tx.insert(alert).values({
            id: uuidv7(),
            tenantId: cmd.tenantId,
            branchId: cmd.branchId,
            kind: 'clock_skew',
            severity: 'warning',
            message: 'La hora del dispositivo difiere de la del servidor',
            data: { deviceId: cmd.deviceId, skewMs: skew },
            dedupeKey,
          });
        }
      }

      await tx.insert(commandLog).values({
        id: cmd.id,
        tenantId: cmd.tenantId,
        branchId: cmd.branchId,
        deviceId: cmd.deviceId,
        actorId: cmd.actorId,
        actorKind: cmd.actorKind,
        deviceSeq: cmd.deviceSeq,
        type: cmd.type,
        version: cmd.version,
        payload: cmd.payload ?? {},
        result: rejection ? 'rejected' : 'applied',
        rejectCode: rejection?.code ?? null,
        rejectDetail: rejection?.detail || null,
        clientTs: new Date(cmd.clientTs),
      });
      return rejection
        ? {
            id: cmd.id,
            result: 'rejected',
            rejectCode: rejection.code,
            detail: rejection.detail || undefined,
            duplicate: false,
          }
        : { id: cmd.id, result: 'applied', duplicate: false };
    });
  } catch (err) {
    if (err instanceof TransientDbError || isTransient(err)) throw new TransientDbError((err as Error).message);
    // Duplicate concurrent upload of the same command id: the other request won.
    if ((err as { code?: string }).code === '23505') return processCommand(deps, claims, raw);
    throw err;
  }
  for (const fn of after) {
    try {
      await fn();
    } catch {
      /* best effort */
    }
  }
  return result;
}
