import { formatMoney, money } from '../../core/money';
import type { Transaction } from './ledger';

/**
 * Auswertungen für den Assistenten (Phase 9.2). Reine Funktionen über Buchungen; Beträge bleiben ganzzahlige Cent
 * (bigint). Nur tatsächliche Ausgaben ohne Umbuchungen.
 */

const abs = (v: bigint) => (v < 0n ? -v : v);
/** Median ganzzahliger Cent-Beträge (bei gerader Anzahl abgerundeter Mittelwert der beiden mittleren). */
export function median(values: bigint[]): bigint {
  if (!values.length) return 0n;
  const s = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2n;
}
const isExpense = (t: Transaction) => t.status === 'tatsaechlich' && !t.transfer_group_id && t.amount.minor < 0n;

export interface Outlier { tx: Transaction; categoryName: string; medianMinor: bigint; factor: number; samples: number }
/**
 * Auffällige Einzelausgaben: Buchung im Zeitraum [since, today], mindestens minMinor und mindestens factor-mal so hoch
 * wie der Median derselben Kategorie in den Vergleichsbuchungen davor (mindestens 5 Stück).
 */
export function outliers(all: Transaction[], since: string, factor: number, minMinor: bigint): Outlier[] {
  const out: Outlier[] = [];
  const exp = all.filter(isExpense);
  for (const t of exp.filter((x) => x.booking_date >= since && x.category_id)) {
    const base = exp.filter((x) => x.category_id === t.category_id && x.booking_date < since).map((x) => abs(x.amount.minor));
    if (base.length < 5) continue;
    const med = median(base);
    const a = abs(t.amount.minor);
    if (a < minMinor || med <= 0n || a < med * BigInt(factor)) continue;
    out.push({ tx: t, categoryName: t.category_name ?? 'Kategorie', medianMinor: med, factor: Number((a * 10n) / med) / 10, samples: base.length });
  }
  return out.sort((x, y) => (abs(y.tx.amount.minor) > abs(x.tx.amount.minor) ? 1 : -1));
}

