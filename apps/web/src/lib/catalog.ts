// Catalog lookups against the local DB (works offline). Reactive: updates when sync brings data.
import { useQuery } from '@powersync/react';
import { db } from './db.ts';

export type Sellable = {
  kind: 'service' | 'product' | 'combo';
  refId: string;
  name: string;
  priceCents: number | null;
  standardMinutes: number;
  line?: string;
  baseUnit?: string;
  fractionable?: number;
};

const SERVICES_SQL = `SELECT 'service' AS kind, s.id AS refId, s.name, p.price_cents AS priceCents, s.standard_minutes AS standardMinutes, s.line
  FROM service s LEFT JOIN service_price p ON p.service_id = s.id AND p.branch_id = ? AND p.vehicle_type = ?
  WHERE s.active = 1 ORDER BY s.line, s.name`;
const COMBOS_SQL = `SELECT 'combo' AS kind, c.id AS refId, c.name, p.price_cents AS priceCents, 0 AS standardMinutes
  FROM combo c LEFT JOIN combo_price p ON p.combo_id = c.id AND p.branch_id = ? AND p.vehicle_type = ?
  WHERE c.active = 1 ORDER BY c.name`;
const PRODUCTS_SQL = `SELECT 'product' AS kind, pr.id AS refId, pr.name, p.price_cents AS priceCents, 0 AS standardMinutes, pr.base_unit AS baseUnit, pr.fractionable
  FROM product pr LEFT JOIN product_price p ON p.product_id = pr.id AND p.branch_id = ?
  WHERE pr.active = 1 AND pr.sellable = 1 ORDER BY pr.name`;

export function useSellables(branchId: string, vehicleType: string): Sellable[] {
  const { data: combos } = useQuery<Sellable>(COMBOS_SQL, [branchId, vehicleType]);
  const { data: services } = useQuery<Sellable>(SERVICES_SQL, [branchId, vehicleType]);
  const { data: products } = useQuery<Sellable>(PRODUCTS_SQL, [branchId]);
  return [...combos, ...services, ...products];
}

export async function recipeFor(serviceId: string) {
  return db.getAll<{ product_id: string; qty_base: number; name: string; base_unit: string }>(
    `SELECT r.product_id, r.qty_base, p.name, p.base_unit FROM service_recipe r JOIN product p ON p.id = r.product_id WHERE r.service_id = ?`,
    [serviceId],
  );
}
