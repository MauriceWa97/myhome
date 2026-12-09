import type { SqlDatabase, SqlValue } from './db/types';
import type { EntityStore } from './repo/entityStore';
import { money, parseDecimal, toDb, type Money } from './money';
import { toMilli, toText } from './quantity';
import { dayNo, fromDayNo, METER_KIND, type MeterKind, type MeterRow, type Meters } from './meters';

/**
 * Tarife, Kosten, Abschlag und Jahresprognose (Kern, Phase 7.2). Kosten werden exakt als Bruch gerechnet und erst
 * am Ende kaufmännisch auf Cent gerundet. Prognosen sind Rechenergebnisse und werden nie gespeichert.
 * Gas mit Umrechnungsfaktor: Arbeitspreis je kWh, sonst je Zählereinheit.
 */

export class TariffError extends Error {}

export interface TariffRow {
  id: string; kind: MeterKind; residence_id: string | null; provider: string | null; valid_from: string; valid_to: string | null;
  unit_price: string; base_minor_year: number; advance_minor: number | null; contract_id: string | null; notes: string | null; version: number;
}
export interface TariffInput { kind: MeterKind; residenceId?: string | null; provider?: string | null; validFrom: string; validTo?: string | null; unitPrice: string; baseYear?: Money | null; advance?: Money | null; contractId?: string | null; notes?: string | null }
export interface Cost { from: string; to: string; quantity: string | null; energy: Money; base: Money; total: Money; estimated: boolean; noTariffDays: number; uncoveredDays: number }
export interface Forecast {
  from: string; to: string; knownUntil: string | null; known: string; projected: string; projectedCost: Money; advances: Money | null;
  /** Positiv = voraussichtliche Nachzahlung, negativ = Guthaben. */
  balance: Money | null; perDay: string | null; basis: string;
}
export interface Anomaly { month: string; quantity: string; compare: string; percent: number; against: 'vorjahr' | 'schnitt' }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const divRound = (a: bigint, b: bigint) => { const neg = a < 0n; const n = neg ? -a : a; const q = (2n * n + b) / (2n * b); return neg ? -q : q; };
/** Arbeitspreis-Eingabe „0,3241“ (€ je Einheit), bis 6 Nachkommastellen. */
export function parseUnitPrice(input: string): string {
  const s = input.trim().replace(/\s|€/g, '').replace(',', '.');
  if (!/^\d{1,4}(\.\d{1,6})?$/.test(s)) throw new TariffError('Arbeitspreis bitte in € je Einheit, z. B. 0,3241');
  const { num } = parseDecimal(s);
  if (num <= 0n) throw new TariffError('Arbeitspreis muss größer als 0 sein');
  return s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}
const isLeap = (y: number) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
/** Jahrestag von `from` am oder vor `today` (Abrechnungsbeginn). */
function lastAnniversary(from: string, today: string): string {
  let y = +today.slice(0, 4);
  const md = from.slice(5);
  const mk = (yy: number) => (md === '02-29' && !isLeap(yy) ? `${yy}-02-28` : `${yy}-${md}`);
  if (mk(y) > today) y -= 1;
  return mk(y) < from ? from : mk(y);
}
/** Gleicher Tag ein Jahr später (29.02. → 01.03. in Nicht-Schaltjahren). */
const addYear = (d: string) => { const y = +d.slice(0, 4) + 1, md = d.slice(5); return md === '02-29' && !isLeap(y) ? `${y}-03-01` : `${y}-${md}`; };

