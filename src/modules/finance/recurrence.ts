/**
 * Wiederkehrende Buchungen (Modul 02, ANFORDERUNGEN F-04). Reine Datumslogik.
 * Monatsende-Regel: Ein Termin am 31. fällt in kürzeren Monaten auf den letzten Tag
 * des Monats; der ursprüngliche Tag bleibt für die Folgemonate erhalten (31.01. → 28.02. → 31.03.).
 */

export type Interval = 'woechentlich' | 'monatlich' | 'quartalsweise' | 'halbjaehrlich' | 'jaehrlich';

export const INTERVAL_LABEL: Record<Interval, string> = {
  woechentlich: 'wöchentlich',
  monatlich: 'monatlich',
  quartalsweise: 'vierteljährlich',
  halbjaehrlich: 'halbjährlich',
  jaehrlich: 'jährlich',
};

const MONTHS: Record<Exclude<Interval, 'woechentlich'>, number> = { monatlich: 1, quartalsweise: 3, halbjaehrlich: 6, jaehrlich: 12 };

export interface Schedule {
  interval: Interval;
  /** Startdatum (erster Termin), YYYY-MM-DD. */
  start: string;
  /** Letzter möglicher Termin (einschließlich), optional. */
  end?: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function parts(s: string): [number, number, number] {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return [y, m, d];
}

export function addDays(s: string, n: number): string {
  const [y, m, d] = parts(s);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** n-ter Termin (0 = Start). */
export function nthOccurrence(s: Schedule, n: number): string {
  const [y, m, d] = parts(s.start);
  if (s.interval === 'woechentlich') return addDays(s.start, 7 * n);
  const total = (m - 1) + MONTHS[s.interval] * n;
  const yy = y + Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return iso(yy, mm, Math.min(d, daysInMonth(yy, mm)));
}

/** Alle Termine im Bereich [from, to] (einschließlich), höchstens `limit`. */
export function occurrences(s: Schedule, from: string, to: string, limit = 500): string[] {
  const out: string[] = [];
  // Startindex grob schätzen, um lange Vergangenheit nicht durchzulaufen
  let n = 0;
  if (from > s.start) {
    const [fy, fm] = parts(from);
    const [sy, sm] = parts(s.start);
    if (s.interval === 'woechentlich') n = Math.max(0, Math.floor((Date.parse(from) - Date.parse(s.start)) / (7 * 86_400_000)) - 1);
    else n = Math.max(0, Math.floor(((fy - sy) * 12 + (fm - sm)) / MONTHS[s.interval]) - 1);
  }
  for (; out.length < limit; n++) {
    const d = nthOccurrence(s, n);
    if (d > to || (s.end && d > s.end)) break;
    if (d >= from) out.push(d);
  }
  return out;
}

/** Erster Termin am oder nach `date`, oder null, wenn die Serie vorher endet. */
export function nextOnOrAfter(s: Schedule, date: string): string | null {
  return occurrences(s, date, '9999-12-31', 1)[0] ?? null;
}

/**
 * Monatlicher Gegenwert in Cent (für Fixkosten-Übersicht), kaufmännisch gerundet.
 * wöchentlich: × 52 / 12; vierteljährlich: / 3; halbjährlich: / 6; jährlich: / 12.
 */
export function monthlyEquivalent(amountMinor: bigint, interval: Interval): bigint {
  const [num, den] = interval === 'woechentlich' ? [52n, 12n] : [1n, BigInt(MONTHS[interval])];
  const x = amountMinor * num;
  const neg = x < 0n;
  const a = neg ? -x : x;
  const q = (a * 2n + den) / (2n * den);
  return neg ? -q : q;
}
