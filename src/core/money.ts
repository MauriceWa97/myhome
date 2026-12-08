/**
 * Geldbeträge als ganzzahlige Cent-Werte (bigint). Keine Gleitkommazahlen.
 * Regel aus CLAUDE.md §2 und ANFORDERUNGEN F-01.
 */
export type Currency = 'EUR';

export interface Money {
  readonly minor: bigint; // Cent
  readonly currency: Currency;
}

export class MoneyError extends Error {}

export function money(minor: bigint | number, currency: Currency = 'EUR'): Money {
  if (typeof minor === 'number') {
    if (!Number.isSafeInteger(minor)) throw new MoneyError('Cent-Betrag muss eine ganze Zahl sein');
    minor = BigInt(minor);
  }
  return Object.freeze({ minor, currency });
}

export const zero = (currency: Currency = 'EUR') => money(0n, currency);

function sameCurrency(a: Money, b: Money) {
  if (a.currency !== b.currency) throw new MoneyError(`Währungen verschieden: ${a.currency}/${b.currency}`);
}

export function add(a: Money, b: Money): Money {
  sameCurrency(a, b);
  return money(a.minor + b.minor, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  sameCurrency(a, b);
  return money(a.minor - b.minor, a.currency);
}

export function sum(items: readonly Money[], currency: Currency = 'EUR'): Money {
  return items.reduce((acc, m) => add(acc, m), zero(currency));
}

export function negate(a: Money): Money {
  return money(-a.minor, a.currency);
}

/** Rundung kaufmännisch (half away from zero) einer Division num/den. */
function divRoundHalfUp(num: bigint, den: bigint): bigint {
  if (den === 0n) throw new MoneyError('Division durch 0');
  const neg = (num < 0n) !== (den < 0n);
  const n = num < 0n ? -num : num;
  const d = den < 0n ? -den : den;
  const q = n / d;
  const r = n % d;
  const rounded = r * 2n >= d ? q + 1n : q;
  return neg ? -rounded : rounded;
}

/**
 * Multipliziert mit einem Dezimalfaktor als Zeichenkette (z. B. "0.3241" €/kWh oder "1.19").
 * Ergebnis kaufmännisch auf Cent gerundet.
 */
export function multiply(a: Money, factor: string): Money {
  const { num, den } = parseDecimal(factor);
  return money(divRoundHalfUp(a.minor * num, den), a.currency);
}

/** Verteilt einen Betrag ohne Cent-Verlust auf n Teile (Rest auf die ersten Teile). */
export function allocate(a: Money, parts: number): Money[] {
  if (!Number.isInteger(parts) || parts <= 0) throw new MoneyError('Anzahl Teile ungültig');
  const n = BigInt(parts);
  const base = a.minor / n;
  let rest = a.minor - base * n;
  const step = rest >= 0n ? 1n : -1n;
  const result: Money[] = [];
  for (let i = 0; i < parts; i++) {
    let v = base;
    if (rest !== 0n) {
      v += step;
      rest -= step;
    }
    result.push(money(v, a.currency));
  }
  return result;
}

export function parseDecimal(input: string): { num: bigint; den: bigint } {
  const s = input.trim().replace(',', '.');
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new MoneyError(`Ungültige Dezimalzahl: ${input}`);
  const frac = m[3] ?? '';
  const num = BigInt((m[1] === '-' ? '-' : '') + m[2] + frac);
  const den = 10n ** BigInt(frac.length);
  return { num, den };
}

/** Wandelt eine Eingabe wie "1.234,56" oder "12,5" oder "-3" in Cent um. */
export function parseEuroInput(input: string): Money {
  let s = input.trim().replace(/\s|€/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  // Ohne Komma: „2.000“ oder „1.250.000“ als deutsche Tausendertrennung lesen.
  else if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const m = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new MoneyError(`Ungültiger Betrag: ${input}`);
  const cents = BigInt(m[2]!) * 100n + BigInt((m[3] ?? '').padEnd(2, '0') || '0');
  return money(m[1] === '-' ? -cents : cents);
}

export function formatMoney(a: Money): string {
  const neg = a.minor < 0n;
  const abs = neg ? -a.minor : a.minor;
  const euros = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '−' : ''}${euros},${cents} €`;
}

/** Für SQLite: Cent als INTEGER. Werte außerhalb ±2^53 werden abgelehnt. */
export function toDb(a: Money): number {
  const n = Number(a.minor);
  if (!Number.isSafeInteger(n)) throw new MoneyError('Betrag zu groß für Speicherung');
  return n;
}
