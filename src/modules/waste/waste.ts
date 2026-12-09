import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { buildIcs, type IcsEntry } from '../../core/ics';
import { guessType, parseIcsEvents } from './ics';

/** Abfallkalender (Modul 19): Abfallarten mit Rhythmus, Einzeltermine, Ausfälle, Import der Kommune (Datei, lokal gelesen). */

export class WasteError extends Error {}

export const WASTE_COLORS: Record<string, { label: string; css: string }> = {
  grau: { label: 'Grau', css: '#8e8e93' }, braun: { label: 'Braun', css: '#a2845e' }, blau: { label: 'Blau', css: '#0a84ff' },
  gelb: { label: 'Gelb', css: '#ffd60a' }, gruen: { label: 'Grün', css: '#30d158' }, rot: { label: 'Rot', css: '#ff453a' }, lila: { label: 'Lila', css: '#bf5af2' },
};

export interface WasteType { id: string; name: string; color: string; rule_start: string | null; rule_weeks: number | null; rule_until: string | null; remind: number; notes: string | null; version: number }
export interface Pickup { date: string; typeId: string; typeName: string; color: string; origin: 'regel' | 'manuell' | 'import'; pickupId: string | null; note: string | null }
export interface TypeInput { name: string; color?: string; ruleStart?: string | null; ruleWeeks?: number | null; ruleUntil?: string | null; remind?: boolean; notes?: string | null }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
function addDays(s: string, n: number) {
  const t = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + n));
  return t.toISOString().slice(0, 10);
}

