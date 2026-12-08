// F1 helpers shared by the PWA and the API.

/** Short human code for an order, derived from its UUIDv7 (offline-safe, no counter). */
export function orderCode(id: string): string {
  return `OS-${id.replace(/-/g, '').slice(-6).toUpperCase()}`;
}

export const FUEL_LEVELS = ['E', '1/4', '1/2', '3/4', 'F'] as const;

export const DEFAULT_CHECKLIST = [
  { key: 'oil_level', label: 'Nivel de aceite' },
  { key: 'coolant', label: 'Refrigerante' },
  { key: 'brake_fluid', label: 'Líquido de frenos' },
  { key: 'lights', label: 'Luces' },
  { key: 'tires', label: 'Presión de llantas' },
  { key: 'wipers', label: 'Plumillas' },
  { key: 'battery', label: 'Batería' },
  { key: 'air_filter', label: 'Filtro de aire' },
] as const;

export type ChecklistValue = 'ok' | 'warn' | 'bad' | 'na';

/** 128-bit random token for the public tracking link (RN-018). */
export function newTrackingToken(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** SHA-256 hex of the token; only the hash leaves the device. */
export async function trackingHash(token: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const ITEM_KINDS = ['service', 'product', 'combo'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Next maintenance from the services delivered (km and/or date). */
export function nextMaintenance(
  km: number | null,
  deliveredAt: Date,
  services: { intervalKm: number | null; intervalDays: number | null }[],
): { km: number | null; date: Date | null } {
  const kms = services.map((s) => s.intervalKm).filter((v): v is number => !!v);
  const days = services.map((s) => s.intervalDays).filter((v): v is number => !!v);
  return {
    km: km !== null && kms.length ? km + Math.min(...kms) : null,
    date: days.length ? new Date(deliveredAt.getTime() + Math.min(...days) * 86400_000) : null,
  };
}
