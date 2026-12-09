import type { SqlDatabase, SqlValue } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { nextDue, repeatText, type Repeat, type RepeatUnit, type Tasks } from '../../core/tasks';
import type { Pantry, ProductView } from '../pantry/pantry';

/**
 * Reinigung (Modul 14). Putzroutinen je Raum (Kern-Raum) mit Rhythmus; die nächste Fälligkeit ist eine Kern-Aufgabe
 * (Aufgaben, Kalender, Erinnerung). Abhaken in „Aufgaben“ wird übernommen. Reinigungsmittel sind Vorräte-Produkte
 * der Kategorie „Reinigungsmittel“ (Mindestbestand → Einkaufsliste), angebunden nur über die Vorräte-API.
 */

export class CleaningError extends Error {}
export const SUPPLY_CATEGORY = 'Reinigungsmittel';

/** Vorschläge je Raumtyp (Erkennung über den Raumnamen). */
export const ROUTINE_SUGGESTIONS: { match: RegExp; title: string; every: number; unit: RepeatUnit; minutes: number }[] = [
  { match: /bad|wc|toilette|dusch/i, title: 'Toilette und Waschbecken putzen', every: 1, unit: 'wochen', minutes: 15 },
  { match: /bad|dusch/i, title: 'Dusche/Badewanne entkalken', every: 2, unit: 'wochen', minutes: 15 },
  { match: /bad|wc/i, title: 'Handtücher wechseln', every: 1, unit: 'wochen', minutes: 5 },
  { match: /küche|kueche|kochen/i, title: 'Arbeitsflächen und Herd reinigen', every: 3, unit: 'tage', minutes: 10 },
  { match: /küche|kueche/i, title: 'Kühlschrank auswischen', every: 1, unit: 'monate', minutes: 15 },
  { match: /küche|kueche/i, title: 'Mülleimer reinigen', every: 1, unit: 'monate', minutes: 10 },
  { match: /schlaf/i, title: 'Bettwäsche wechseln', every: 2, unit: 'wochen', minutes: 15 },
  { match: /.*/, title: 'Staubsaugen', every: 1, unit: 'wochen', minutes: 15 },
  { match: /.*/, title: 'Wischen', every: 2, unit: 'wochen', minutes: 15 },
  { match: /.*/, title: 'Staub wischen', every: 2, unit: 'wochen', minutes: 10 },
  { match: /.*/, title: 'Fenster putzen', every: 3, unit: 'monate', minutes: 30 },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysBetween = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);

interface RoutineRow {
  id: string; room_id: string | null; title: string; every: number; unit: RepeatUnit; basis: 'erledigt' | 'faellig'; next_due: string; last_done: string | null;
  task_id: string | null; active: number; minutes: number | null; supplies: string | null; instructions: string | null; version: number;
}
export interface Routine extends RoutineRow { roomName: string | null; repeat: Repeat; rhythm: string; overdue: boolean; dueIn: number }
export interface RoutineInput { roomId?: string | null; title: string; every: number; unit: RepeatUnit; basis?: 'erledigt' | 'faellig'; firstDue: string; minutes?: number | null; supplies?: string | null; instructions?: string | null }