export class Waste {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore) {}

  private check(i: TypeInput) {
    if (!clean(i.name)) throw new WasteError('Name fehlt');
    if (i.color && !(i.color in WASTE_COLORS)) throw new WasteError('Farbe ungültig');
    if (i.ruleWeeks != null || i.ruleStart) {
      if (!i.ruleStart || !DATE.test(i.ruleStart)) throw new WasteError('Für den Rhythmus fehlt der erste Abfuhrtag');
      if (!Number.isInteger(i.ruleWeeks) || i.ruleWeeks! < 1 || i.ruleWeeks! > 52) throw new WasteError('Rhythmus: alle 1 bis 52 Wochen');
    }
    if (i.ruleUntil && (!DATE.test(i.ruleUntil) || (i.ruleStart && i.ruleUntil < i.ruleStart))) throw new WasteError('„Bis“ ungültig');
  }

  async createType(i: TypeInput): Promise<string> {
    this.check(i);
    return this.store.create('waste_type', this.cols(i));
  }
  async updateType(id: string, i: TypeInput, version?: number) {
    this.check(i);
    await this.store.update('waste_type', id, this.cols(i), version);
  }
  private cols(i: TypeInput) {
    const rule = i.ruleWeeks != null && !!i.ruleStart;
    return { name: clean(i.name), color: i.color ?? 'grau', rule_start: rule ? i.ruleStart! : null, rule_weeks: rule ? i.ruleWeeks! : null, rule_until: rule ? i.ruleUntil || null : null, remind: i.remind === false ? 0 : 1, notes: clean(i.notes) };
  }
  /** Löscht die Abfallart samt Einzelterminen (Papierkorb). */
  async deleteType(id: string) {
    for (const p of await this.db.query<{ id: string }>('SELECT id FROM waste_pickup WHERE type_id = ? AND deleted_at IS NULL', [id])) await this.store.softDelete('waste_pickup', p.id);
    await this.store.softDelete('waste_type', id);
  }

  async types(): Promise<WasteType[]> {
    return this.db.query<WasteType>('SELECT * FROM waste_type WHERE deleted_at IS NULL ORDER BY name');
  }

  async addPickup(typeId: string, date: string, note?: string | null): Promise<string> {
    if (!DATE.test(date)) throw new WasteError('Datum ungültig');
    if (!(await this.types()).some((t) => t.id === typeId)) throw new WasteError('Abfallart nicht gefunden');
    return this.store.create('waste_pickup', { type_id: typeId, date, origin: 'manuell', note: clean(note) });
  }

  /** Termin entfällt. Bei Rhythmus-Terminen wird ein Ausfall gespeichert, Einzeltermine kommen in den Papierkorb. */
  async cancel(p: Pickup, note?: string | null) {
    if (p.pickupId) await this.store.softDelete('waste_pickup', p.pickupId);
    else await this.store.create('waste_pickup', { type_id: p.typeId, date: p.date, origin: 'ausfall', note: clean(note) });
  }

  /** Termin verschieben (z. B. Feiertag): alter Termin entfällt, neuer Einzeltermin. */
  async move(p: Pickup, newDate: string, note?: string | null) {
    if (!DATE.test(newDate)) throw new WasteError('Datum ungültig');
    await this.cancel(p, note ?? `verschoben auf ${newDate.split('-').reverse().join('.')}`);
    await this.addPickup(p.typeId, newDate, note ?? 'verschoben');
  }

  /** Alle Abfuhrtermine im Zeitraum [from, to], nach Datum und Art sortiert. */
  async pickups(from: string, to: string): Promise<Pickup[]> {
    const types = await this.types();
    const rows = await this.db.query<{ id: string; type_id: string; date: string; origin: string; note: string | null }>(
      'SELECT id, type_id, date, origin, note FROM waste_pickup WHERE deleted_at IS NULL AND date >= ? AND date <= ?', [from, to]);
    const cancelled = new Set(rows.filter((r) => r.origin === 'ausfall').map((r) => `${r.type_id}|${r.date}`));
    const out: Pickup[] = [];
    const seen = new Set<string>();
    for (const t of types) {
      if (t.rule_start && t.rule_weeks) {
        const step = 7 * t.rule_weeks;
        const start = t.rule_start;
        const diff = Math.max(0, Math.floor((Date.parse(from) - Date.parse(start)) / 86_400_000 / step));
        for (let d = addDays(start, diff * step), i = 0; d <= to && i < 1000; d = addDays(d, step), i++) {
          if (t.rule_until && d > t.rule_until) break;
          if (d < from || cancelled.has(`${t.id}|${d}`)) continue;
          seen.add(`${t.id}|${d}`);
          out.push({ date: d, typeId: t.id, typeName: t.name, color: t.color, origin: 'regel', pickupId: null, note: null });
        }
      }
    }
    const byId = new Map(types.map((t) => [t.id, t]));
    for (const r of rows) {
      const t = byId.get(r.type_id);
      if (!t || r.origin === 'ausfall' || seen.has(`${r.type_id}|${r.date}`)) continue;
      seen.add(`${r.type_id}|${r.date}`);
      out.push({ date: r.date, typeId: t.id, typeName: t.name, color: t.color, origin: r.origin as 'manuell' | 'import', pickupId: r.id, note: r.note });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.typeName.localeCompare(b.typeName));
  }

  /** Vorschau eines ICS-Imports: erkannte Bezeichnungen mit vorgeschlagener Abfallart. */
  previewImport(text: string, today: string) {
    const events = parseIcsEvents(text).filter((e) => e.date >= today);
    const groups = new Map<string, { summary: string; count: number; first: string; guess: { name: string; color: string } }>();
    for (const e of events) {
      const g = groups.get(e.summary) ?? { summary: e.summary, count: 0, first: e.date, guess: guessType(e.summary) };
      g.count++; if (e.date < g.first) g.first = e.date;
      groups.set(e.summary, g);
    }
    return { events, groups: [...groups.values()].sort((a, b) => b.count - a.count) };
  }

  /**
   * Import: ordnet jede Bezeichnung einer Abfallart zu (vorhandene ID oder neuer Name; `null` = überspringen).
   * Zukünftige, früher importierte Termine werden ersetzt, damit Änderungen der Kommune ankommen; Vergangenes bleibt.
   */
  async importIcs(text: string, mapping: Record<string, string | { name: string; color: string } | null>, today: string): Promise<{ imported: number; removed: number; createdTypes: number }> {
    const { events } = this.previewImport(text, today);
    const types = await this.types();
    const resolved = new Map<string, string>();
    let createdTypes = 0;
    for (const [summary, target] of Object.entries(mapping)) {
      if (!target) continue;
      if (typeof target === 'string') {
        if (!types.some((t) => t.id === target)) throw new WasteError('Abfallart nicht gefunden');
        resolved.set(summary, target);
      } else {
        const existing = types.find((t) => t.name.toLowerCase() === target.name.trim().toLowerCase()) ?? (await this.types()).find((t) => t.name.toLowerCase() === target.name.trim().toLowerCase());
        if (existing) resolved.set(summary, existing.id);
        else { resolved.set(summary, await this.createType({ name: target.name, color: target.color })); createdTypes++; }
      }
    }
    const old = await this.db.query<{ id: string }>("SELECT id FROM waste_pickup WHERE deleted_at IS NULL AND origin = 'import' AND date >= ?", [today]);
    for (const o of old) await this.store.softDelete('waste_pickup', o.id);
    const seen = new Set<string>();
    let imported = 0;
    for (const e of events) {
      const typeId = resolved.get(e.summary);
      if (!typeId || seen.has(`${typeId}|${e.date}`)) continue;
      seen.add(`${typeId}|${e.date}`);
      await this.store.create('waste_pickup', { type_id: typeId, date: e.date, origin: 'import', import_uid: e.uid, note: null });
      imported++;
    }
    return { imported, removed: old.length, createdTypes };
  }

  /** Kalenderdatei mit Erinnerung am Vorabend 19 Uhr (für Arten mit Erinnerung). */
  async pickupsIcs(today: string, until: string, now?: Date): Promise<{ ics: string; count: number }> {
    const types = new Map((await this.types()).map((t) => [t.id, t]));
    const list = await this.pickups(today, until);
    const entries: IcsEntry[] = list.map((p) => ({
      uid: `waste-${p.typeId}-${p.date}@myhome`, date: p.date, summary: `Abfuhr: ${p.typeName}`, description: p.note ?? undefined,
      alarms: types.get(p.typeId)?.remind ? ['-PT5H'] : [],
    }));
    return { ics: buildIcs(entries, { calendarName: 'MyHome Abfuhr', now }), count: entries.length };
  }
}
