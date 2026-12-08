// Other phases add buttons to the order header (F2: "Cobrar").
import type { ComponentType } from 'react';
import type { OrderStatus } from '@lubriflow/domain';

export type OrderSummary = { id: string; status: OrderStatus; total: number };
export const ORDER_EXTRA_ACTIONS: ComponentType<{ order: OrderSummary }>[] = [];
