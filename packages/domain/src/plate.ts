// Plates are stored uppercase without spaces or dashes (RN-005).
export function normalizePlate(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '');
}

export function isValidPlate(normalized: string): boolean {
  return /^[A-Z0-9]{5,8}$/.test(normalized);
}

/** Public tracking and TV mode hide part of the plate (RN-018). */
export function maskPlate(normalized: string): string {
  if (normalized.length <= 3) return '***';
  return `${normalized.slice(0, 2)}${'*'.repeat(normalized.length - 3)}${normalized.slice(-1)}`;
}

export const VEHICLE_TYPES = ['car', 'suv', 'pickup', 'moto'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];
