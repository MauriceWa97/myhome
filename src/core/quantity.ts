/**
 * Mengen (Vorräte, Rezepte, Einkauf) als Dezimaltext mit höchstens drei Nachkommastellen.
 * Rechnen nur ganzzahlig in Tausendsteln (BigInt), nie mit Gleitkommazahlen.
 */
export class QuantityError extends Error {}

const SCALE = 1000n;

/** „1,5“, „1.5“, „250“ → '1.5' / '250'. Leer → null. */
export function parseQty(input: string | null | undefined): string | null {
  const s = (input ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!s) return null;
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(s)) throw new QuantityError('Menge bitte als Zahl mit höchstens drei Nachkommastellen, z. B. 1,5');
  return toText(toMilli(s));
}
export function toMilli(q: string): bigint {
  const neg = q.startsWith('-');
  const [i, f = ''] = (neg ? q.slice(1) : q).split('.');
  const v = BigInt(i || '0') * SCALE + BigInt((f + '000').slice(0, 3));
  return neg ? -v : v;
}
export function toText(m: bigint): string {
  const neg = m < 0n, a = neg ? -m : m;
  const frac = String(a % SCALE).padStart(3, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${a / SCALE}${frac ? `.${frac}` : ''}`;
}
export const addQty = (a: string, b: string) => toText(toMilli(a) + toMilli(b));
export const subQty = (a: string, b: string) => toText(toMilli(a) - toMilli(b));
export const cmpQty = (a: string, b: string) => { const d = toMilli(a) - toMilli(b); return d < 0n ? -1 : d > 0n ? 1 : 0; };
export const sumQty = (xs: string[]) => toText(xs.reduce((s, x) => s + toMilli(x), 0n));
/** Deutsche Anzeige: '1.5' → '1,5'. */
export const fmtQty = (q: string) => q.replace('.', ',');
/** Skaliert eine Menge mit num/den (z. B. Portionen 4 → 6), kaufmännisch auf Tausendstel gerundet. */
export function scaleQty(q: string, num: bigint, den: bigint): string {
  if (den <= 0n) throw new QuantityError('Teiler ungültig');
  const v = toMilli(q) * num;
  return toText((v * 2n + den) / (2n * den));
}