export class Cleaning {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore, private readonly tasks: Tasks, private readonly pantry: Pantry | null) {}

  private async roomName(roomId: string | null | undefined): Promise<string | null> {
    if (!roomId) return null;
    const [r] = await this.db.query<{ name: string }>('SELECT name FROM room WHERE id = ? AND deleted_at IS NULL', [roomId]);
    if (!r) throw new CleaningError('Raum nicht gefunden');
    return r.name;
  }
  private check(i: RoutineInput) {
    if (!clean(i.title)) throw new CleaningError('Was soll geputzt werden?');
    if (!Number.isInteger(i.every) || i.every < 1 || i.every > 999) throw new CleaningError('Abstand bitte als ganze Zahl von 1 bis 999');
    if (!['tage', 'wochen', 'monate', 'jahre'].includes(i.unit)) throw new CleaningError('Einheit ungültig');
    if (!DATE.test(i.firstDue)) throw new CleaningError('Bitte das nächste Datum angeben');
    if (i.minutes != null && (!Number.isInteger(i.minutes) || i.minutes < 0 || i.minutes > 1440)) throw new CleaningError('Dauer bitte in ganzen Minuten');
  }
  private async taskFor(r: { id: string; title: string; room_id: string | null; instructions: string | null; supplies: string | null; minutes: number | null }, due: string): Promise<string> {
    const room = await this.roomName(r.room_id).catch(() => null);
    const notes = [r.instructions, r.supplies ? `Mittel: ${r.supplies}` : null, r.minutes ? `ca. ${r.minutes} Min.` : null].filter(Boolean).join('\n') || null;
    return this.tasks.create({ title: `${r.title}${room && !r.title.includes(room) ? ` (${room})` : ''}`, dueDate: due, category: 'Putzen', notes }, { sourceModule: 'household.cleaning', linkTo: { type: 'cln_routine', id: r.id } });
  }
  private async dropTask(taskId: string | null) {
    if (!taskId) return;
    const [t] = await this.db.query<{ status: string }>('SELECT status FROM task WHERE id = ? AND deleted_at IS NULL', [taskId]);
    if (t?.status === 'offen') await this.tasks.delete(taskId);
  }
  private fields(i: RoutineInput) {
    return { room_id: i.roomId || null, title: clean(i.title), every: i.every, unit: i.unit, basis: i.basis ?? 'erledigt', next_due: i.firstDue, minutes: i.minutes ?? null, supplies: clean(i.supplies), instructions: clean(i.instructions) };
  }

  async create(i: RoutineInput): Promise<string> {
    this.check(i);
    await this.roomName(i.roomId);
    const f = this.fields(i);
    const id = await this.store.create('cln_routine', { ...f, active: 1 });
    await this.store.update('cln_routine', id, { task_id: await this.taskFor({ id, ...f, title: f.title! }, i.firstDue) });
    return id;
  }
  async update(id: string, i: RoutineInput, version?: number) {
    this.check(i);
    await this.roomName(i.roomId);
    const cur = await this.row(id);
    const f = this.fields(i);
    await this.store.update('cln_routine', id, f, version);
    await this.dropTask(cur.task_id);
    await this.store.update('cln_routine', id, { task_id: cur.active ? await this.taskFor({ id, ...f, title: f.title! }, i.firstDue) : null });
  }
  async pause(id: string) {
    const r = await this.row(id);
    await this.dropTask(r.task_id);
    await this.store.update('cln_routine', id, { active: 0, task_id: null });
  }
  async resume(id: string, nextDueDate: string) {
    if (!DATE.test(nextDueDate)) throw new CleaningError('Datum ungültig');
    const r = await this.row(id);
    await this.store.update('cln_routine', id, { active: 1, next_due: nextDueDate, task_id: await this.taskFor(r, nextDueDate) });
  }
  async delete(id: string) {
    const r = await this.row(id);
    await this.dropTask(r.task_id);
    await this.store.softDelete('cln_routine', id);
  }

  /** Erledigt: Verlauf, offene Aufgabe abhaken, nächste Fälligkeit nach Rhythmus. */
  async done(id: string, o: { date: string; minutes?: number | null; note?: string | null }): Promise<string> {
    if (!DATE.test(o.date)) throw new CleaningError('Datum ungültig');
    const r = await this.row(id);
    const log = await this.store.create('cln_log', { routine_id: id, date: o.date, minutes: o.minutes ?? r.minutes, note: clean(o.note) });
    if (r.task_id) {
      const [t] = await this.db.query<{ status: string }>('SELECT status FROM task WHERE id = ? AND deleted_at IS NULL', [r.task_id]);
      if (t?.status === 'offen') await this.tasks.complete(r.task_id, o.date);
    }
    await this.advance(r, o.date);
    return log;
  }
  private async advance(r: RoutineRow, doneOn: string) {
    const next = nextDue(r.next_due, this.repeatOf(r), doneOn);
    await this.store.update('cln_routine', r.id, { last_done: doneOn > (r.last_done ?? '') ? doneOn : r.last_done, next_due: next, task_id: r.active ? await this.taskFor(r, next) : null });
  }
  /** In „Aufgaben“ abgehakte Putzaufgaben übernehmen. */
  async reconcile(): Promise<number> {
    const done = await this.db.query<RoutineRow & { completed_at: string | null }>(`SELECT r.*, t.completed_at FROM cln_routine r JOIN task t ON t.id = r.task_id
      WHERE r.deleted_at IS NULL AND r.active = 1 AND t.deleted_at IS NULL AND t.status = 'erledigt'`);
    for (const r of done) {
      const day = r.completed_at ? localDay(r.completed_at) : r.next_due;
      await this.store.create('cln_log', { routine_id: r.id, date: day, minutes: r.minutes, note: 'In „Aufgaben“ abgehakt' });
      await this.advance(r, day);
    }
    return done.length;
  }

  private repeatOf(r: Pick<RoutineRow, 'every' | 'unit' | 'basis' | 'next_due'>): Repeat {
    return { every: r.every, unit: r.unit, basis: r.basis, day: +r.next_due.slice(8, 10) };
  }
  private async row(id: string): Promise<RoutineRow> {
    const [r] = await this.db.query<RoutineRow>('SELECT * FROM cln_routine WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new CleaningError('Putzroutine nicht gefunden');
    return r;
  }
  async routines(today: string, o: { roomId?: string | null; includePaused?: boolean } = {}): Promise<Routine[]> {
    await this.reconcile();
    const where = ['c.deleted_at IS NULL'];
    const params: SqlValue[] = [];
    if (!o.includePaused) where.push('c.active = 1');
    if (o.roomId) { where.push('c.room_id = ?'); params.push(o.roomId); }
    const rows = await this.db.query<RoutineRow & { room_name: string | null }>(`SELECT c.*, r.name AS room_name FROM cln_routine c LEFT JOIN room r ON r.id = c.room_id AND r.deleted_at IS NULL
      WHERE ${where.join(' AND ')} ORDER BY c.active DESC, c.next_due, c.title`, params);
    return rows.map(({ room_name, ...r }) => { const repeat = this.repeatOf(r); return { ...r, roomName: room_name, repeat, rhythm: repeatText(repeat), overdue: !!r.active && r.next_due < today, dueIn: daysBetween(today, r.next_due) }; });
  }
  async routine(id: string, today: string): Promise<Routine> {
    const r = (await this.routines(today, { includePaused: true })).find((x) => x.id === id);
    if (!r) throw new CleaningError('Putzroutine nicht gefunden');
    return r;
  }
  async history(id: string, limit = 20): Promise<{ id: string; date: string; minutes: number | null; note: string | null }[]> {
    return this.db.query('SELECT id, date, minutes, note FROM cln_log WHERE routine_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC LIMIT ?', [id, limit]);
  }
  /** Putzzeit je Woche/Monat (Summe der Minuten im Zeitraum). */
  async minutes(from: string, to: string): Promise<number> {
    const [r] = await this.db.query<{ m: number | null }>('SELECT SUM(minutes) AS m FROM cln_log WHERE deleted_at IS NULL AND date BETWEEN ? AND ?', [from, to]);
    return r?.m ?? 0;
  }
  /** Vorschläge für einen Raum, ohne bereits vorhandene Routinen gleichen Titels. */
  async suggestions(roomId: string | null): Promise<{ title: string; every: number; unit: RepeatUnit; minutes: number }[]> {
    const name = (await this.roomName(roomId)) ?? '';
    const have = new Set((await this.db.query<{ title: string }>(`SELECT title FROM cln_routine WHERE deleted_at IS NULL AND ${roomId ? 'room_id = ?' : 'room_id IS NULL'}`, roomId ? [roomId] : [])).map((r) => r.title));
    const seen = new Set<string>();
    return ROUTINE_SUGGESTIONS.filter((s) => s.match.test(name) && !have.has(s.title) && !seen.has(s.title) && seen.add(s.title)).map(({ match: _m, ...s }) => s);
  }
  /** Reinigungsmittel aus den Vorräten (Kategorie „Reinigungsmittel“). */
  async supplies(): Promise<ProductView[]> {
    if (!this.pantry) return [];
    return (await this.pantry.products()).filter((p) => p.category === SUPPLY_CATEGORY);
  }
}
