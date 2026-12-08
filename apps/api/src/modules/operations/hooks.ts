// Extension points so later phases plug into the order lifecycle without editing F1 code.
import type { Tx } from '@lubriflow/db';
import type { CommandCtx } from '../../sync/registry.ts';

export type OrderRow = {
  id: string;
  branchId: string;
  vehicleId: string;
  customerId: string | null;
  km: number | null;
  status: string;
};

/** Must pass before an order becomes delivered (F2 registers "paid or credit", RN-015). */
export const deliveryGuards: ((tx: Tx, ctx: CommandCtx, order: OrderRow) => Promise<void>)[] = [];
/** Effects when an order is delivered (F3 stock, F4 commissions). */
export const onDelivered: ((tx: Tx, ctx: CommandCtx, order: OrderRow) => Promise<void>)[] = [];
/** Effects when an order is cancelled (F3 consumption as waste, supuesto OQ-009). */
export const onCancelled: ((tx: Tx, ctx: CommandCtx, order: OrderRow) => Promise<void>)[] = [];
