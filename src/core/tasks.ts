import type { SqlDatabase } from './db/types';
import { registeredTables, type EntityStore } from './repo/entityStore';

/**
 * Aufgaben (Kern-Entität `task`, Modul 09). Wiederholung und Checkliste liegen als JSON in den
 * vorhandenen Spalten `recurrence` und `checklist`; Verknüpfungen über Kern-`link` (Relation „bezug“).
 */

export class TaskError extends Error {}

export type RepeatUnit = 'tage' | 'wochen' | 'monate' | 'jahre';
export const REPEAT_UNIT_LABEL: Record<RepeatUnit, [string, string]> = { tage: ['Tag', 'Tage'], wochen: ['Woche', 'Wochen'], monate: ['Monat', 'Monate'], jahre: ['Jahr', 'Jahre'] };
export interface Repeat {
  every: number;
  unit: RepeatUnit;
  /** `faellig`: fester Rhythmus ab Fälligkeit; `erledigt`: neu ab dem Tag der Erledigung. */
  basis: 'faellig' | 'erledigt';
  /** Ursprünglicher Tag im Monat (Monatsende-Regel bei Monaten/Jahren). */
  day?: number;
}
export interface CheckItem { t: string; d: boolean }
export const PRIORITY_LABEL: Record<number, string> = { 1: 'Hoch', 2: 'Normal', 3: 'Niedrig' };

