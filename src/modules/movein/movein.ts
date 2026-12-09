import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import type { Tasks } from '../../core/tasks';

/**
 * Einzugsplanung (Modul 10): Umzug mit Checkliste (Kern-Aufgaben relativ zum Umzugstag), Übergabeprotokoll
 * mit Zählerständen (Herkunft „manuell“) und Schäden. Wohnungen und Räume sind Kern-Entitäten.
 */

export class MoveError extends Error {}

export type MeterKind = 'strom' | 'gas' | 'wasser-kalt' | 'wasser-warm' | 'heizung' | 'sonstiges';
export const METER_LABEL: Record<MeterKind, string> = { strom: 'Strom', gas: 'Gas', 'wasser-kalt': 'Kaltwasser', 'wasser-warm': 'Warmwasser', heizung: 'Heizung/Wärme', sonstiges: 'Sonstiger Zähler' };
export const METER_UNIT: Record<MeterKind, string> = { strom: 'kWh', gas: 'm³', 'wasser-kalt': 'm³', 'wasser-warm': 'm³', heizung: 'Einheiten', sonstiges: '' };
export type DamageResp = 'vorhanden' | 'mieter' | 'vermieter' | 'offen';
export const DAMAGE_LABEL: Record<DamageResp, string> = { vorhanden: 'bei Einzug vorhanden', mieter: 'beseitigt Mieter', vermieter: 'beseitigt Vermieter', offen: 'strittig/offen' };

/** Umzugs-Checkliste: Tage relativ zum Umzugstag. Rechtlich feste Punkte mit Quelle. */
export const MOVE_CHECKLIST: { offset: number; title: string; note?: string }[] = [
  { offset: -90, title: 'Alte Wohnung kündigen', note: 'Kündigung schriftlich mit Unterschrift; Zugang bis zum 3. Werktag des Monats (§ 573c BGB). Kündigungsrechner unter „Mietwohnung“.' },
  { offset: -60, title: 'Umzugshilfe oder Transporter organisieren' },
  { offset: -45, title: 'Strom, Internet und Verträge umziehen oder kündigen' },
  { offset: -30, title: 'Nachsendeauftrag einrichten' },
  { offset: -21, title: 'Halteverbotszone beantragen (falls nötig)', note: 'Bei der Stadt, oft mindestens 14 Tage Vorlauf.' },
  { offset: -14, title: 'Kartons packen, Sperrmüll anmelden' },
  { offset: -7, title: 'Übergabetermine mit altem und neuem Vermieter vereinbaren' },
  { offset: 0, title: 'Übergabe: Zählerstände, Schlüssel, Schäden mit Fotos festhalten' },
  { offset: 3, title: 'Wohnungsgeberbestätigung vom Vermieter holen', note: 'Brauchst du für die Anmeldung (§ 19 BMG).' },
  { offset: 14, title: 'Beim Bürgeramt anmelden', note: 'Innerhalb von zwei Wochen nach Einzug (§ 17 BMG).' },
  { offset: 14, title: 'Adresse ändern: Bank, Versicherungen, Arbeitgeber, Rundfunkbeitrag, Kfz' },
  { offset: 30, title: 'Kaution der alten Wohnung nachhalten' },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const addDays = (d: string, n: number) => { const x = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)); return x.toISOString().slice(0, 10); };

export interface Project { id: string; title: string; move_date: string; to_residence_id: string | null; from_residence_id: string | null; status: 'planung' | 'abgeschlossen'; notes: string | null; version: number; toName: string | null; fromName: string | null }
export interface Handover { id: string; residence_id: string; kind: 'einzug' | 'auszug'; date: string; participants: string | null; keys: string | null; notes: string | null; signed: number; version: number; residenceName: string }
export interface Meter { id: string; handover_id: string; kind: MeterKind; meter_no: string | null; reading: string; unit: string; origin: 'manuell' | 'gerät' | 'simuliert'; note: string | null }
export interface Damage { id: string; handover_id: string; room_id: string | null; description: string; responsible: DamageResp; fixed: number; roomName: string | null }

/** Zählerstand als Dezimaltext (Komma oder Punkt), nie als Gleitkommazahl gespeichert. */
export function normalizeReading(s: string): string {
  const v = s.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!/^\d{1,12}(\.\d{1,4})?$/.test(v)) throw new MoveError('Zählerstand bitte als Zahl, z. B. 12345,6');
  return v;
}