export class EnergyCosts {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore, private readonly meters: Meters) {}

  // ---------- Tarife ----------
  private async fields(i: TariffInput, ignoreId?: string) {
    if (!METER_KIND[i.kind]) throw new TariffError('Art ungültig');
    if (!DATE.test(i.validFrom)) throw new TariffError('Bitte „gültig ab“ angeben');
    if (i.validTo && (!DATE.test(i.validTo) || i.validTo < i.validFrom)) throw new TariffError('„Gültig bis“ muss nach „gültig ab“ liegen');
    const unit_price = parseUnitPrice(i.unitPrice);
    if (i.baseYear && i.baseYear.minor < 0n) throw new TariffError('Grundpreis darf nicht negativ sein');
    if (i.advance && i.advance.minor < 0n) throw new TariffError('Abschlag darf nicht negativ sein');
    const others = (await this.tariffs(i.kind)).filter((t) => t.id !== ignoreId && (t.residence_id ?? null) === (i.residenceId ?? null));
    const end = i.validTo ?? '9999-12-31';
    if (others.some((t) => t.valid_from <= end && (t.valid_to ?? '9999-12-31') >= i.validFrom)) {
      throw new TariffError('Der Zeitraum überschneidet sich mit einem anderen Tarif. Beende den alten Tarif mit „gültig bis“.');
    }
    return {
      kind: i.kind, residence_id: i.residenceId || null, provider: clean(i.provider), valid_from: i.validFrom, valid_to: i.validTo || null, unit_price,
      base_minor_year: i.baseYear ? toDb(i.baseYear) : 0, advance_minor: i.advance ? toDb(i.advance) : null, contract_id: i.contractId || null, notes: clean(i.notes),
    };
  }
  async createTariff(i: TariffInput): Promise<string> { return this.store.create('tariff', await this.fields(i)); }
  async updateTariff(id: string, i: TariffInput, version?: number) { await this.tariff(id); await this.store.update('tariff', id, await this.fields(i, id), version); }
  async deleteTariff(id: string) { await this.tariff(id); await this.store.softDelete('tariff', id); }
  async tariff(id: string): Promise<TariffRow> {
    const [t] = await this.db.query<TariffRow>('SELECT * FROM tariff WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!t) throw new TariffError('Tarif nicht gefunden');
    return t;
  }
  async tariffs(kind?: MeterKind | MeterKind[]): Promise<TariffRow[]> {
    const kinds = kind === undefined ? [] : Array.isArray(kind) ? kind : [kind];
    const params: SqlValue[] = [...kinds];
    return this.db.query<TariffRow>(`SELECT * FROM tariff WHERE deleted_at IS NULL${kinds.length ? ` AND kind IN (${kinds.map(() => '?').join(', ')})` : ''} ORDER BY kind, valid_from DESC`, params);
  }
  /** Tarif für einen Zähler an einem Tag: zuerst passend zur Wohnung, sonst ohne Wohnung. */
  private pick(list: TariffRow[], m: MeterRow, date: string): TariffRow | null {
    const ok = list.filter((t) => t.kind === m.kind && t.valid_from <= date && (t.valid_to ?? '9999-12-31') >= date);
    return ok.find((t) => m.residence_id && t.residence_id === m.residence_id) ?? ok.find((t) => !t.residence_id) ?? null;
  }
  async tariffFor(meterId: string, date: string): Promise<TariffRow | null> {
    const m = await this.meters.meterRow(meterId);
    return this.pick(await this.tariffs(m.kind), m, date);
  }

  // ---------- Kosten ----------
  /** Menge in Tarifeinheit (Gas mit Faktor → kWh), in Tausendsteln. */
  private toTariffUnit(m: MeterRow, milli: bigint): bigint {
    if (m.kind !== 'gas' || !m.conversion) return milli;
    return divRound(milli * toMilli(m.conversion), 1000n);
  }
  /** Kosten zwischen zwei Tagen [from, to): Arbeitspreis je Tarifabschnitt plus anteiliger Grundpreis (Tage/365). */
  async cost(meterId: string, from: string, to: string): Promise<Cost> {
    const m = await this.meters.meterRow(meterId);
    const list = await this.tariffs(m.kind);
    // Abschnittsgrenzen an Tarifwechseln
    const cuts = new Set([dayNo(from), dayNo(to)]);
    for (const t of list) {
      for (const d of [dayNo(t.valid_from), t.valid_to ? dayNo(t.valid_to) + 1 : null]) if (d !== null && d > dayNo(from) && d < dayNo(to)) cuts.add(d);
    }
    const days = [...cuts].sort((a, b) => a - b);
    let energyNum = 0n, energyDen = 1n, baseNum = 0n, qty = 0n, estimated = false, noTariff = 0, uncovered = 0, anyQty = false;
    for (let i = 0; i + 1 < days.length; i++) {
      const a = fromDayNo(days[i]!), b = fromDayNo(days[i + 1]!), len = days[i + 1]! - days[i]!;
      const t = this.pick(list, m, a);
      const c = await this.meters.consumption(meterId, a, b);
      if (!c) uncovered += len; else { anyQty = true; qty += toMilli(c.quantity); estimated ||= c.estimated; }
      if (!t) { noTariff += len; continue; }
      if (c) {
        const p = parseDecimal(t.unit_price);
        // Cent = Tausendstel × Preis × 100 / 1000 → gemeinsamer Nenner
        const num = this.toTariffUnit(m, toMilli(c.quantity)) * p.num * 100n, den = 1000n * p.den;
        energyNum = energyNum * den + num * energyDen; energyDen *= den;
      }
      baseNum += BigInt(t.base_minor_year) * BigInt(len);
    }
    const energy = money(divRound(energyNum, energyDen)), base = money(divRound(baseNum, 365n));
    return { from, to, quantity: anyQty ? toText(qty) : null, energy, base, total: money(energy.minor + base.minor), estimated, noTariffDays: noTariff, uncoveredDays: uncovered };
  }

  /** Jahresprognose für den Abrechnungszeitraum (ab Jahrestag des Tarifbeginns) – Rechenwert, kein Messwert. */
  async forecast(meterId: string, today: string): Promise<Forecast | null> {
    const m = await this.meters.meterRow(meterId);
    const t = this.pick(await this.tariffs(m.kind), m, today);
    if (!t) return null;
    const from = lastAnniversary(t.valid_from, today);
    const to = addYear(from); // exklusiv
    const chain = await this.meters.chain(meterId);
    const all = (await Promise.all(chain.map((x) => this.meters.readings(x.id)))).flat().sort((a, b) => a.date.localeCompare(b.date));
    const perDay = await this.meters.perDay(meterId);
    const firstIn = all.find((r) => r.date >= from)?.date ?? null;
    const lastKnown = all.filter((r) => r.date < to).at(-1)?.date ?? null;
    const startKnown = all.some((r) => r.date <= from) ? from : firstIn;
    let known = 0n, knownDays = 0;
    if (startKnown && lastKnown && lastKnown > startKnown) {
      const c = await this.meters.consumption(meterId, startKnown, lastKnown);
      if (c) { known = toMilli(c.quantity); knownDays = dayNo(lastKnown) - dayNo(startKnown); }
    }
    const totalDays = dayNo(to) - dayNo(from);
    const rest = totalDays - knownDays;
    const projected = known + (perDay ? toMilli(perDay) * BigInt(rest) : 0n);
    // Kosten: bekannter Teil exakt nach Tarifen, Rest zum aktuellen Arbeitspreis; Grundpreis für das ganze Jahr.
    const knownCost = knownDays && startKnown && lastKnown ? await this.cost(meterId, startKnown, lastKnown) : null;
    const p = parseDecimal(t.unit_price);
    const restCents = divRound(this.toTariffUnit(m, projected - known) * p.num * 100n, 1000n * p.den);
    const baseAll = divRound(BigInt(t.base_minor_year) * BigInt(totalDays), 365n);
    const projectedCost = money((knownCost?.energy.minor ?? 0n) + restCents + baseAll);
    const advances = t.advance_minor != null ? money(BigInt(t.advance_minor) * 12n) : null;
    return {
      from, to: fromDayNo(dayNo(to) - 1), knownUntil: lastKnown, known: toText(known), projected: toText(projected), projectedCost, advances,
      balance: advances ? money(projectedCost.minor - advances.minor) : null, perDay,
      basis: perDay ? `Bis zur letzten Ablesung gemessen, danach Ø ${perDay.replace('.', ',')} ${m.unit} am Tag der letzten 12 Monate. Aktueller Arbeitspreis, Grundpreis anteilig.` : 'Noch zu wenige Ablesungen für eine Hochrechnung.',
    };
  }

  /** Auffällige Monate: +30 % gegenüber dem Vorjahresmonat oder +50 % gegenüber dem Schnitt der 6 Monate davor. */
  async anomalies(meterId: string, lastMonth: string, count = 3): Promise<Anomaly[]> {
    const months = await this.meters.monthly(meterId, lastMonth, 12 + count);
    const out: Anomaly[] = [];
    for (let i = months.length - count; i < months.length; i++) {
      const cur = months[i]!;
      if (!cur.quantity) continue;
      const q = toMilli(cur.quantity);
      const prevYear = months[i - 12]?.quantity;
      if (prevYear && toMilli(prevYear) > 0n && q * 10n > toMilli(prevYear) * 13n) {
        out.push({ month: cur.month, quantity: cur.quantity, compare: prevYear, percent: Number(divRound((q - toMilli(prevYear)) * 100n, toMilli(prevYear))), against: 'vorjahr' });
        continue;
      }
      const prev = months.slice(Math.max(0, i - 6), i).filter((x) => x.quantity).map((x) => toMilli(x.quantity!));
      if (prev.length >= 3) {
        const avg = divRound(prev.reduce((a, b) => a + b, 0n), BigInt(prev.length));
        if (avg > 0n && q * 2n > avg * 3n) out.push({ month: cur.month, quantity: cur.quantity, compare: toText(avg), percent: Number(divRound((q - avg) * 100n, avg)), against: 'schnitt' });
      }
    }
    return out;
  }
}
