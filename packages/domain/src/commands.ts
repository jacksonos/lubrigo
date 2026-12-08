// Command envelope (ADR-002). Payload schemas are registered per type by each module.
import { z } from 'zod';

export const REJECT_CODES = [
  'INVALID_COMMAND',
  'UNKNOWN_COMMAND',
  'UNSUPPORTED_VERSION',
  'FORBIDDEN',
  'FORBIDDEN_SCOPE',
  'NOT_FOUND',
  'ALREADY_EXISTS',
  'CONFLICT',
  'STALE_STATE',
  'INVALID_TRANSITION',
  'VALIDATION_FAILED',
  'DUPLICATE_OPEN_ORDER',
  'NO_PRICE',
  'MISSING_ASSIGNMENT',
  'NOT_PAID',
  'CASH_SESSION_REQUIRED',
  'CASH_SESSION_OPEN',
  'PAYMENT_MISMATCH',
  'DISCOUNT_NEEDS_APPROVAL',
  'CREDIT_LIMIT',
  'SERIES_GAP',
  'DOC_REQUIRED',
  'REQUIRES_ONLINE',
  'DEVICE_REVOKED',
  'INTERNAL_ERROR',
] as const;
export type RejectCode = (typeof REJECT_CODES)[number];

export const CommandEnvelope = z.object({
  id: z.uuid(),
  type: z.string().min(1),
  version: z.number().int().positive(),
  payload: z.unknown(),
  tenantId: z.uuid(),
  branchId: z.uuid(),
  deviceId: z.uuid(),
  actorId: z.uuid(),
  actorKind: z.enum(['user', 'collaborator']),
  deviceSeq: z.number().int().nonnegative(),
  clientTs: z.iso.datetime({ offset: true }),
});
export type CommandEnvelope = z.infer<typeof CommandEnvelope>;

export type CommandResult =
  | { id: string; result: 'applied'; duplicate: boolean }
  | { id: string; result: 'rejected'; rejectCode: RejectCode; detail?: string; duplicate: boolean };

/** Thrown by command handlers to reject a command with a business code (never a 5xx). */
export class CommandRejection extends Error {
  readonly code: RejectCode;
  readonly detail?: string;
  constructor(code: RejectCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.detail = detail;
  }
}

export function reject(code: RejectCode, detail?: string): never {
  throw new CommandRejection(code, detail);
}
