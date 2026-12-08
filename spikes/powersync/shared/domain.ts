// Pure domain logic shared by the PWA (optimistic projection) and the API
// (authoritative validation). Spike stand-in for packages/domain.
import { z } from 'zod';

export const ORDER_STATUSES = ['queued', 'in_progress', 'ready', 'delivered', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  queued: ['in_progress', 'cancelled'],
  in_progress: ['ready', 'cancelled'],
  ready: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: OrderStatus): readonly OrderStatus[] {
  return TRANSITIONS[from];
}

export function normalizePlate(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '');
}

const status = z.enum(ORDER_STATUSES);

export const CreateOrderPayload = z.object({
  orderId: z.uuid(),
  plate: z.string().min(5).max(8),
});

export const ChangeOrderStatusPayload = z.object({
  orderId: z.uuid(),
  from: status,
  to: status,
});

export const CommandEnvelope = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CreateOrder'), payload: CreateOrderPayload }),
  z.object({ type: z.literal('ChangeOrderStatus'), payload: ChangeOrderStatusPayload }),
]).and(
  z.object({
    id: z.uuid(),
    tenantId: z.uuid(),
    branchId: z.uuid(),
    deviceId: z.string().min(1),
    deviceSeq: z.number().int().nonnegative(),
    clientTs: z.iso.datetime({ offset: true }),
  }),
);
export type Command = z.infer<typeof CommandEnvelope>;

export const REJECT_CODES = [
  'INVALID_COMMAND',
  'FORBIDDEN_SCOPE',
  'ORDER_EXISTS',
  'DUPLICATE_OPEN_ORDER',
  'ORDER_NOT_FOUND',
  'STALE_STATE',
  'INVALID_TRANSITION',
] as const;
export type RejectCode = (typeof REJECT_CODES)[number];

export type CommandResult =
  | { id: string; result: 'applied'; duplicate: boolean }
  | { id: string; result: 'rejected'; rejectCode: RejectCode; duplicate: boolean };
