import type { Tone } from '../../ui/kit.tsx';

export const SUNAT_LABEL: Record<string, string> = {
  queued: 'Pendiente de envío',
  sending: 'Pendiente de envío',
  accepted: 'Aceptado',
  observed: 'Aceptado con observaciones',
  rejected: 'Rechazado',
  error: 'Reintentando',
  voided: 'Anulado',
};
export const SUNAT_TONE: Record<string, Tone> = {
  queued: 'amber',
  sending: 'amber',
  accepted: 'green',
  observed: 'blue',
  rejected: 'red',
  error: 'amber',
  voided: 'slate',
};
