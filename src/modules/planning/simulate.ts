import { money, parseDecimal, type Money } from '../../core/money';

/**
 * Reine Rechenfunktionen für Simulationen (Anschaffung, Wohnkosten, Finanzierung).
 * Alle Beträge in ganzzahligen Cent; Zinsen als exakte Brüche, kaufmännisch gerundet.
 * Ergebnisse sind Simulationen, keine Messwerte und keine Finanzberatung.
 */

export class SimulationError extends Error {}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
/** Kaufmännisch gerundete Division für a ≥ 0, b > 0. */
const roundDiv = (a: bigint, b: bigint) => (2n * a + b) / (2n * b);

/** Jahreszins in Prozent als Text („5,9“) → Bruch num/den (Prozent). */
export function parsePercent(input: string): { num: bigint; den: bigint } {
  const s = input.trim() || '0';
  let p;
  try { p = parseDecimal(s); } catch { throw new SimulationError('Zinssatz ungültig, z. B. 5,9'); }
  if (p.num < 0n) throw new SimulationError('Zinssatz darf nicht negativ sein');
  if (p.num > 100n * p.den) throw new SimulationError('Zinssatz über 100 % ist nicht plausibel');
  return p;
}

export interface LoanPlan {
  rate: Money;
  lastRate: Money;
  count: number;
  interest: Money;
  total: Money;
}

/**
 * Annuitätendarlehen mit monatlicher Rate. Die Rate wird aufgerundet auf volle Cent ermittelt;
 * die letzte Rate gleicht Rundungen aus. Zinsen je Monat: Restschuld × Jahreszins / 12, kaufmännisch gerundet.
 */
export function annuity(principal: Money, annualPercent: string, months: number): LoanPlan {
  if (!Number.isInteger(months) || months < 1 || months > 600) throw new SimulationError('Laufzeit 1 bis 600 Monate');
  if (principal.minor <= 0n) throw new SimulationError('Kreditbetrag muss größer als 0 sein');
  const { num, den } = parsePercent(annualPercent);
  const P = principal.minor;
  const n = BigInt(months);
  let rate: bigint;
  if (num === 0n) rate = ceilDiv(P, n);
  else {
    // Festkomma mit 10^24: q = 1 + r, r = num / (den · 1200)
    const S = 10n ** 24n;
    const rS = (num * S) / (den * 1200n);
    const q = S + rS;
    let qn = S;
    for (let i = 0; i < months; i++) qn = (qn * q) / S;
    rate = ceilDiv(P * rS * qn, (qn - S) * S);
  }
  // Tilgungsplan exakt in Cent
  let balance = P;
  let interestSum = 0n;
  let last = rate;
  for (let i = 1; i <= months; i++) {
    const interest = num === 0n ? 0n : roundDiv(balance * num, den * 1200n);
    interestSum += interest;
    if (i === months || balance + interest <= rate) {
      last = balance + interest;
      balance = 0n;
      if (i < months) return { rate: money(rate), lastRate: money(last), count: i, interest: money(interestSum), total: money(P + interestSum) };
      break;
    }
    balance = balance + interest - rate;
  }
  return { rate: money(rate), lastRate: money(last), count: months, interest: money(interestSum), total: money(P + interestSum) };
}

export interface PurchaseParams {
  price: Money;
  savings: Money;
  monthlySaving: Money;
  downPayment?: Money | null;
  months?: number | null;
  annualPercent?: string | null;
}

export function simulatePurchase(p: PurchaseParams) {
  if (p.price.minor <= 0n) throw new SimulationError('Preis muss größer als 0 sein');
  const gap = p.price.minor - p.savings.minor;
  const monthsToSave = gap <= 0n ? 0 : p.monthlySaving.minor > 0n ? Number(ceilDiv(gap, p.monthlySaving.minor)) : null;
  const afterPurchase = money(p.savings.minor - p.price.minor);
  let loan: (LoanPlan & { principal: Money; downPayment: Money; savingsAfter: Money; rateShare: number | null }) | null = null;
  if (p.months) {
    const down = p.downPayment?.minor ?? 0n;
    if (down < 0n || down > p.price.minor) throw new SimulationError('Anzahlung zwischen 0 und Preis');
    if (down < p.price.minor) {
      const plan = annuity(money(p.price.minor - down), p.annualPercent ?? '0', p.months);
      loan = {
        ...plan, principal: money(p.price.minor - down), downPayment: money(down), savingsAfter: money(p.savings.minor - down),
        rateShare: p.monthlySaving.minor > 0n ? Number((plan.rate.minor * 100n) / p.monthlySaving.minor) : null,
      };
    }
  }
  return { monthsToSave, afterPurchase, loan };
}

export interface HousingParams {
  coldRent: Money;
  utilities: Money;
  heating: Money;
  electricity: Money;
  internet: Money;
  other: Money;
  deposit: Money;
  moving: Money;
  furnishing: Money;
  overlapRent: Money;
}

export interface HousingBaseline {
  avgIncome: Money;
  avgNet: Money;
  currentHousing: Money;
  savings: Money;
}

export function simulateHousing(p: HousingParams, b: HousingBaseline) {
  const monthlyParts = [p.coldRent, p.utilities, p.heating, p.electricity, p.internet, p.other];
  if (monthlyParts.some((m) => m.minor < 0n)) throw new SimulationError('Beträge dürfen nicht negativ sein');
  const warm = p.coldRent.minor + p.utilities.minor + p.heating.minor;
  const monthly = monthlyParts.reduce((s, m) => s + m.minor, 0n);
  const oneOff = p.deposit.minor + p.moving.minor + p.furnishing.minor + p.overlapRent.minor;
  const share = b.avgIncome.minor > 0n ? Number((monthly * 1000n) / b.avgIncome.minor) / 10 : null;
  // Mietkaution höchstens drei Nettokaltmieten (§ 551 BGB)
  const depositMax = p.coldRent.minor * 3n;
  return {
    warmRent: money(warm),
    monthly: money(monthly),
    diffToCurrent: money(monthly - b.currentHousing.minor),
    netAfter: money(b.avgNet.minor + b.currentHousing.minor - monthly),
    share,
    oneOff: money(oneOff),
    savingsAfterOneOff: money(b.savings.minor - oneOff),
    depositMax: money(depositMax),
    depositTooHigh: p.deposit.minor > depositMax && p.coldRent.minor > 0n,
  };
}

/** Parameter als JSON speichern (Cent als Text, da JSON kein BigInt kennt). */
export function encodeParams(p: Record<string, Money | string | number | null | undefined>): string {
  const o: Record<string, string | number | null> = {};
  for (const [k, v] of Object.entries(p)) o[k] = v && typeof v === 'object' ? v.minor.toString() : (v ?? null) as string | number | null;
  return JSON.stringify(o);
}

export function decodeMoney(o: Record<string, unknown>, key: string): Money {
  const v = o[key];
  return money(typeof v === 'string' && /^-?\d+$/.test(v) ? BigInt(v) : 0n);
}
