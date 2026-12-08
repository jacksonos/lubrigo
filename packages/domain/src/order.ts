// Service order state machine (docs/architecture/diagrams/state-service-order.mmd).
export const ORDER_STATUSES = [
  'received',
  'queued',
  'in_progress',
  'quality_check',
  'ready',
  'delivered',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const OPEN_STATUSES: readonly OrderStatus[] = ['received', 'queued', 'in_progress', 'quality_check', 'ready'];

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  received: ['queued', 'cancelled'],
  queued: ['in_progress', 'cancelled'],
  in_progress: ['quality_check', 'cancelled'],
  quality_check: ['in_progress', 'ready', 'cancelled'],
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

export function isOpen(s: OrderStatus): boolean {
  return OPEN_STATUSES.includes(s);
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  received: 'Recibido',
  queued: 'En cola',
  in_progress: 'En proceso',
  quality_check: 'Control de calidad',
  ready: 'Listo',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

/** Supuesto OQ-015: queue wait over 30 min, or work over 1.5x standard minutes, is delayed. */
export const QUEUE_DELAY_MINUTES = 30;
export const WORK_DELAY_FACTOR = 1.5;

export function isDelayed(o: { status: OrderStatus; statusSince: Date; standardMinutes: number }, now: Date): boolean {
  const minutes = (now.getTime() - o.statusSince.getTime()) / 60000;
  if (o.status === 'queued') return minutes > QUEUE_DELAY_MINUTES;
  if (o.status === 'in_progress') return o.standardMinutes > 0 && minutes > o.standardMinutes * WORK_DELAY_FACTOR;
  return false;
}

/** Supuesto OQ-015: ETA = queued work ahead / active bays + own standard minutes. */
export function etaMinutes(aheadStandardMinutes: number, activeBays: number, ownStandardMinutes: number): number {
  return Math.ceil(aheadStandardMinutes / Math.max(1, activeBays) + ownStandardMinutes);
}