const monthOf = (d: string) => d.slice(0, 7);
export function prevMonth(m: string, n = 1): string {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mo - 1 - n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface CategoryRise { categoryId: string; name: string; month: string; totalMinor: bigint; avgMinor: bigint; percent: number }
/**
 * Kategorien, deren Ausgaben im Monat `month` um mindestens `percent` % und `minDiffMinor` über dem Durchschnitt der drei
 * Monate davor liegen (nur wenn in mindestens zwei der drei Monate Ausgaben gebucht sind).
 */
export function categoryRises(all: Transaction[], month: string, percent: number, minDiffMinor: bigint): CategoryRise[] {
  const exp = all.filter((t) => isExpense(t) && t.category_id);
  const before = [prevMonth(month, 1), prevMonth(month, 2), prevMonth(month, 3)];
  const sums = new Map<string, Map<string, bigint>>();
  const names = new Map<string, string>();
  for (const t of exp) {
    const m = monthOf(t.booking_date);
    if (m !== month && !before.includes(m)) continue;
    const c = t.category_id!;
    names.set(c, t.category_name ?? 'Kategorie');
    const per = sums.get(c) ?? new Map<string, bigint>();
    per.set(m, (per.get(m) ?? 0n) + abs(t.amount.minor));
    sums.set(c, per);
  }
  const out: CategoryRise[] = [];
  for (const [c, per] of sums) {
    const cur = per.get(month) ?? 0n;
    const months = before.filter((m) => per.has(m));
    if (months.length < 2 || cur === 0n) continue;
    const avg = before.reduce((s, m) => s + (per.get(m) ?? 0n), 0n) / 3n;
    if (avg <= 0n) continue;
    const diff = cur - avg;
    if (diff < minDiffMinor || diff * 100n < avg * BigInt(percent)) continue;
    out.push({ categoryId: c, name: names.get(c)!, month, totalMinor: cur, avgMinor: avg, percent: Number((diff * 100n) / avg) });
  }
  return out.sort((a, b) => b.percent - a.percent);
}

const norm = (s: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').replace(/\b(gmbh|ag|se|kg|co|ltd|inc|sarl|bv|eu|de|com)\b/g, '').trim();

export interface Recurring { payee: string; key: string; months: string[]; typicalMinor: bigint; yearlyMinor: bigint }
/**
 * Regelmäßige Zahlungen ohne Serie: gleiche Gegenpartei in mindestens 3 der letzten 4 Monate mit Beträgen höchstens
 * ±10 % um den Median, nicht aus einer Serie (recurrence_id leer).
 */
export function recurringWithoutSeries(all: Transaction[], currentMonth: string): Recurring[] {
  const window = [prevMonth(currentMonth, 1), prevMonth(currentMonth, 2), prevMonth(currentMonth, 3), prevMonth(currentMonth, 4)];
  const groups = new Map<string, Transaction[]>();
  for (const t of all.filter((x) => isExpense(x) && !x.recurrence_id && window.includes(monthOf(x.booking_date)))) {
    const k = norm(t.counterparty);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const out: Recurring[] = [];
  for (const [k, list] of groups) {
    const months = [...new Set(list.map((t) => monthOf(t.booking_date)))].sort();
    if (months.length < 3) continue;
    // je Monat eine Zahlung (die größte), damit Mehrfachkäufe nicht zählen
    const perMonth = months.map((m) => list.filter((t) => monthOf(t.booking_date) === m).map((t) => abs(t.amount.minor)).sort((a, b) => (a < b ? 1 : -1))[0]!);
    const med = median(perMonth);
    const fitting = months.filter((_, i) => abs(perMonth[i]! - med) * 10n <= med);
    if (med === 0n || fitting.length < 3) continue;
    if (list.length > months.length + 1) continue; // häufige Einkäufe (z. B. Supermarkt) sind kein Abo
    out.push({ payee: list[0]!.counterparty!, key: k, months: fitting, typicalMinor: med, yearlyMinor: med * 12n });
  }
  return out.sort((a, b) => (b.yearlyMinor > a.yearlyMinor ? 1 : -1));
}
export interface FrequentSmall { payee: string; key: string; count: number; totalMinor: bigint; yearlyMinor: bigint }
/**
 * Sparpotenzial (11.10): häufige kleine Ausgaben bei derselben Gegenpartei in den letzten `days` Tagen
 * (mindestens `minCount` Buchungen, jede höchstens `maxMinor`). Hochrechnung aufs Jahr: Summe × 365 / days.
 */
export function frequentSmall(all: Transaction[], today: string, o: { days: number; minCount: number; maxMinor: bigint }): FrequentSmall[] {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - (o.days - 1) * 86400000).toISOString().slice(0, 10);
  const groups = new Map<string, Transaction[]>();
  for (const t of all.filter((x) => isExpense(x) && x.booking_date >= from && x.booking_date <= today && abs(x.amount.minor) <= o.maxMinor)) {
    const k = norm(t.counterparty);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const out: FrequentSmall[] = [];
  for (const [k, list] of groups) {
    if (list.length < o.minCount) continue;
    const total = list.reduce((a, t) => a + abs(t.amount.minor), 0n);
    out.push({ payee: list[0]!.counterparty!, key: k, count: list.length, totalMinor: total, yearlyMinor: (total * 365n) / BigInt(o.days) });
  }
  return out.sort((a, b) => (b.totalMinor > a.totalMinor ? 1 : -1));
}
/** Passt eine Gegenpartei zu einem Vertrag (Anbieter oder Name)? */
export function matchesContract(payeeKey: string, contracts: { name: string; provider: string | null }[]): boolean {
  return contracts.some((c) => [c.provider, c.name].map(norm).some((n) => n && (payeeKey.includes(n) || n.includes(payeeKey))));
}
export const eur = (minor: bigint) => formatMoney(money(minor));
