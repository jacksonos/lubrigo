// Device identity comes from the URL so several "tablets" can run side by side:
//   ?tenant=a&branches=a1&device=tabA
const TENANTS: Record<string, string> = {
  a: '0193a000-0000-7000-8000-00000000000a',
  b: '0193a000-0000-7000-8000-00000000000b',
};
const BRANCHES: Record<string, string> = {
  a1: '0193a000-0000-7000-8000-0000000000a1',
  a2: '0193a000-0000-7000-8000-0000000000a2',
  b1: '0193a000-0000-7000-8000-0000000000b1',
};

const params = new URLSearchParams(location.search);
const branchCodes = (params.get('branches') ?? 'a1').split(',');

export const device = {
  tenantId: TENANTS[params.get('tenant') ?? 'a'],
  branchIds: branchCodes.map((b) => BRANCHES[b]),
  branchId: BRANCHES[branchCodes[0]], // working branch for new commands
  branchLabel: branchCodes[0].toUpperCase(),
  deviceId: params.get('device') ?? 'tabA',
};

export const API_URL = 'http://localhost:18787';
export const POWERSYNC_URL = 'http://localhost:18080';

// Monotonic per-device sequence (ADR-002 deviceSeq).
export function nextDeviceSeq(): number {
  const key = `deviceSeq:${device.deviceId}`;
  const n = Number(localStorage.getItem(key) ?? '0') + 1;
  localStorage.setItem(key, String(n));
  return n;
}
