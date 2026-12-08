import { uuidv7 } from '@lubriflow/domain';

const KEY = 'lf.deviceId';

/** Stable id of this browser install; registered on first login (offline-sync-design). */
export function deviceId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = uuidv7();
    localStorage.setItem(KEY, id);
  }
  return id;
}

export function defaultDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Celular Android' : 'Tablet Android';
  if (/iPhone/.test(ua)) return 'iPhone';
  return 'Computadora';
}

/** Monotonic per-device sequence (ADR-002 deviceSeq). */
export function nextDeviceSeq(): number {
  const key = `lf.deviceSeq.${deviceId()}`;
  const n = Number(localStorage.getItem(key) ?? '0') + 1;
  localStorage.setItem(key, String(n));
  return n;
}
