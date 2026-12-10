// Command handler registry (ADR-002). Modules register handlers with defineCommand().
import type { z } from 'zod';
import type { Tx } from '@lubriflow/db';
import type { Capability, Role } from '@lubriflow/domain';
import type { Deps } from '../http/context.ts';

export type CommandCtx = {
  commandId: string;
  tenantId: string;
  branchId: string;
  deviceId: string;
  actorId: string;
  actorKind: 'user' | 'collaborator';
  role: Role;
  /** The authenticated user behind the device session (differs from actor in shared mode). */
  userId: string;
  clientTs: Date;
  deps: Deps;
  /** Queue an external effect through the outbox, in the same transaction. */
  emit(topic: string, jobId: string, payload: Record<string, unknown>): Promise<void>;
  /** Run after commit (cache invalidation, pub/sub). Errors are swallowed. */
  afterCommit(fn: () => Promise<void> | void): void;
};

export type CommandDef<P> = {
  type: string;
  version: number;
  schema: z.ZodType<P>;
  cap: Capability;
  handle(tx: Tx, ctx: CommandCtx, payload: P): Promise<void>;
  /**
   * Runs in the outer transaction after `handle` was rolled back with a business rejection
   * (not for scope/role/validation rejections). Use it for effects that must survive the
   * rejection, e.g. consuming a SUNAT correlativo (ADR-003). Its failures never become 5xx.
   */
  onRejected?(tx: Tx, ctx: CommandCtx, payload: P, rejection: { code: string; detail: string }): Promise<void>;
};

const registry = new Map<string, CommandDef<unknown>>();

export function defineCommand<P>(def: CommandDef<P>): CommandDef<P> {
  if (registry.has(def.type)) throw new Error(`duplicate command ${def.type}`);
  registry.set(def.type, def as CommandDef<unknown>);
  return def;
}

export function getCommand(type: string): CommandDef<unknown> | undefined {
  return registry.get(type);
}

export function registeredCommands(): string[] {
  return [...registry.keys()].sort();
}
