import type { SqlDatabase, SqlValue } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';

/**
 * Garantie & Gewährleistung (Modul 12). Liest Gegenstände als Kern-Entität `item`.
 * Fristen werden mit Herleitung berechnet; eine manuelle Korrektur bleibt erhalten und wird gekennzeichnet.
 */

export class WarrantyError extends Error {}

export type GuaranteeKind = 'hersteller' | 'haendler' | 'verlaengert';
export const GUARANTEE_KIND_LABEL: Record<GuaranteeKind, string> = { hersteller: 'Herstellergarantie', haendler: 'Händlergarantie', verlaengert: 'Garantieverlängerung' };
export const SOON_DAYS = 30;
/** § 477 BGB: Beweislastumkehr beim Verbrauchsgüterkauf ein Jahr ab Gefahrübergang. */
export const REVERSAL_MONTHS = 12;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const de = (d: string) => d.split('-').reverse().join('.');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * Fristende nach Monaten (§ 187 Abs. 1, § 188 Abs. 2 und 3 BGB): Der Tag des Ereignisses zählt nicht mit; die Frist endet
 * mit dem Tag des letzten Monats, der dieselbe Zahl trägt – fehlt dieser Tag, mit dem Monatsletzten.
 */
export function addMonthsBgb(start: string, months: number): string {
  const y = +start.slice(0, 4), m = +start.slice(5, 7), d = +start.slice(8, 10);
  const total = m - 1 + months;
  const ty = y + Math.floor(total / 12), tm = (total % 12) + 1;
  const td = Math.min(d, lastDay(ty, tm));
  return `${ty}-${String(tm).padStart(2, '0')}-${String(td).padStart(2, '0')}`;
}

const span = (months: number) => (months % 12 === 0 ? `${months / 12} ${months === 12 ? 'Jahr' : 'Jahre'}` : `${months} Monate`);
const daysBetween = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);

export type CoverageState = 'laeuft' | 'endet-bald' | 'abgelaufen' | 'beginnt';
function stateOf(start: string, end: string, today: string): CoverageState {
  if (today < start) return 'beginnt';
  if (today > end) return 'abgelaufen';
  return daysBetween(today, end) <= SOON_DAYS ? 'endet-bald' : 'laeuft';
}

interface GuaranteeRow {
  id: string; item_id: string; label: string; kind: GuaranteeKind; provider: string | null; start_date: string; months: number; manual_end: string | null; manual_note: string | null;
  conditions: string | null; registration_required: number; registered_on: string | null; cost_minor: number | null; notes: string | null; version: number;
}
interface StatutoryRow {
  id: string; item_id: string; label: string; seller: string | null; handover_date: string; months: number; is_used: number; manual_end: string | null; manual_note: string | null; notes: string | null; version: number;
}
export interface Guarantee extends GuaranteeRow { type: 'garantie'; computedEnd: string; end: string; steps: string[]; state: CoverageState; cost: Money | null; daysLeft: number }
export interface Statutory extends StatutoryRow { type: 'gewaehrleistung'; computedEnd: string; end: string; reversalEnd: string; steps: string[]; state: CoverageState; reversalActive: boolean; daysLeft: number }
export type Coverage = Guarantee | Statutory;

export function enrichGuarantee(r: GuaranteeRow, today: string): Guarantee {
  const computedEnd = addMonthsBgb(r.start_date, r.months);
  const end = r.manual_end ?? computedEnd;
  const steps = [
    `${GUARANTEE_KIND_LABEL[r.kind]}${r.provider ? ` von ${r.provider}` : ''}: ${span(r.months)} ab ${de(r.start_date)}.`,
    `Berechnetes Ende: ${de(computedEnd)} (gleicher Kalendertag, bei kürzerem Monat der Monatsletzte).`,
    'Beginn, Dauer und Bedingungen legt der Garantiegeber fest – bitte mit den Garantiebedingungen abgleichen.',
  ];
  if (r.manual_end) steps.push(`Manuell korrigiert auf ${de(r.manual_end)}${r.manual_note ? ` – ${r.manual_note}` : ''}.`);
  return { ...r, type: 'garantie', computedEnd, end, steps, state: stateOf(r.start_date, end, today), cost: r.cost_minor === null ? null : money(r.cost_minor), daysLeft: daysBetween(today, end) };
}

