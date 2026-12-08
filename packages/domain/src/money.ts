// Money in integer cents (PEN). Prices include IGV (RN-003); rounding is half-up (RN-002).
export const IGV_RATE = 0.18;

export type Cents = number;

export function toCents(soles: number | string): Cents {
  const n = typeof soles === 'string' ? Number(soles) : soles;
  if (!Number.isFinite(n)) throw new Error(`invalid amount: ${soles}`);
  return roundHalfUp(n * 100);
}

export function fromCents(c: Cents): string {
  const sign = c < 0 ? '-' : '';
  const abs = Math.abs(c);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function formatPEN(c: Cents): string {
  return `S/ ${fromCents(c)}`;
}

export function roundHalfUp(x: number): number {
  // Guard against binary noise such as 1.005 * 100 = 100.49999.
  return Math.sign(x) * Math.round(Math.abs(x) + 1e-9);
}

/** Line amount for a unit price (cents) and a possibly fractional quantity (e.g. 1.5 L). */
export function lineTotal(unitPrice: Cents, qty: number): Cents {
  return roundHalfUp(unitPrice * qty);
}

/** Splits an IGV-inclusive total into taxable base and IGV. */
export function splitIgv(total: Cents, rate = IGV_RATE): { base: Cents; igv: Cents } {
  const base = roundHalfUp(total / (1 + rate));
  return { base, igv: total - base };
}

export type PricedLine = { unitPrice: Cents; qty: number; discount?: Cents };

export function totals(lines: readonly PricedLine[], globalDiscount: Cents = 0, rate = IGV_RATE) {
  const gross = lines.reduce((s, l) => s + lineTotal(l.unitPrice, l.qty), 0);
  const lineDiscounts = lines.reduce((s, l) => s + (l.discount ?? 0), 0);
  const discount = lineDiscounts + globalDiscount;
  const total = Math.max(0, gross - discount);
  const { base, igv } = splitIgv(total, rate);
  return { gross, discount, total, base, igv };
}

/** Discount as a fraction of the gross amount (0..1). */
export function discountRatio(gross: Cents, discount: Cents): number {
  return gross <= 0 ? 0 : discount / gross;
}
