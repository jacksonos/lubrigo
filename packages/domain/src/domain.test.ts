import { describe, expect, it } from 'vitest';
import {
  canGrant,
  canTransition,
  isValidRuc,
  isValidDni,
  maskPlate,
  normalizePlate,
  splitIgv,
  toCents,
  totals,
  fromCents,
  lineTotal,
  etaMinutes,
  isDelayed,
} from './index.ts';

describe('money (RN-002, RN-003)', () => {
  it('splits IGV from an inclusive price', () => {
    expect(splitIgv(11800)).toEqual({ base: 10000, igv: 1800 });
    expect(splitIgv(5000)).toEqual({ base: 4237, igv: 763 });
  });
  it('rounds half-up and handles fractional quantities', () => {
    expect(toCents('1.005')).toBe(101);
    expect(lineTotal(2550, 1.5)).toBe(3825);
    expect(fromCents(-1234)).toBe('-12.34');
  });
  it('computes totals with discounts', () => {
    const t = totals(
      [
        { unitPrice: 5000, qty: 1 },
        { unitPrice: 1500, qty: 2, discount: 500 },
      ],
      1000,
    );
    expect(t).toMatchObject({ gross: 8000, discount: 1500, total: 6500 });
    expect(t.base + t.igv).toBe(6500);
  });
});

describe('documents (RN-008)', () => {
  it('validates DNI and RUC', () => {
    expect(isValidDni('12345678')).toBe(true);
    expect(isValidDni('1234567')).toBe(false);
    expect(isValidRuc('20100070970')).toBe(true);
    expect(isValidRuc('20100070971')).toBe(false);
    expect(isValidRuc('30100070970')).toBe(false);
  });
});

describe('plates (RN-005, RN-018)', () => {
  it('normalizes and masks', () => {
    expect(normalizePlate(' abc-123 ')).toBe('ABC123');
    expect(maskPlate('ABC123')).toBe('AB***3');
  });
});

describe('order state machine (RN-011)', () => {
  it('allows only defined transitions', () => {
    expect(canTransition('queued', 'in_progress')).toBe(true);
    expect(canTransition('quality_check', 'in_progress')).toBe(true);
    expect(canTransition('queued', 'delivered')).toBe(false);
    expect(canTransition('delivered', 'cancelled')).toBe(false);
  });
  it('computes ETA and delay (supuesto OQ-015)', () => {
    expect(etaMinutes(90, 2, 30)).toBe(75);
    const since = new Date('2026-01-01T10:00:00Z');
    expect(
      isDelayed({ status: 'queued', statusSince: since, standardMinutes: 0 }, new Date('2026-01-01T10:31:00Z')),
    ).toBe(true);
    expect(
      isDelayed({ status: 'in_progress', statusSince: since, standardMinutes: 30 }, new Date('2026-01-01T10:40:00Z')),
    ).toBe(false);
  });
});

describe('roles (RN-040)', () => {
  it('prevents privilege escalation', () => {
    expect(canGrant('OWN', 'MGR')).toBe(true);
    expect(canGrant('MGR', 'MGR')).toBe(false);
    expect(canGrant('MGR', 'OPR')).toBe(true);
    expect(canGrant('CSH', 'OPR')).toBe(false);
  });
});
