import { formatPEN } from '@lubriflow/domain';

export const money = (cents: number | null | undefined) => formatPEN(Math.round(cents ?? 0));

export function minutesSince(iso: string | null | undefined, now = Date.now()): number {
  return iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000)) : 0;
}

export function duration(min: number): string {
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' }) : '—';
export const date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('es-PE') : '—');

export const VEHICLE_TYPE_LABEL: Record<string, string> = {
  car: 'Auto',
  suv: 'SUV',
  pickup: 'Camioneta',
  moto: 'Moto',
};

/** Peruvian mobile numbers to the wa.me format. */
export function whatsappLink(phone: string | null | undefined, text: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  const intl = digits.length === 9 ? `51${digits}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}