export interface TaskRow {
  id: string; title: string; due_date: string | null; priority: number; status: 'offen' | 'erledigt'; completed_at: string | null;
  recurrence: string | null; checklist: string | null; category: string | null; source_module: string | null; source_id: string | null; notes: string | null;
  version: number; created_at: string;
}
export interface Task extends TaskRow { repeat: Repeat | null; items: CheckItem[]; overdue: boolean }
export interface TaskInput { title: string; dueDate?: string | null; priority?: number; repeat?: Repeat | null; items?: CheckItem[]; category?: string | null; notes?: string | null }
export interface TaskRef { type: string; id: string; label: string; title: string; module: string }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const pad = (n: number) => String(n).padStart(2, '0');
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function addDays(s: string, n: number): string {
  const t = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Ein Wiederholungsschritt; bei Monaten/Jahren mit Monatsende-Regel (31.01. → 28.02. → 31.03.). */
export function stepDate(date: string, r: Repeat): string {
  if (r.unit === 'tage') return addDays(date, r.every);
  if (r.unit === 'wochen') return addDays(date, 7 * r.every);
  const months = r.unit === 'monate' ? r.every : 12 * r.every;
  const y = +date.slice(0, 4), m = +date.slice(5, 7);
  const total = m - 1 + months;
  const yy = y + Math.floor(total / 12), mm = (total % 12) + 1;
  const day = Math.min(r.day ?? +date.slice(8, 10), daysInMonth(yy, mm));
  return `${yy}-${pad(mm)}-${pad(day)}`;
}

/**
 * Nächste Fälligkeit nach Erledigung am `doneOn`. Fester Rhythmus: so oft weiterschalten, bis das Datum
 * nach dem Erledigungstag liegt (verpasste Termine werden nicht nachgeholt).
 */
export function nextDue(due: string | null, r: Repeat, doneOn: string): string {
  if (r.basis === 'erledigt' || !due) return stepDate(doneOn, r.basis === 'erledigt' ? { ...r, day: undefined } : r);
  let d = stepDate(due, r);
  for (let i = 0; d <= doneOn && i < 5000; i++) d = stepDate(d, r);
  return d;
}

export function repeatText(r: Repeat): string {
  const [one, many] = REPEAT_UNIT_LABEL[r.unit];
  const every = r.every === 1 ? (r.unit === 'wochen' ? 'jede Woche' : r.unit === 'tage' ? 'jeden Tag' : r.unit === 'monate' ? 'jeden Monat' : 'jedes Jahr') : `alle ${r.every} ${many}`;
  void one;
  return `${every}${r.basis === 'erledigt' ? ' nach Erledigung' : ''}`;
}

function parseJson<T>(s: string | null, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

export function enrichTask(r: TaskRow, today: string): Task {
  const repeat = parseJson<Repeat | null>(r.recurrence, null);
  const items = parseJson<CheckItem[]>(r.checklist, []).filter((i) => i && typeof i.t === 'string');
  return { ...r, repeat: repeat && repeat.every > 0 && repeat.unit in REPEAT_UNIT_LABEL ? repeat : null, items, overdue: r.status === 'offen' && !!r.due_date && r.due_date < today };
}

export class Tasks {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore) {}

  private check(i: TaskInput) {
    if (!clean(i.title)) throw new TaskError('Was ist zu tun?');
    if (i.dueDate && !DATE.test(i.dueDate)) throw new TaskError('Datum ungültig');
    if (i.priority !== undefined && ![1, 2, 3].includes(i.priority)) throw new TaskError('Priorität ungültig');
    if (i.repeat) {
      if (!Number.isInteger(i.repeat.every) || i.repeat.every < 1 || i.repeat.every > 365) throw new TaskError('Wiederholung: 1 bis 365');
      if (!(i.repeat.unit in REPEAT_UNIT_LABEL)) throw new TaskError('Wiederholung ungültig');
      if (i.repeat.basis === 'faellig' && !i.dueDate) throw new TaskError('Für einen festen Rhythmus braucht die Aufgabe ein Fälligkeitsdatum');
    }
  }

  private cols(i: TaskInput) {
    const repeat = i.repeat ? { every: i.repeat.every, unit: i.repeat.unit, basis: i.repeat.basis, ...(i.dueDate && (i.repeat.unit === 'monate' || i.repeat.unit === 'jahre') ? { day: +i.dueDate.slice(8, 10) } : {}) } : null;
    const items = (i.items ?? []).map((x) => ({ t: x.t.trim(), d: !!x.d })).filter((x) => x.t);
    return {
      title: clean(i.title), due_date: i.dueDate || null, priority: i.priority ?? 2, recurrence: repeat ? JSON.stringify(repeat) : null,
      checklist: items.length ? JSON.stringify(items) : null, category: clean(i.category), notes: clean(i.notes),
    };
  }

  async create(i: TaskInput, opts: { sourceModule?: string; linkTo?: { type: string; id: string } } = {}): Promise<string> {
    this.check(i);
    const id = await this.store.create('task', { ...this.cols(i), source_module: opts.sourceModule ?? null });
    if (opts.linkTo) await this.link(id, opts.linkTo.type, opts.linkTo.id);
    return id;
  }

  async update(id: string, i: TaskInput, version?: number) {
    this.check(i);
    await this.store.update('task', id, this.cols(i), version);
  }

  async delete(id: string) {
    await this.store.softDelete('task', id);
  }

  private async row(id: string): Promise<TaskRow> {
    const [r] = await this.db.query<TaskRow>('SELECT * FROM task WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new TaskError('Aufgabe nicht gefunden');
    return r;
  }

  async get(id: string, today: string): Promise<Task> {
    return enrichTask(await this.row(id), today);
  }

  async list(today: string, opts: { includeDone?: boolean; ids?: string[] } = {}): Promise<Task[]> {
    const rows = await this.db.query<TaskRow>(`SELECT * FROM task WHERE deleted_at IS NULL ${opts.includeDone ? '' : "AND status = 'offen'"} ORDER BY status DESC, due_date IS NULL, due_date, priority, created_at`);
    const filtered = opts.ids ? rows.filter((r) => opts.ids!.includes(r.id)) : rows;
    return filtered.map((r) => enrichTask(r, today));
  }

  /**
   * Erledigen. Bei Wiederholung entsteht eine neue offene Aufgabe mit der nächsten Fälligkeit (Checkliste
   * zurückgesetzt, Verknüpfungen übernommen); die erledigte bleibt als Historie erhalten. Gibt deren ID zurück.
   */
  async complete(id: string, today: string, now = new Date()): Promise<string | null> {
    const t = await this.get(id, today);
    if (t.status === 'erledigt') return null;
    await this.store.update('task', id, { status: 'erledigt', completed_at: now.toISOString() });
    if (!t.repeat) return null;
    const due = nextDue(t.due_date, t.repeat, today);
    const next = await this.store.create('task', {
      title: t.title, due_date: due, priority: t.priority, recurrence: t.recurrence, category: t.category, notes: t.notes, source_module: t.source_module, source_id: t.source_id,
      checklist: t.items.length ? JSON.stringify(t.items.map((x) => ({ t: x.t, d: false }))) : null,
    });
    await this.store.link('task', next, 'task', id, 'vorgaenger');
    for (const ref of await this.refs(id)) await this.link(next, ref.type, ref.id);
    return next;
  }

  async reopen(id: string) {
    await this.store.update('task', id, { status: 'offen', completed_at: null });
  }

  async toggleItem(id: string, index: number) {
    const t = await this.row(id);
    const items = enrichTask(t, '0000-01-01').items;
    if (!items[index]) throw new TaskError('Punkt nicht gefunden');
    items[index] = { ...items[index]!, d: !items[index]!.d };
    await this.store.update('task', id, { checklist: JSON.stringify(items) });
  }

  /** Frühere Erledigungen einer Serie (Vorgänger-Kette), neueste zuerst. */
  async seriesHistory(id: string): Promise<{ id: string; due_date: string | null; completed_at: string | null }[]> {
    const out: { id: string; due_date: string | null; completed_at: string | null }[] = [];
    let cur = id;
    for (let i = 0; i < 200; i++) {
      const [prev] = await this.db.query<{ to_id: string }>("SELECT to_id FROM link WHERE from_type = 'task' AND from_id = ? AND to_type = 'task' AND relation = 'vorgaenger'", [cur]);
      if (!prev) break;
      const [r] = await this.db.query<{ id: string; due_date: string | null; completed_at: string | null }>('SELECT id, due_date, completed_at FROM task WHERE id = ?', [prev.to_id]);
      if (!r) break;
      out.push(r);
      cur = r.id;
    }
    return out;
  }

  async link(taskId: string, type: string, id: string) {
    if (type === 'task') throw new TaskError('Aufgaben untereinander werden nicht verknüpft');
    await this.store.link('task', taskId, type, id, 'bezug');
  }

  async unlink(taskId: string, type: string, id: string) {
    await this.db.run("DELETE FROM link WHERE from_type = 'task' AND from_id = ? AND to_type = ? AND to_id = ? AND relation = 'bezug'", [taskId, type, id]);
  }

  /** Einträge, auf die sich eine Aufgabe bezieht, mit Anzeigename (nur nicht gelöschte). */
  async refs(taskId: string): Promise<TaskRef[]> {
    const links = await this.db.query<{ to_type: string; to_id: string }>("SELECT to_type, to_id FROM link WHERE from_type = 'task' AND from_id = ? AND relation = 'bezug'", [taskId]);
    const specs = new Map(registeredTables());
    const out: TaskRef[] = [];
    for (const l of links) {
      const s = specs.get(l.to_type);
      if (!s) continue;
      const [hit] = await this.db.query<{ t: unknown }>(`SELECT ${s.titleField} AS t FROM ${l.to_type} WHERE id = ? AND deleted_at IS NULL`, [l.to_id]);
      if (hit) out.push({ type: l.to_type, id: l.to_id, label: s.label, title: String(hit.t ?? ''), module: s.module });
    }
    return out;
  }

  /** Aufgaben zu einem Eintrag (z. B. Vertrag, Bestellung). */
  async tasksFor(type: string, id: string, today: string, opts: { includeDone?: boolean } = {}): Promise<Task[]> {
    const ids = (await this.db.query<{ from_id: string }>("SELECT from_id FROM link WHERE from_type = 'task' AND to_type = ? AND to_id = ? AND relation = 'bezug'", [type, id])).map((r) => r.from_id);
    if (!ids.length) return [];
    return this.list(today, { includeDone: opts.includeDone, ids });
  }
}