export class Movein {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore, private readonly tasks: Tasks) {}

  private async residence(id: string | null | undefined) {
    if (!id) return;
    const [r] = await this.db.query<{ id: string }>('SELECT id FROM residence WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new MoveError('Wohnung nicht gefunden');
  }

  // ---------- Umzug ----------
  async createProject(i: { title: string; moveDate: string; toResidenceId?: string | null; fromResidenceId?: string | null; notes?: string | null }, opts: { checklist?: boolean; today?: string } = {}): Promise<string> {
    if (!clean(i.title)) throw new MoveError('Bezeichnung fehlt');
    if (!DATE.test(i.moveDate)) throw new MoveError('Umzugstag fehlt oder ist ungültig');
    await this.residence(i.toResidenceId);
    await this.residence(i.fromResidenceId);
    const id = await this.store.create('mov_project', { title: clean(i.title), move_date: i.moveDate, to_residence_id: i.toResidenceId || null, from_residence_id: i.fromResidenceId || null, notes: clean(i.notes) });
    if (opts.checklist !== false) await this.addChecklist(id, opts.today);
    return id;
  }
  async updateProject(id: string, i: { title: string; moveDate: string; toResidenceId?: string | null; fromResidenceId?: string | null; notes?: string | null }, version?: number) {
    if (!clean(i.title)) throw new MoveError('Bezeichnung fehlt');
    if (!DATE.test(i.moveDate)) throw new MoveError('Umzugstag fehlt oder ist ungültig');
    const p = await this.project(id);
    await this.residence(i.toResidenceId);
    await this.residence(i.fromResidenceId);
    await this.store.update('mov_project', id, { title: clean(i.title), move_date: i.moveDate, to_residence_id: i.toResidenceId || null, from_residence_id: i.fromResidenceId || null, notes: clean(i.notes) }, version);
    // Offene Checklistenpunkte mit dem Umzugstag verschieben
    if (p.move_date !== i.moveDate) {
      const shift = Math.round((Date.parse(i.moveDate) - Date.parse(p.move_date)) / 86_400_000);
      for (const t of await this.checklist(id)) {
        if (t.status === 'offen' && t.due_date) await this.store.update('task', t.id, { due_date: addDays(t.due_date, shift) });
      }
    }
  }
  async finishProject(id: string, done: boolean) {
    await this.store.update('mov_project', id, { status: done ? 'abgeschlossen' : 'planung' });
  }
  async deleteProject(id: string) {
    for (const t of await this.checklist(id)) if (t.status === 'offen') await this.tasks.delete(t.id);
    await this.store.softDelete('mov_project', id);
  }

  /** Checkliste als Aufgaben; vergangene Termine werden auf heute gelegt. */
  async addChecklist(projectId: string, today?: string): Promise<number> {
    const p = await this.project(projectId);
    const existing = new Set((await this.checklist(projectId)).map((t) => t.title));
    let n = 0;
    for (const c of MOVE_CHECKLIST) {
      if (existing.has(c.title)) continue;
      let due = addDays(p.move_date, c.offset);
      if (today && due < today && c.offset < 0) due = today;
      await this.tasks.create({ title: c.title, dueDate: due, category: 'Umzug', notes: c.note ?? null, priority: c.offset === 14 && c.title.startsWith('Beim Bürgeramt') ? 1 : 2 }, { sourceModule: 'home.movein', linkTo: { type: 'mov_project', id: projectId } });
      n++;
    }
    return n;
  }
  async checklist(projectId: string): Promise<{ id: string; title: string; due_date: string | null; status: 'offen' | 'erledigt'; notes: string | null; priority: number }[]> {
    return this.db.query(`SELECT t.id, t.title, t.due_date, t.status, t.notes, t.priority FROM link l JOIN task t ON t.id = l.from_id
      WHERE l.from_type = 'task' AND l.to_type = 'mov_project' AND l.to_id = ? AND t.deleted_at IS NULL ORDER BY t.due_date IS NULL, t.due_date, t.created_at`, [projectId]);
  }

  async projects(): Promise<Project[]> {
    const rows = await this.db.query<Omit<Project, 'toName' | 'fromName'> & { to_name: string | null; from_name: string | null }>(`SELECT p.*, a.name AS to_name, b.name AS from_name FROM mov_project p
      LEFT JOIN residence a ON a.id = p.to_residence_id LEFT JOIN residence b ON b.id = p.from_residence_id WHERE p.deleted_at IS NULL ORDER BY p.status = 'abgeschlossen', p.move_date DESC`);
    return rows.map(({ to_name, from_name, ...r }) => ({ ...r, toName: to_name, fromName: from_name }));
  }
  async project(id: string): Promise<Project> {
    const p = (await this.projects()).find((x) => x.id === id);
    if (!p) throw new MoveError('Umzug nicht gefunden');
    return p;
  }

  // ---------- Übergabeprotokoll ----------
  async createHandover(i: { residenceId: string; kind: 'einzug' | 'auszug'; date: string; participants?: string | null; keys?: string | null; notes?: string | null }): Promise<string> {
    if (!DATE.test(i.date)) throw new MoveError('Datum ungültig');
    await this.residence(i.residenceId);
    return this.store.create('mov_handover', { residence_id: i.residenceId, kind: i.kind, date: i.date, participants: clean(i.participants), keys: clean(i.keys), notes: clean(i.notes) });
  }
  async updateHandover(id: string, i: { residenceId: string; kind: 'einzug' | 'auszug'; date: string; participants?: string | null; keys?: string | null; notes?: string | null; signed?: boolean }, version?: number) {
    if (!DATE.test(i.date)) throw new MoveError('Datum ungültig');
    await this.residence(i.residenceId);
    await this.store.update('mov_handover', id, { residence_id: i.residenceId, kind: i.kind, date: i.date, participants: clean(i.participants), keys: clean(i.keys), notes: clean(i.notes), signed: i.signed ? 1 : 0 }, version);
  }
  async deleteHandover(id: string) {
    for (const t of ['mov_meter', 'mov_damage']) for (const r of await this.db.query<{ id: string }>(`SELECT id FROM ${t} WHERE handover_id = ? AND deleted_at IS NULL`, [id])) await this.store.softDelete(t, r.id);
    await this.store.softDelete('mov_handover', id);
  }
  async handovers(): Promise<Handover[]> {
    const rows = await this.db.query<Omit<Handover, 'residenceName'> & { residence_name: string }>(`SELECT h.*, r.name AS residence_name FROM mov_handover h JOIN residence r ON r.id = h.residence_id
      WHERE h.deleted_at IS NULL ORDER BY h.date DESC`);
    return rows.map(({ residence_name, ...r }) => ({ ...r, residenceName: residence_name }));
  }
  async handover(id: string): Promise<Handover> {
    const h = (await this.handovers()).find((x) => x.id === id);
    if (!h) throw new MoveError('Protokoll nicht gefunden');
    return h;
  }

  async addMeter(handoverId: string, i: { kind: MeterKind; meterNo?: string | null; reading: string; unit?: string | null; note?: string | null }): Promise<string> {
    await this.handover(handoverId);
    const reading = normalizeReading(i.reading);
    return this.store.create('mov_meter', { handover_id: handoverId, kind: i.kind, meter_no: clean(i.meterNo), reading, unit: clean(i.unit) ?? METER_UNIT[i.kind], origin: 'manuell', note: clean(i.note) });
  }
  async deleteMeter(id: string) { await this.store.softDelete('mov_meter', id); }
  async meters(handoverId: string): Promise<Meter[]> {
    return this.db.query<Meter>('SELECT * FROM mov_meter WHERE handover_id = ? AND deleted_at IS NULL ORDER BY kind, created_at', [handoverId]);
  }

  /** Verbrauch zwischen Einzug und Auszug derselben Wohnung je Zählernummer (Dezimalrechnung in Zehntausendsteln). */
  async consumption(residenceId: string): Promise<{ kind: MeterKind; meterNo: string | null; from: string; to: string; used: string; unit: string }[]> {
    const hs = (await this.handovers()).filter((h) => h.residence_id === residenceId);
    const ein = hs.find((h) => h.kind === 'einzug'), aus = hs.find((h) => h.kind === 'auszug');
    if (!ein || !aus) return [];
    const a = await this.meters(ein.id), b = await this.meters(aus.id);
    const scaled = (s: string) => { const [i, f = ''] = s.split('.'); return BigInt(i!) * 10000n + BigInt((f + '0000').slice(0, 4)); };
    const out = [];
    for (const m of a) {
      const n = b.find((x) => x.kind === m.kind && (x.meter_no ?? '') === (m.meter_no ?? ''));
      if (!n) continue;
      const d = scaled(n.reading) - scaled(m.reading);
      const sign = d < 0n ? '-' : '';
      const abs = d < 0n ? -d : d;
      const frac = String(abs % 10000n).padStart(4, '0').replace(/0+$/, '');
      out.push({ kind: m.kind, meterNo: m.meter_no, from: m.reading, to: n.reading, used: `${sign}${abs / 10000n}${frac ? `.${frac}` : ''}`, unit: m.unit });
    }
    return out;
  }

  async addDamage(handoverId: string, i: { roomId?: string | null; description: string; responsible?: DamageResp }): Promise<string> {
    await this.handover(handoverId);
    if (!clean(i.description)) throw new MoveError('Bitte den Schaden beschreiben');
    return this.store.create('mov_damage', { handover_id: handoverId, room_id: i.roomId || null, description: clean(i.description), responsible: i.responsible ?? 'vorhanden' });
  }
  async setDamageFixed(id: string, fixed: boolean) { await this.store.update('mov_damage', id, { fixed: fixed ? 1 : 0 }); }
  async deleteDamage(id: string) { await this.store.softDelete('mov_damage', id); }
  async damages(handoverId: string): Promise<Damage[]> {
    const rows = await this.db.query<Omit<Damage, 'roomName'> & { room_name: string | null }>(`SELECT d.*, r.name AS room_name FROM mov_damage d LEFT JOIN room r ON r.id = d.room_id
      WHERE d.handover_id = ? AND d.deleted_at IS NULL ORDER BY r.name, d.created_at`, [handoverId]);
    return rows.map(({ room_name, ...r }) => ({ ...r, roomName: room_name }));
  }
}