export function enrichStatutory(r: StatutoryRow, today: string): Statutory {
  const computedEnd = addMonthsBgb(r.handover_date, r.months);
  const end = r.manual_end ?? computedEnd;
  const reversalEnd = addMonthsBgb(r.handover_date, REVERSAL_MONTHS);
  const steps = [
    `Übergabe der Ware am ${de(r.handover_date)}${r.seller ? ` durch ${r.seller}` : ''}; dieser Tag zählt nicht mit (§ 187 Abs. 1 BGB).`,
    r.months === 24
      ? 'Gesetzliche Gewährleistung beim Kauf von einem Unternehmen: 2 Jahre ab Übergabe (§ 438 Abs. 1 Nr. 3 BGB).'
      : `Gebrauchte Ware: Gewährleistung vertraglich auf 1 Jahr verkürzt (zulässig nach § 476 Abs. 2 BGB).`,
    `Berechnetes Ende: ${de(computedEnd)} (§ 188 Abs. 2 BGB). MyHome nennt das Datum ohne Verschiebung bei Wochenende oder Feiertag.`,
    `Bis ${de(reversalEnd)} wird vermutet, dass ein Mangel schon bei Übergabe vorlag (Beweislastumkehr, § 477 BGB); danach musst du das im Streitfall nachweisen.`,
  ];
  if (r.manual_end) steps.push(`Manuell korrigiert auf ${de(r.manual_end)}${r.manual_note ? ` – ${r.manual_note}` : ''}.`);
  return { ...r, type: 'gewaehrleistung', computedEnd, end, reversalEnd, steps, state: stateOf(r.handover_date, end, today), reversalActive: today <= reversalEnd && today >= r.handover_date, daysLeft: daysBetween(today, end) };
}

export interface GuaranteeInput {
  kind?: GuaranteeKind; provider?: string | null; startDate: string; months: number; manualEnd?: string | null; manualNote?: string | null;
  conditions?: string | null; registrationRequired?: boolean; registeredOn?: string | null; cost?: Money | null; notes?: string | null;
}
export interface StatutoryInput { seller?: string | null; handoverDate: string; months?: 12 | 24; isUsed?: boolean; manualEnd?: string | null; manualNote?: string | null; notes?: string | null }

