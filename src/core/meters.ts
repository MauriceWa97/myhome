import type { SqlDatabase, SqlValue } from './db/types';
import type { EntityStore } from './repo/entityStore';
import { parseQty, toMilli, toText } from './quantity';

/**
 * Zähler und Zählerstände (Kern-Dienst für Strom, Wasser, Heizung). Jeder Zählerstand trägt seine Herkunft
 * (`manuell | gerät | simuliert`); „simuliert“ ist nur im Simulationsraum erlaubt. Verbräuche werden aus den
 * Ablesungen berechnet (zwischen zwei Ablesungen gleichmäßig verteilt) und nie als Zählerstand gespeichert.
 * Zahlen als Dezimaltext, gerechnet ganzzahlig in Tausendsteln.
 */

export class MeterError extends Error {}
/** Plausibilitätswarnung: Speichern nur nach Bestätigung. */
export class MeterWarning extends Error {
  constructor(readonly issues: Issue[]) { super(issues.map((i) => i.message).join(' ')); }
}

export type MeterKind = 'strom' | 'wasser_kalt' | 'wasser_warm' | 'gas' | 'waerme' | 'heizkosten';
export type Source = 'manuell' | 'gerät' | 'simuliert';
export type ReadingKind = 'ablesung' | 'einbau' | 'ausbau' | 'abrechnung';
export const METER_KIND: Record<MeterKind, { label: string; unit: string; module: string }> = {
  strom: { label: 'Strom', unit: 'kWh', module: 'energy.power' },
  wasser_kalt: { label: 'Kaltwasser', unit: 'm³', module: 'energy.water' },
  wasser_warm: { label: 'Warmwasser', unit: 'm³', module: 'energy.water' },
  gas: { label: 'Gas', unit: 'm³', module: 'energy.climate' },
  waerme: { label: 'Wärme', unit: 'kWh', module: 'energy.climate' },
  heizkosten: { label: 'Heizkostenverteiler', unit: 'Einheiten', module: 'energy.climate' },
};
export const SOURCE_LABEL: Record<Source, string> = { manuell: 'manuell abgelesen', gerät: 'vom Gerät', simuliert: 'simuliert' };
export const READING_KIND_LABEL: Record<ReadingKind, string> = { ablesung: 'Ablesung', einbau: 'Einbau', ausbau: 'Ausbau', abrechnung: 'laut Abrechnung' };

export interface Issue { code: 'rueckgang' | 'doppelt' | 'zeitraum' | 'zukunft' | 'sprung' | 'stillstand'; severity: 'fehler' | 'warnung'; message: string }
export interface MeterRow {
  id: string; residence_id: string | null; room_id: string | null; kind: MeterKind; label: string; meter_no: string | null; unit: string;
  installed_on: string | null; removed_on: string | null; predecessor_id: string | null; conversion: string | null; notes: string | null; version: number;
}
export interface Reading { id: string; meter_id: string; date: string; value: string; source: Source; reading_kind: ReadingKind; note: string | null }
export interface MeterView extends MeterRow { last: Reading | null; readings: number; perDay: string | null; successorId: string | null }
export interface MeterInput { kind: MeterKind; label?: string | null; meterNo?: string | null; unit?: string | null; residenceId?: string | null; roomId?: string | null; installedOn?: string | null; conversion?: string | null; notes?: string | null }
export interface Period { from: string; to: string; quantity: string; estimated: boolean }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
export const dayNo = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;
export const fromDayNo = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
/** Ganzzahlige Division mit kaufmännischer Rundung (für nichtnegative und negative Zähler). */
const divRound = (a: bigint, b: bigint) => (a >= 0n ? (2n * a + b) / (2n * b) : -((2n * -a + b) / (2n * b)));
const median = (xs: bigint[]) => { const s = [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); return s[Math.floor(s.length / 2)]!; };

/** Punkt der fortlaufenden Verbrauchskurve: Tag und kumulierter Verbrauch in Tausendsteln. */
interface Point { day: number; cum: bigint; exact: true }

