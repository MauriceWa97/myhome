import type { SqlDatabase, SqlValue } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { addQty, fmtQty, parseQty, toMilli } from '../../core/quantity';
import type { Pantry, ProductView } from '../pantry/pantry';

/**
 * Wäsche (Modul 15). Waschprogramme mit Temperatur, Schleudern, Dauer und Dosierung; Waschgänge mit Status
 * (läuft → trocknet → erledigt). Waschmittel und Weichspüler sind Vorräte-Produkte der Kategorie „Waschmittel“;
 * beim Start wird die Dosierung über die Vorräte-API abgebucht. Keine Gerätesteuerung (Smart Home erst Phase 9).
 */

export class LaundryError extends Error {}
export const DETERGENT_CATEGORY = 'Waschmittel';
export type RunStatus = 'laeuft' | 'trocknet' | 'erledigt';
export type Drying = 'leine' | 'trockner' | 'keins';
export const DRYING_LABEL: Record<Drying, string> = { leine: 'Wäscheständer/Leine', trockner: 'Trockner', keins: 'nicht nötig' };
export const STATUS_LABEL: Record<RunStatus, string> = { laeuft: 'läuft', trocknet: 'trocknet', erledigt: 'erledigt' };

/** Übliche Programme als Startpunkt (Herstellerangaben der eigenen Maschine gehen vor). */
export const DEFAULT_PROGRAMS: { name: string; temperature: number; spin: number; minutes: number; notes: string }[] = [
  { name: 'Buntwäsche', temperature: 40, spin: 1200, minutes: 120, notes: 'Colorwaschmittel, dunkle Sachen auf links' },
  { name: 'Kochwäsche', temperature: 60, spin: 1400, minutes: 150, notes: 'Vollwaschmittel; Handtücher, Bettwäsche, Unterwäsche' },
  { name: 'Feinwäsche', temperature: 30, spin: 800, minutes: 60, notes: 'Feinwaschmittel, Trommel nur halb füllen' },
  { name: 'Wolle/Handwäsche', temperature: 20, spin: 600, minutes: 40, notes: 'Wollwaschmittel, nicht in den Trockner' },
  { name: 'Kurzprogramm', temperature: 30, spin: 1000, minutes: 30, notes: 'Für leicht verschmutzte Wäsche, halbe Dosierung' },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;

interface ProgramRow {
  id: string; name: string; temperature: number | null; spin: number | null; minutes: number | null; detergent_id: string | null; dose: string | null;
  softener_id: string | null; softener_dose: string | null; favorite: number; notes: string | null; version: number;
}
export interface Supply { id: string; name: string; unit: string; dose: string; total: string; runsLeft: number; belowMin: boolean }
export interface Program extends ProgramRow { summary: string; detergent: Supply | null; softener: Supply | null; runs: number }
export interface ProgramInput { name: string; temperature?: number | null; spin?: number | null; minutes?: number | null; detergentId?: string | null; dose?: string | null; softenerId?: string | null; softenerDose?: string | null; notes?: string | null }
export interface Run {
  id: string; program_id: string | null; title: string; date: string; started_at: string; ends_at: string | null; status: RunStatus; drying: Drying | null;
  load: string | null; detergent: string | null; used: string | null; missing: string | null; done_on: string | null; note: string | null; version: number;
}

export function programSummary(p: Pick<ProgramRow, 'temperature' | 'spin' | 'minutes'>): string {
  return [p.temperature == null ? null : p.temperature === 0 ? 'kalt' : `${p.temperature} °C`, p.spin ? `${p.spin} U/min` : null, p.minutes ? `${p.minutes} Min.` : null].filter(Boolean).join(' · ');
}
/** Wie viele Waschgänge reicht der Bestand noch (abgerundet). */
export function runsLeft(total: string, dose: string): number {
  const d = toMilli(dose);
  return d > 0n ? Number(toMilli(total) / d) : 0;
}

export class Laundry {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore, private readonly pantry: Pantry | null) {}

  private async checkProgram(i: ProgramInput): Promise<Omit<ProgramRow, 'id' | 'favorite' | 'version'>> {
    const name = clean(i.name);
    if (!name) throw new LaundryError('Wie heißt das Programm?');
    const int = (v: number | null | undefined, min: number, max: number, msg: string) => {
      if (v == null) return null;
      if (!Number.isInteger(v) || v < min || v > max) throw new LaundryError(msg);
      return v;
    };
    const temperature = int(i.temperature, 0, 95, 'Temperatur bitte von 0 bis 95 °C');
    const spin = int(i.spin, 0, 2000, 'Schleudern bitte von 0 bis 2000 U/min');
    const minutes = int(i.minutes, 1, 600, 'Dauer bitte in ganzen Minuten (1 bis 600)');
    const supply = async (id: string | null | undefined, dose: string | null | undefined, what: string): Promise<[string | null, string | null]> => {
      if (!id) return [null, null];
      if (!this.pantry) throw new LaundryError('Waschmittel gibt es nur mit dem Modul „Vorräte“');
      await this.pantry.product(id);
      const q = parseQty(dose);
      if (!q || toMilli(q) <= 0n) throw new LaundryError(`Bitte die Menge ${what} je Waschgang angeben`);
      return [id, q];
    };
    const [detergent_id, d] = await supply(i.detergentId, i.dose, 'Waschmittel');
    const [softener_id, s] = await supply(i.softenerId, i.softenerDose, 'Weichspüler');
    return { name, temperature, spin, minutes, detergent_id, dose: d, softener_id, softener_dose: s, notes: clean(i.notes) };
  }

  async createProgram(i: ProgramInput): Promise<string> {
    return this.store.create('lau_program', { ...(await this.checkProgram(i)), favorite: 0 });
  }
  async updateProgram(id: string, i: ProgramInput, version?: number) {
    await this.programRow(id);
    await this.store.update('lau_program', id, await this.checkProgram(i), version);
  }
  async setFavorite(id: string, on: boolean) { await this.programRow(id); await this.store.update('lau_program', id, { favorite: on ? 1 : 0 }); }
  async deleteProgram(id: string) { await this.programRow(id); await this.store.softDelete('lau_program', id); }
  /** Legt die üblichen Programme an, wenn noch keines existiert. */
  async seedDefaults(): Promise<number> {
    const [c] = await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM lau_program WHERE deleted_at IS NULL');
    if (c!.n > 0) return 0;
    for (const p of DEFAULT_PROGRAMS) await this.store.create('lau_program', { ...p, favorite: 0 });
    return DEFAULT_PROGRAMS.length;
  }
  private async programRow(id: string): Promise<ProgramRow> {
    const [p] = await this.db.query<ProgramRow>('SELECT * FROM lau_program WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!p) throw new LaundryError('Programm nicht gefunden');
    return p;
  }
  private supplyOf(products: Map<string, ProductView>, id: string | null, dose: string | null): Supply | null {
    const p = id ? products.get(id) : undefined;
    if (!p || !dose) return null;
    return { id: p.id, name: p.name, unit: p.unit, dose, total: p.total, runsLeft: runsLeft(p.total, dose), belowMin: p.belowMin };
  }
  private async productMap(): Promise<Map<string, ProductView>> {
    return new Map(this.pantry ? (await this.pantry.products()).map((p) => [p.id, p]) : []);
  }
  async programs(): Promise<Program[]> {
    const rows = await this.db.query<ProgramRow & { runs: number }>(`SELECT p.*, (SELECT COUNT(*) FROM lau_run r WHERE r.program_id = p.id AND r.deleted_at IS NULL) AS runs
      FROM lau_program p WHERE p.deleted_at IS NULL ORDER BY p.favorite DESC, runs DESC, p.name`);
    const products = await this.productMap();
    return rows.map((p) => ({ ...p, summary: programSummary(p), detergent: this.supplyOf(products, p.detergent_id, p.dose), softener: this.supplyOf(products, p.softener_id, p.softener_dose) }));
  }
  async program(id: string): Promise<Program> {
    const p = (await this.programs()).find((x) => x.id === id);
    if (!p) throw new LaundryError('Programm nicht gefunden');
    return p;
  }

  /**
   * Waschgang starten. Mit Programm: Endzeit aus der Dauer, Waschmittel und Weichspüler werden aus den Vorräten
   * abgebucht (zuerst was am frühesten abläuft). Fehlt etwas, wird es vermerkt, der Waschgang läuft trotzdem.
   */
  async start(o: { programId?: string | null; title?: string | null; load?: string | null; startedAt: Date; date: string; note?: string | null; skipDetergent?: boolean }): Promise<string> {
    if (!DATE.test(o.date)) throw new LaundryError('Datum ungültig');
    const p = o.programId ? await this.programRow(o.programId) : null;
    const title = clean(o.title) ?? p?.name ?? null;
    if (!title) throw new LaundryError('Bitte ein Programm wählen oder den Waschgang benennen');
    const used: string[] = [], missing: string[] = [], booked: { id: string; qty: string }[] = [];
    if (p && this.pantry && !o.skipDetergent) {
      for (const [id, dose] of [[p.detergent_id, p.dose], [p.softener_id, p.softener_dose]] as [string | null, string | null][]) {
        if (!id || !dose) continue;
        const prod = await this.pantry.product(id).catch(() => null);
        if (!prod) continue;
        const short = await this.pantry.consumeProduct(id, dose, o.date);
        used.push(`${fmtQty(dose)} ${prod.unit} ${prod.name}`);
        booked.push({ id, qty: dose });
        if (short) missing.push(`${fmtQty(short)} ${prod.unit} ${prod.name}`);
      }
    }
    const ends = p?.minutes ? new Date(o.startedAt.getTime() + p.minutes * 60_000).toISOString() : null;
    return this.store.create('lau_run', {
      program_id: p?.id ?? null, title, date: o.date, started_at: o.startedAt.toISOString(), ends_at: ends, status: 'laeuft',
      load: clean(o.load), detergent: used.join(', ') || null, used: booked.length ? JSON.stringify(booked) : null, missing: missing.join(', ') || null, note: clean(o.note),
    });
  }
  /** Aus der Maschine: aufhängen bzw. in den Trockner – oder gleich erledigt, wenn nichts trocknen muss. */
  async unload(id: string, drying: Drying, date: string) {
    if (!DATE.test(date)) throw new LaundryError('Datum ungültig');
    const r = await this.run(id);
    if (r.status !== 'laeuft') throw new LaundryError('Der Waschgang ist schon ausgeräumt');
    await this.store.update('lau_run', id, drying === 'keins' ? { drying, status: 'erledigt', done_on: date } : { drying, status: 'trocknet' });
  }
  async finish(id: string, date: string) {
    if (!DATE.test(date)) throw new LaundryError('Datum ungültig');
    const r = await this.run(id);
    if (r.status === 'erledigt') return;
    await this.store.update('lau_run', id, { status: 'erledigt', done_on: date, drying: r.drying ?? 'keins' });
  }
  async updateRun(id: string, o: { load?: string | null; note?: string | null }, version?: number) {
    await this.run(id);
    await this.store.update('lau_run', id, { load: clean(o.load), note: clean(o.note) }, version);
  }
  async deleteRun(id: string) { await this.run(id); await this.store.softDelete('lau_run', id); }
  async run(id: string): Promise<Run> {
    const [r] = await this.db.query<Run>('SELECT * FROM lau_run WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new LaundryError('Waschgang nicht gefunden');
    return r;
  }
  /** Laufende und trocknende Waschgänge, älteste zuerst. */
  async open(): Promise<Run[]> {
    return this.db.query<Run>(`SELECT * FROM lau_run WHERE deleted_at IS NULL AND status != 'erledigt' ORDER BY started_at`);
  }
  async runs(f: { from?: string; to?: string; limit?: number } = {}): Promise<Run[]> {
    const where = ['deleted_at IS NULL'];
    const params: SqlValue[] = [];
    if (f.from) { where.push('date >= ?'); params.push(f.from); }
    if (f.to) { where.push('date <= ?'); params.push(f.to); }
    params.push(f.limit ?? 100);
    return this.db.query<Run>(`SELECT * FROM lau_run WHERE ${where.join(' AND ')} ORDER BY date DESC, started_at DESC LIMIT ?`, params);
  }
  /** Auswertung: Waschgänge je Programm und tatsächlich abgebuchtes Waschmittel im Zeitraum. */
  async stats(from: string, to: string): Promise<{ runs: number; byProgram: { title: string; n: number }[]; used: { name: string; unit: string; quantity: string }[] }> {
    const rows = await this.db.query<{ title: string; used: string | null }>('SELECT title, used FROM lau_run WHERE deleted_at IS NULL AND date BETWEEN ? AND ?', [from, to]);
    const by = new Map<string, number>();
    const sum = new Map<string, string>();
    for (const r of rows) {
      by.set(r.title, (by.get(r.title) ?? 0) + 1);
      for (const u of (r.used ? JSON.parse(r.used) : []) as { id: string; qty: string }[]) sum.set(u.id, sum.has(u.id) ? addQty(sum.get(u.id)!, u.qty) : u.qty);
    }
    const used: { name: string; unit: string; quantity: string }[] = [];
    for (const [id, quantity] of sum) {
      const p = this.pantry ? await this.pantry.product(id).catch(() => null) : null;
      used.push({ name: p?.name ?? 'gelöschtes Produkt', unit: p?.unit ?? '', quantity });
    }
    return { runs: rows.length, byProgram: [...by].map(([title, n]) => ({ title, n })).sort((a, b) => b.n - a.n || a.title.localeCompare(b.title)), used };
  }
  /** Waschmittel aus den Vorräten (Kategorie „Waschmittel“). */
  async supplies(): Promise<ProductView[]> {
    if (!this.pantry) return [];
    return (await this.pantry.products()).filter((p) => p.category === DETERGENT_CATEGORY);
  }
}