export class Warranty {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore) {}

  private async itemName(itemId: string): Promise<string> {
    const [it] = await this.db.query<{ name: string }>('SELECT name FROM item WHERE id = ? AND deleted_at IS NULL', [itemId]);
    if (!it) throw new WarrantyError('Gegenstand nicht gefunden');
    return it.name;
  }

  private checkCommon(i: { manualEnd?: string | null; manualNote?: string | null }) {
    if (i.manualEnd && !DATE.test(i.manualEnd)) throw new WarrantyError('Datum ungültig');
    if (i.manualEnd && !clean(i.manualNote)) throw new WarrantyError('Bitte angeben, woher das korrigierte Datum stammt');
  }
  private guaranteeCols(i: GuaranteeInput): Record<string, SqlValue> {
    if (!DATE.test(i.startDate)) throw new WarrantyError('Beginn fehlt oder ist ungültig');
    if (!Number.isInteger(i.months) || i.months < 1 || i.months > 600) throw new WarrantyError('Dauer bitte in Monaten (1 bis 600)');
    if (i.registeredOn && !DATE.test(i.registeredOn)) throw new WarrantyError('Datum ungültig');
    if (i.cost && i.cost.minor < 0n) throw new WarrantyError('Kosten dürfen nicht negativ sein');
    this.checkCommon(i);
    return {
      kind: i.kind ?? 'hersteller', provider: clean(i.provider), start_date: i.startDate, months: i.months, manual_end: i.manualEnd || null, manual_note: i.manualEnd ? clean(i.manualNote) : null,
      conditions: clean(i.conditions), registration_required: i.registrationRequired ? 1 : 0, registered_on: i.registeredOn || null, cost_minor: i.cost ? toDb(i.cost) : null, notes: clean(i.notes),
    };
  }
  private statutoryCols(i: StatutoryInput): Record<string, SqlValue> {
    if (!DATE.test(i.handoverDate)) throw new WarrantyError('Übergabedatum fehlt oder ist ungültig');
    const months = i.months ?? 24;
    if (months !== 12 && months !== 24) throw new WarrantyError('Gewährleistung: 24 Monate oder bei gebrauchter Ware 12 Monate');
    if (months === 12 && !i.isUsed) throw new WarrantyError('Eine Verkürzung auf 1 Jahr ist nur bei gebrauchter Ware zulässig');
    this.checkCommon(i);
    return { seller: clean(i.seller), handover_date: i.handoverDate, months, is_used: i.isUsed ? 1 : 0, manual_end: i.manualEnd || null, manual_note: i.manualEnd ? clean(i.manualNote) : null, notes: clean(i.notes) };
  }

  async createGuarantee(itemId: string, i: GuaranteeInput): Promise<string> {
    const cols = this.guaranteeCols(i);
    const id = await this.store.create('war_guarantee', { item_id: itemId, label: await this.itemName(itemId), ...cols });
    await this.syncDeadline('war_guarantee', id);
    return id;
  }
  async updateGuarantee(id: string, i: GuaranteeInput, version?: number) {
    const row = await this.guaranteeRow(id);
    await this.store.update('war_guarantee', id, { ...this.guaranteeCols(i), label: await this.itemName(row.item_id) }, version);
    await this.syncDeadline('war_guarantee', id);
  }
  async markRegistered(id: string, date: string) {
    if (!DATE.test(date)) throw new WarrantyError('Datum ungültig');
    await this.store.update('war_guarantee', id, { registered_on: date });
  }
  async deleteGuarantee(id: string) {
    await this.store.softDelete('war_guarantee', id);
    await this.syncDeadline('war_guarantee', id);
  }

  async createStatutory(itemId: string, i: StatutoryInput): Promise<string> {
    const cols = this.statutoryCols(i);
    const id = await this.store.create('war_statutory', { item_id: itemId, label: await this.itemName(itemId), ...cols });
    await this.syncDeadline('war_statutory', id);
    return id;
  }
  async updateStatutory(id: string, i: StatutoryInput, version?: number) {
    const row = await this.statutoryRow(id);
    await this.store.update('war_statutory', id, { ...this.statutoryCols(i), label: await this.itemName(row.item_id) }, version);
    await this.syncDeadline('war_statutory', id);
  }
  async deleteStatutory(id: string) {
    await this.store.softDelete('war_statutory', id);
    await this.syncDeadline('war_statutory', id);
  }

  /**
   * Gewährleistung aus den Kaufdaten des Gegenstands: Übergabe = Lieferdatum, sonst Kaufdatum; Verkäufer = Händler.
   * Liefert null, wenn das Datum fehlt oder schon eine Gewährleistung eingetragen ist.
   */
  async statutoryFromItem(itemId: string): Promise<string | null> {
    const [it] = await this.db.query<{ received_on: string | null; purchase_date: string | null; seller: string | null }>('SELECT received_on, purchase_date, seller FROM item WHERE id = ? AND deleted_at IS NULL', [itemId]);
    if (!it) throw new WarrantyError('Gegenstand nicht gefunden');
    const date = it.received_on ?? it.purchase_date;
    if (!date) return null;
    const [has] = await this.db.query<{ id: string }>('SELECT id FROM war_statutory WHERE item_id = ? AND deleted_at IS NULL', [itemId]);
    if (has) return null;
    return this.createStatutory(itemId, { seller: it.seller, handoverDate: date });
  }

  private async guaranteeRow(id: string): Promise<GuaranteeRow> {
    const [r] = await this.db.query<GuaranteeRow>('SELECT * FROM war_guarantee WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new WarrantyError('Garantie nicht gefunden');
    return r;
  }
  private async statutoryRow(id: string): Promise<StatutoryRow> {
    const [r] = await this.db.query<StatutoryRow>('SELECT * FROM war_statutory WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new WarrantyError('Gewährleistung nicht gefunden');
    return r;
  }

  async forItem(itemId: string, today: string): Promise<{ guarantees: Guarantee[]; statutory: Statutory[] }> {
    const g = await this.db.query<GuaranteeRow>('SELECT * FROM war_guarantee WHERE item_id = ? AND deleted_at IS NULL ORDER BY start_date', [itemId]);
    const s = await this.db.query<StatutoryRow>('SELECT * FROM war_statutory WHERE item_id = ? AND deleted_at IS NULL ORDER BY handover_date', [itemId]);
    return { guarantees: g.map((r) => enrichGuarantee(r, today)), statutory: s.map((r) => enrichStatutory(r, today)) };
  }

  async coverage(id: string, today: string): Promise<Coverage> {
    const [g] = await this.db.query<GuaranteeRow>('SELECT * FROM war_guarantee WHERE id = ? AND deleted_at IS NULL', [id]);
    if (g) return enrichGuarantee(g, today);
    return enrichStatutory(await this.statutoryRow(id), today);
  }

  /** Alle Garantien und Gewährleistungen vorhandener Gegenstände, nach Ende sortiert. */
  async list(today: string): Promise<(Coverage & { itemName: string })[]> {
    const g = await this.db.query<GuaranteeRow & { item_name: string }>(`SELECT w.*, i.name AS item_name FROM war_guarantee w JOIN item i ON i.id = w.item_id
      WHERE w.deleted_at IS NULL AND i.deleted_at IS NULL AND i.status IN ('aktiv', 'geplant')`);
    const s = await this.db.query<StatutoryRow & { item_name: string }>(`SELECT w.*, i.name AS item_name FROM war_statutory w JOIN item i ON i.id = w.item_id
      WHERE w.deleted_at IS NULL AND i.deleted_at IS NULL AND i.status IN ('aktiv', 'geplant')`);
    const out = [...g.map((r) => ({ ...enrichGuarantee(r, today), itemName: r.item_name })), ...s.map((r) => ({ ...enrichStatutory(r, today), itemName: r.item_name }))];
    return out.sort((a, b) => a.end.localeCompare(b.end) || a.itemName.localeCompare(b.itemName));
  }

  /**
   * Nach Änderung eines Gegenstands (Umbenennen, Verkauf, Entsorgung, Papierkorb, Wiederherstellen): Bezeichnungen und Fristen nachziehen.
   * Verkaufte, entsorgte oder gelöschte Gegenstände haben keine Fristen mehr im Kalender; die Einträge selbst bleiben erhalten.
   */
  async itemChanged(itemId: string) {
    const [it] = await this.db.query<{ name: string }>('SELECT name FROM item WHERE id = ?', [itemId]);
    for (const table of ['war_guarantee', 'war_statutory'] as const) {
      for (const r of await this.db.query<{ id: string; label: string }>(`SELECT id, label FROM ${table} WHERE item_id = ? AND deleted_at IS NULL`, [itemId])) {
        if (it && r.label !== it.name) await this.store.update(table, r.id, { label: it.name });
        await this.syncDeadline(table, r.id);
      }
    }
  }

  /** Kern-Frist („garantie“ bzw. „gewaehrleistung“) mit Herleitung; entfällt mit dem Eintrag. */
  async syncDeadline(table: 'war_guarantee' | 'war_statutory', id: string) {
    const kind = table === 'war_guarantee' ? 'garantie' : 'gewaehrleistung';
    const existing = await this.db.query<{ id: string; date: string; basis: string; is_manual_override: number }>(
      "SELECT id, date, basis, is_manual_override FROM deadline WHERE source_module = 'home.warranty' AND source_id = ? AND kind = ? AND deleted_at IS NULL", [id, kind]);
    const [row] = await this.db.query<GuaranteeRow & StatutoryRow>(`SELECT w.* FROM ${table} w JOIN item i ON i.id = w.item_id
      WHERE w.id = ? AND w.deleted_at IS NULL AND i.deleted_at IS NULL AND i.status IN ('aktiv', 'geplant')`, [id]);
    if (!row) {
      for (const e of existing) await this.store.softDelete('deadline', e.id);
      return;
    }
    const c = table === 'war_guarantee' ? enrichGuarantee(row, '0000-01-01') : enrichStatutory(row, '0000-01-01');
    const fields = { kind, date: c.end, basis: c.steps.join('\n'), is_manual_override: row.manual_end ? 1 : 0, reminder_offsets: JSON.stringify([30, 7]), source_module: 'home.warranty', source_id: id };
    if (existing[0]) {
      if (existing[0].date !== fields.date || existing[0].basis !== fields.basis || existing[0].is_manual_override !== fields.is_manual_override) await this.store.update('deadline', existing[0].id, fields);
      for (const e of existing.slice(1)) await this.store.softDelete('deadline', e.id);
    } else await this.store.create('deadline', fields);
  }
}