export class Meters {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore) {}

  private checkSource(source: Source) {
    if (!['manuell', 'gerät', 'simuliert'].includes(source)) throw new MeterError('Herkunft ungültig');
    if (source === 'simuliert' && this.store.dataspace !== 'simulation') throw new MeterError('Simulierte Werte gibt es nur im Simulationsraum');
  }

  // ---------- Zähler ----------
  private fields(i: MeterInput) {
    if (!METER_KIND[i.kind]) throw new MeterError('Zählerart ungültig');
    if (i.installedOn && !DATE.test(i.installedOn)) throw new MeterError('Einbaudatum ungültig');
    const conversion = i.kind === 'gas' ? parseQty(i.conversion) : null;
    if (conversion !== null && toMilli(conversion) <= 0n) throw new MeterError('Umrechnungsfaktor muss größer als 0 sein');
    return {
      kind: i.kind, label: clean(i.label) ?? METER_KIND[i.kind].label, meter_no: clean(i.meterNo), unit: clean(i.unit) ?? METER_KIND[i.kind].unit,
      residence_id: i.residenceId || null, room_id: i.roomId || null, installed_on: i.installedOn || null, conversion, notes: clean(i.notes),
    };
  }
  async createMeter(i: MeterInput): Promise<string> {
    return this.store.create('meter', this.fields(i));
  }
  async updateMeter(id: string, i: MeterInput, version?: number) {
    const m = await this.meterRow(id);
    if (m.kind !== i.kind) throw new MeterError('Die Zählerart lässt sich nicht ändern. Lege dafür einen neuen Zähler an.');
    await this.store.update('meter', id, this.fields(i), version);
  }
  /** Löscht einen Zähler samt Ablesungen (Papierkorb). Nachfolger verlieren den Bezug nicht, der Vorgänger bleibt gespeichert. */
  async deleteMeter(id: string) {
    await this.meterRow(id);
    for (const r of await this.db.query<{ id: string }>('SELECT id FROM meter_reading WHERE meter_id = ? AND deleted_at IS NULL', [id])) await this.store.softDelete('meter_reading', r.id);
    await this.store.softDelete('meter', id);
  }
  async meterRow(id: string): Promise<MeterRow> {
    const [m] = await this.db.query<MeterRow>('SELECT * FROM meter WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!m) throw new MeterError('Zähler nicht gefunden');
    return m;
  }
  /** Zähler (Standard: nur aktive, ohne ausgebaute), mit letzter Ablesung und Ø-Verbrauch je Tag. */
  async meters(f: { kinds?: MeterKind[]; residenceId?: string | null; includeRemoved?: boolean } = {}): Promise<MeterView[]> {
    const where = ['m.deleted_at IS NULL'];
    const params: SqlValue[] = [];
    if (f.kinds?.length) { where.push(`m.kind IN (${f.kinds.map(() => '?').join(', ')})`); params.push(...f.kinds); }
    if (f.residenceId) { where.push('m.residence_id = ?'); params.push(f.residenceId); }
    if (!f.includeRemoved) where.push('m.removed_on IS NULL');
    const rows = await this.db.query<MeterRow & { n: number; successor_id: string | null }>(`SELECT m.*,
        (SELECT COUNT(*) FROM meter_reading r WHERE r.meter_id = m.id AND r.deleted_at IS NULL) AS n,
        (SELECT s.id FROM meter s WHERE s.predecessor_id = m.id AND s.deleted_at IS NULL) AS successor_id
      FROM meter m WHERE ${where.join(' AND ')} ORDER BY m.removed_on IS NOT NULL, m.kind, m.label`, params);
    const out: MeterView[] = [];
    for (const { n, successor_id, ...m } of rows) {
      const [last] = await this.db.query<Reading>('SELECT * FROM meter_reading WHERE meter_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC LIMIT 1', [m.id]);
      out.push({ ...m, last: last ?? null, readings: n, perDay: await this.perDay(m.id), successorId: successor_id });
    }
    return out;
  }
  async meter(id: string): Promise<MeterView> {
    const m = (await this.meters({ includeRemoved: true })).find((x) => x.id === id);
    if (!m) throw new MeterError('Zähler nicht gefunden');
    return m;
  }

  /** Zählerwechsel: Endstand des alten Zählers (Ausbau), neuer Zähler mit Anfangsstand (Einbau). Der Verbrauch läuft durchgehend weiter. */
  async replaceMeter(oldId: string, o: { date: string; finalValue: string; meterNo?: string | null; startValue: string; source?: Source }): Promise<string> {
    if (!DATE.test(o.date)) throw new MeterError('Datum ungültig');
    const old = await this.meterRow(oldId);
    if (old.removed_on) throw new MeterError('Dieser Zähler ist schon ausgebaut');
    const source = o.source ?? 'manuell';
    await this.addReading(oldId, { date: o.date, value: o.finalValue, source, kind: 'ausbau', confirm: true });
    await this.store.update('meter', oldId, { removed_on: o.date });
    const id = await this.store.create('meter', {
      kind: old.kind, label: old.label, meter_no: clean(o.meterNo), unit: old.unit, residence_id: old.residence_id, room_id: old.room_id,
      installed_on: o.date, predecessor_id: oldId, conversion: old.conversion, notes: null,
    });
    await this.addReading(id, { date: o.date, value: o.startValue, source, kind: 'einbau', confirm: true });
    return id;
  }

  // ---------- Zählerstände ----------
  async readings(meterId: string): Promise<Reading[]> {
    return this.db.query<Reading>('SELECT id, meter_id, date, value, source, reading_kind, note FROM meter_reading WHERE meter_id = ? AND deleted_at IS NULL ORDER BY date, created_at', [meterId]);
  }
  /** Plausibilität einer neuen Ablesung. Fehler verhindern das Speichern, Warnungen brauchen eine Bestätigung. */
  async check(meterId: string, date: string, value: string, today?: string, ignoreId?: string): Promise<Issue[]> {
    const m = await this.meterRow(meterId);
    const v = toMilli(value);
    const list = (await this.readings(meterId)).filter((r) => r.id !== ignoreId);
    const issues: Issue[] = [];
    if (list.some((r) => r.date === date)) issues.push({ code: 'doppelt', severity: 'fehler', message: 'Für diesen Tag gibt es schon einen Zählerstand.' });
    if ((m.installed_on && date < m.installed_on) || (m.removed_on && date > m.removed_on)) issues.push({ code: 'zeitraum', severity: 'fehler', message: 'Das Datum liegt außerhalb der Einbauzeit des Zählers.' });
    const before = list.filter((r) => r.date < date).at(-1);
    const after = list.find((r) => r.date > date);
    if ((before && v < toMilli(before.value)) || (after && v > toMilli(after.value))) {
      issues.push({ code: 'rueckgang', severity: 'fehler', message: 'Ein Zählerstand kann nicht kleiner sein als ein früherer. Wurde der Zähler getauscht? Dann „Zählerwechsel“ nutzen.' });
    }
    if (today && date > today) issues.push({ code: 'zukunft', severity: 'warnung', message: 'Das Datum liegt in der Zukunft.' });
    if (before && !issues.some((i) => i.severity === 'fehler')) {
      const days = BigInt(dayNo(date) - dayNo(before.date));
      const rate = ((v - toMilli(before.value)) * 1000n) / days; // Tausendstel je 1000 Tage → genug Auflösung
      const earlier = list.filter((r) => r.date <= before.date);
      const rates: bigint[] = [];
      for (let i = 1; i < earlier.length; i++) {
        const d = BigInt(dayNo(earlier[i]!.date) - dayNo(earlier[i - 1]!.date));
        if (d > 0n) rates.push(((toMilli(earlier[i]!.value) - toMilli(earlier[i - 1]!.value)) * 1000n) / d);
      }
      if (rates.length >= 2) {
        const med = median(rates);
        if (med > 0n && rate > med * 3n) issues.push({ code: 'sprung', severity: 'warnung', message: 'Der Verbrauch seit der letzten Ablesung ist mehr als dreimal so hoch wie sonst. Tippfehler?' });
      }
      if (rate === 0n && days > 30n && (m.kind === 'strom' || m.kind === 'wasser_kalt')) issues.push({ code: 'stillstand', severity: 'warnung', message: 'Seit über 30 Tagen kein Verbrauch. Steht der Zähler still?' });
    }
    return issues;
  }
  async addReading(meterId: string, o: { date: string; value: string; source?: Source; kind?: ReadingKind; note?: string | null; confirm?: boolean; today?: string }): Promise<string> {
    if (!DATE.test(o.date)) throw new MeterError('Bitte ein gültiges Datum angeben');
    const value = parseQty(o.value);
    if (value === null) throw new MeterError('Bitte den Zählerstand angeben');
    const source = o.source ?? 'manuell';
    this.checkSource(source);
    const kind = o.kind ?? 'ablesung';
    if (!READING_KIND_LABEL[kind]) throw new MeterError('Art der Ablesung ungültig');
    const issues = await this.check(meterId, o.date, value, o.today);
    const err = issues.find((i) => i.severity === 'fehler');
    if (err) throw new MeterError(err.message);
    if (issues.length && !o.confirm) throw new MeterWarning(issues);
    return this.store.create('meter_reading', { meter_id: meterId, date: o.date, value, source, reading_kind: kind, note: clean(o.note) });
  }
  async updateReading(id: string, o: { date: string; value: string; note?: string | null; confirm?: boolean; today?: string }) {
    const [r] = await this.db.query<Reading & { version: number }>('SELECT * FROM meter_reading WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new MeterError('Zählerstand nicht gefunden');
    if (!DATE.test(o.date)) throw new MeterError('Bitte ein gültiges Datum angeben');
    const value = parseQty(o.value);
    if (value === null) throw new MeterError('Bitte den Zählerstand angeben');
    const issues = await this.check(r.meter_id, o.date, value, o.today, id);
    const err = issues.find((i) => i.severity === 'fehler');
    if (err) throw new MeterError(err.message);
    if (issues.length && !o.confirm) throw new MeterWarning(issues);
    await this.store.update('meter_reading', id, { date: o.date, value, note: clean(o.note) });
  }
  async deleteReading(id: string) { await this.store.softDelete('meter_reading', id); }

  // ---------- Verbrauch ----------
  /** Zählerkette vom ersten Vorgänger bis zum letzten Nachfolger. */
  async chain(meterId: string): Promise<MeterRow[]> {
    let first = await this.meterRow(meterId);
    const seen = new Set([first.id]);
    while (first.predecessor_id) {
      const [p] = await this.db.query<MeterRow>('SELECT * FROM meter WHERE id = ? AND deleted_at IS NULL', [first.predecessor_id]);
      if (!p || seen.has(p.id)) break;
      seen.add(p.id); first = p;
    }
    const out = [first];
    for (;;) {
      const [n] = await this.db.query<MeterRow>('SELECT * FROM meter WHERE predecessor_id = ? AND deleted_at IS NULL', [out.at(-1)!.id]);
      if (!n || out.some((x) => x.id === n.id)) break;
      out.push(n);
    }
    return out;
  }
  /** Fortlaufende Verbrauchskurve über alle Zähler der Kette (Zählerwechsel ohne Sprung). */
  private async points(meterId: string): Promise<Point[]> {
    const pts: Point[] = [];
    let offset = 0n;
    for (const m of await this.chain(meterId)) {
      const rs = await this.readings(m.id);
      if (!rs.length) continue;
      const base = toMilli(rs[0]!.value);
      for (const r of rs) pts.push({ day: dayNo(r.date), cum: offset + toMilli(r.value) - base, exact: true });
      offset += toMilli(rs.at(-1)!.value) - base;
    }
    return pts;
  }
  /** Kumulierter Verbrauch an einem Tag (null außerhalb der Ablesungen); exact = genau eine Ablesung an diesem Tag. */
  private at(pts: Point[], day: number): { cum: bigint; exact: boolean } | null {
    if (!pts.length || day < pts[0]!.day || day > pts.at(-1)!.day) return null;
    let i = pts.findLastIndex((p) => p.day <= day);
    if (pts[i]!.day === day) return { cum: pts[i]!.cum, exact: true };
    const a = pts[i]!, b = pts[++i]!;
    return { cum: a.cum + divRound((b.cum - a.cum) * BigInt(day - a.day), BigInt(b.day - a.day)), exact: false };
  }
  /** Verbrauch zwischen zwei Tagen (Stand am Morgen von „from“ bis Stand am Morgen von „to“). */
  async consumption(meterId: string, from: string, to: string): Promise<Period | null> {
    const pts = await this.points(meterId);
    const a = this.at(pts, dayNo(from)), b = this.at(pts, dayNo(to));
    if (!a || !b) return null;
    return { from, to, quantity: toText(b.cum - a.cum), estimated: !a.exact || !b.exact };
  }
  /** Monatsverbräuche der letzten `count` Monate bis einschließlich `lastMonth` (JJJJ-MM); null, wo die Ablesungen nicht reichen. */
  async monthly(meterId: string, lastMonth: string, count = 12): Promise<{ month: string; quantity: string | null; estimated: boolean }[]> {
    const pts = await this.points(meterId);
    const out: { month: string; quantity: string | null; estimated: boolean }[] = [];
    let y = +lastMonth.slice(0, 4), mo = +lastMonth.slice(5, 7);
    for (let k = 0; k < count; k++) {
      const start = `${y}-${String(mo).padStart(2, '0')}-01`;
      const ny = mo === 12 ? y + 1 : y, nm = mo === 12 ? 1 : mo + 1;
      const a = this.at(pts, dayNo(start)), b = this.at(pts, dayNo(`${ny}-${String(nm).padStart(2, '0')}-01`));
      out.unshift({ month: start.slice(0, 7), quantity: a && b ? toText(b.cum - a.cum) : null, estimated: !!(a && b) && (!a.exact || !b.exact) });
      mo -= 1; if (mo === 0) { mo = 12; y -= 1; }
    }
    return out;
  }
  /** Ø-Verbrauch je Tag über die letzten 365 Tage der Ablesungen (bzw. alles, wenn kürzer). Auf Tausendstel gerundet. */
  async perDay(meterId: string): Promise<string | null> {
    const pts = await this.points(meterId);
    if (pts.length < 2) return null;
    const end = pts.at(-1)!, startDay = Math.max(pts[0]!.day, end.day - 365);
    const start = this.at(pts, startDay)!;
    const days = end.day - startDay;
    return days > 0 ? toText(divRound(end.cum - start.cum, BigInt(days))) : null;
  }
}
