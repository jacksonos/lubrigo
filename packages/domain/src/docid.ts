// Peruvian identity documents (RN-008).
export type DocType = 'DNI' | 'RUC' | 'NONE';

export function isValidDni(v: string): boolean {
  return /^\d{8}$/.test(v);
}

const RUC_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

export function isValidRuc(v: string): boolean {
  if (!/^(10|15|17|20)\d{9}$/.test(v)) return false;
  const sum = RUC_WEIGHTS.reduce((s, w, i) => s + w * Number(v[i]), 0);
  const r = 11 - (sum % 11);
  const check = r === 10 ? 0 : r === 11 ? 1 : r;
  return check === Number(v[10]);
}

export function isValidDoc(type: DocType, number: string | null | undefined): boolean {
  if (type === 'NONE') return !number;
  if (!number) return false;
  return type === 'DNI' ? isValidDni(number) : isValidRuc(number);
}
