import type { SqlDatabase, SqlValue } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';
import { nextDue, repeatText, type Repeat, type RepeatUnit, type Tasks } from '../../core/tasks';
import type { Ledger } from '../finance/ledger';

/**
 * Wartung & Reparaturen (Modul 25). Gegenstände sind Kern-Entitäten; die nächste fällige Wartung ist eine Kern-Aufgabe
 * (erscheint in Aufgaben und Kalender). Kosten werden nur über die Haushaltsbuch-API gebucht.
 */

export class MaintenanceError extends Error {}

export type LogKind = 'wartung' | 'reparatur' | 'reklamation';
export type Coverage = 'keine' | 'garantie' | 'gewaehrleistung' | 'versicherung' | 'kulanz';
export type LogStatus = 'offen' | 'in-bearbeitung' | 'erledigt' | 'abgelehnt';
export const LOG_KIND_LABEL: Record<LogKind, string> = { wartung: 'Wartung', reparatur: 'Reparatur', reklamation: 'Reklamation' };
export const COVERAGE_LABEL: Record<Coverage, string> = { keine: 'selbst bezahlt', garantie: 'über Garantie', gewaehrleistung: 'über Gewährleistung', versicherung: 'über Versicherung', kulanz: 'Kulanz' };
export const LOG_STATUS_LABEL: Record<LogStatus, string> = { offen: 'offen', 'in-bearbeitung': 'in Bearbeitung', erledigt: 'erledigt', abgelehnt: 'abgelehnt' };
export const CLAIM_REMINDER_DAYS = 14;

/** Vorschläge für typische Wartungen (frei änderbar). */
export const PLAN_SUGGESTIONS: { title: string; every: number; unit: RepeatUnit; hint: string }[] = [
  { title: 'Trommelreinigung (Waschmaschine)', every: 30, unit: 'tage', hint: 'Leer bei 60–90 °C mit Reiniger' },
  { title: 'Flusensieb reinigen', every: 1, unit: 'monate', hint: 'Wasser vorher ablassen' },
  { title: 'Kühlschrank abtauen und reinigen', every: 6, unit: 'monate', hint: '' },
  { title: 'Entkalken', every: 1, unit: 'monate', hint: 'Kaffeemaschine, Wasserkocher' },
  { title: 'Dunstabzug: Fettfilter reinigen', every: 3, unit: 'monate', hint: '' },
  { title: 'Rauchmelder testen', every: 1, unit: 'jahre', hint: 'Prüftaste drücken, Batterie prüfen' },
  { title: 'Heizkörper entlüften', every: 1, unit: 'jahre', hint: 'Vor der Heizperiode' },
  { title: 'Spülmaschine: Sieb reinigen', every: 1, unit: 'monate', hint: '' },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysBetween = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);

interface PlanRow {
  id: string; item_id: string | null; title: string; every: number; unit: RepeatUnit; basis: 'erledigt' | 'faellig'; next_due: string; last_done: string | null;
  task_id: string | null; active: number; instructions: string | null; notes: string | null; version: number;
}
export interface Plan extends PlanRow { itemName: string | null; repeat: Repeat; rhythm: string; overdue: boolean; dueIn: number }
interface LogRow {
  id: string; plan_id: string | null; item_id: string | null; kind: LogKind; title: string; date: string; provider: string | null; cost_minor: number | null; tx_id: string | null;
  coverage: Coverage; status: LogStatus; resolved_on: string | null; description: string | null; notes: string | null; version: number; created_at: string;
}
export interface LogEntry extends LogRow { itemName: string | null; cost: Money | null; open: boolean; openDays: number }

export interface PlanInput { itemId?: string | null; title: string; every: number; unit: RepeatUnit; basis?: 'erledigt' | 'faellig'; firstDue: string; instructions?: string | null; notes?: string | null }
export interface LogInput {
  itemId?: string | null; kind: LogKind; title: string; date: string; provider?: string | null; cost?: Money | null; coverage?: Coverage; status?: LogStatus; resolvedOn?: string | null;
  description?: string | null; notes?: string | null;
}

export class Maintenance {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
    private readonly tasks: Tasks,
    private readonly ledger: Ledger | null,
  ) {}

  private async itemName(itemId: string | null | undefined): Promise<string | null> {
    if (!itemId) return null;
    const [it] = await this.db.query<{ name: string }>('SELECT name FROM item WHERE id = ? AND deleted_at IS NULL', [itemId]);
    if (!it) throw new MaintenanceError('Gegenstand nicht gefunden');
    return it.name;
  }

  // ---------- Wartungspläne ----------
  private checkPlan(i: PlanInput) {
    if (!clean(i.title)) throw new MaintenanceError('Was soll gewartet werden?');
    if (!Number.isInteger(i.every) || i.every < 1 || i.every > 999) throw new MaintenanceError('Abstand bitte als ganze Zahl von 1 bis 999');
    if (!['tage', 'wochen', 'monate', 'jahre'].includes(i.unit)) throw new MaintenanceError('Einheit ungültig');
    if (!DATE.test(i.firstDue)) throw new MaintenanceError('Bitte das nächste Fälligkeitsdatum angeben');
  }

  private async taskFor(planId: string, title: string, itemName: string | null, due: string, instructions: string | null): Promise<string> {
    const id = await this.tasks.create({ title: `Wartung: ${title}${itemName && !title.includes(itemName) ? ` (${itemName})` : ''}`, dueDate: due, category: 'Wartung', notes: instructions }, { sourceModule: 'home.maintenance', linkTo: { type: 'mnt_plan', id: planId } });
    const [p] = await this.db.query<{ item_id: string | null }>('SELECT item_id FROM mnt_plan WHERE id = ?', [planId]);
    if (p?.item_id) await this.tasks.link(id, 'item', p.item_id);
    return id;
  }
  private async dropTask(taskId: string | null) {
    if (!taskId) return;
    const [t] = await this.db.query<{ status: string }>('SELECT status FROM task WHERE id = ? AND deleted_at IS NULL', [taskId]);
    if (t?.status === 'offen') await this.tasks.delete(taskId);
  }

  async createPlan(i: PlanInput): Promise<string> {
    this.checkPlan(i);
    const name = await this.itemName(i.itemId);
    const id = await this.store.create('mnt_plan', {
      item_id: i.itemId || null, title: clean(i.title), every: i.every, unit: i.unit, basis: i.basis ?? 'erledigt', next_due: i.firstDue, active: 1, instructions: clean(i.instructions), notes: clean(i.notes),
    });
    const task = await this.taskFor(id, clean(i.title)!, name, i.firstDue, clean(i.instructions));
    await this.store.update('mnt_plan', id, { task_id: task });
    return id;
  }

  /** Plan ändern; die offene Aufgabe wird durch eine passende neue ersetzt. */
  async updatePlan(id: string, i: PlanInput, version?: number) {
    this.checkPlan(i);
    const cur = await this.planRow(id);
    const name = await this.itemName(i.itemId);
    await this.store.update('mnt_plan', id, { item_id: i.itemId || null, title: clean(i.title), every: i.every, unit: i.unit, basis: i.basis ?? 'erledigt', next_due: i.firstDue, instructions: clean(i.instructions), notes: clean(i.notes) }, version);
    await this.dropTask(cur.task_id);
    const task = cur.active ? await this.taskFor(id, clean(i.title)!, name, i.firstDue, clean(i.instructions)) : null;
    await this.store.update('mnt_plan', id, { task_id: task });
  }

  async pausePlan(id: string) {
    const p = await this.planRow(id);
    await this.dropTask(p.task_id);
    await this.store.update('mnt_plan', id, { active: 0, task_id: null });
  }
  async resumePlan(id: string, nextDueDate: string) {
    if (!DATE.test(nextDueDate)) throw new MaintenanceError('Datum ungültig');
    const p = await this.planRow(id);
    const task = await this.taskFor(id, p.title, await this.itemName(p.item_id).catch(() => null), nextDueDate, p.instructions);
    await this.store.update('mnt_plan', id, { active: 1, next_due: nextDueDate, task_id: task });
  }
  async deletePlan(id: string) {
    const p = await this.planRow(id);
    await this.dropTask(p.task_id);
    await this.store.softDelete('mnt_plan', id);
  }

  /**
   * Wartung erledigt: Eintrag in der Historie (optional mit Kosten im Haushaltsbuch), nächste Fälligkeit nach Rhythmus,
   * offene Aufgabe wird erledigt und eine neue angelegt.
   */
  async completePlan(id: string, done: { date: string; cost?: Money | null; provider?: string | null; note?: string | null; accountId?: string | null }): Promise<string> {
    if (!DATE.test(done.date)) throw new MaintenanceError('Datum ungültig');
    const p = await this.planRow(id);
    const logId = await this.addLog({ itemId: p.item_id, kind: 'wartung', title: p.title, date: done.date, provider: done.provider, cost: done.cost, notes: done.note }, done.accountId ?? null, id);
    if (p.task_id) {
      const [t] = await this.db.query<{ status: string }>('SELECT status FROM task WHERE id = ? AND deleted_at IS NULL', [p.task_id]);
      if (t?.status === 'offen') await this.tasks.complete(p.task_id, done.date);
    }
    await this.advance(p, done.date);
    return logId;
  }

  private async advance(p: PlanRow, doneOn: string) {
    const next = nextDue(p.next_due, this.repeatOf(p), doneOn);
    const task = p.active ? await this.taskFor(p.id, p.title, await this.itemName(p.item_id).catch(() => null), next, p.instructions) : null;
    await this.store.update('mnt_plan', p.id, { last_done: doneOn > (p.last_done ?? '') ? doneOn : p.last_done, next_due: next, task_id: task });
  }

  /**
   * Abgleich mit den Aufgaben: Wurde die Wartungsaufgabe in „Aufgaben“ abgehakt, gilt die Wartung am Tag des Abhakens
   * als erledigt (Eintrag ohne Kosten) und die nächste wird geplant. Gelöschte Aufgaben werden nicht neu angelegt.
   */
  async reconcile(): Promise<number> {
    if (!this.store) return 0;
    const done = await this.db.query<PlanRow & { completed_at: string }>(`SELECT p.*, t.completed_at FROM mnt_plan p JOIN task t ON t.id = p.task_id
      WHERE p.deleted_at IS NULL AND p.active = 1 AND t.deleted_at IS NULL AND t.status = 'erledigt'`);
    for (const p of done) {
      const day = p.completed_at ? localDay(p.completed_at) : p.next_due;
      await this.addLog({ itemId: p.item_id, kind: 'wartung', title: p.title, date: day, notes: 'In „Aufgaben“ abgehakt' }, null, p.id);
      await this.advance(p, day);
    }
    return done.length;
  }

  /** Gegenstand verkauft, entsorgt oder gelöscht: offene Wartungsaufgaben entfernen; wieder vorhanden: neu anlegen. */
  async itemChanged(itemId: string) {
    const [it] = await this.db.query<{ name: string; status: string; deleted_at: string | null }>('SELECT name, status, deleted_at FROM item WHERE id = ?', [itemId]);
    const present = !!it && !it.deleted_at && (it.status === 'aktiv' || it.status === 'geplant');
    for (const p of await this.db.query<PlanRow>('SELECT * FROM mnt_plan WHERE item_id = ? AND deleted_at IS NULL AND active = 1', [itemId])) {
      if (!present && p.task_id) { await this.dropTask(p.task_id); await this.store.update('mnt_plan', p.id, { task_id: null }); }
      if (present && !p.task_id) await this.store.update('mnt_plan', p.id, { task_id: await this.taskFor(p.id, p.title, it!.name, p.next_due, p.instructions) });
    }
  }

  private repeatOf(p: Pick<PlanRow, 'every' | 'unit' | 'basis' | 'next_due'>): Repeat {
    return { every: p.every, unit: p.unit, basis: p.basis, day: +p.next_due.slice(8, 10) };
  }
  private async planRow(id: string): Promise<PlanRow> {
    const [r] = await this.db.query<PlanRow>('SELECT * FROM mnt_plan WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new MaintenanceError('Wartungsplan nicht gefunden');
    return r;
  }
  private enrichPlan(r: PlanRow & { item_name: string | null }, today: string): Plan {
    const repeat = this.repeatOf(r);
    return { ...r, itemName: r.item_name, repeat, rhythm: repeatText(repeat), overdue: !!r.active && r.next_due < today, dueIn: daysBetween(today, r.next_due) };
  }

  async plans(today: string, opts: { itemId?: string; includePaused?: boolean } = {}): Promise<Plan[]> {
    await this.reconcile();
    const where = ['p.deleted_at IS NULL', "(p.item_id IS NULL OR (i.deleted_at IS NULL AND i.status IN ('aktiv', 'geplant')))"];
    const params: SqlValue[] = [];
    if (!opts.includePaused) where.push('p.active = 1');
    if (opts.itemId) { where.push('p.item_id = ?'); params.push(opts.itemId); }
    const rows = await this.db.query<PlanRow & { item_name: string | null }>(`SELECT p.*, i.name AS item_name FROM mnt_plan p LEFT JOIN item i ON i.id = p.item_id
      WHERE ${where.join(' AND ')} ORDER BY p.active DESC, p.next_due, p.title`, params);
    return rows.map((r) => this.enrichPlan(r, today));
  }
  async plan(id: string, today: string): Promise<Plan> {
    const [r] = await this.db.query<PlanRow & { item_name: string | null }>('SELECT p.*, i.name AS item_name FROM mnt_plan p LEFT JOIN item i ON i.id = p.item_id WHERE p.id = ? AND p.deleted_at IS NULL', [id]);
    if (!r) throw new MaintenanceError('Wartungsplan nicht gefunden');
    return this.enrichPlan(r, today);
  }

  // ---------- Historie, Reparaturen, Reklamationen ----------
  private checkLog(i: LogInput) {
    if (!clean(i.title)) throw new MaintenanceError('Bitte kurz beschreiben, worum es geht');
    if (!DATE.test(i.date)) throw new MaintenanceError('Datum ungültig');
    if (i.resolvedOn && !DATE.test(i.resolvedOn)) throw new MaintenanceError('Datum ungültig');
    if (i.cost && i.cost.minor < 0n) throw new MaintenanceError('Kosten bitte als positiven Betrag');
    if (i.kind === 'wartung' && i.status && i.status !== 'erledigt') throw new MaintenanceError('Eine Wartung im Verlauf ist erledigt');
  }

  /** Eintrag anlegen; mit `accountId` werden die Kosten als Ausgabe im Haushaltsbuch gebucht. */
  async addLog(i: LogInput, accountId: string | null = null, planId: string | null = null): Promise<string> {
    this.checkLog(i);
    await this.itemName(i.itemId);
    const status = i.status ?? 'erledigt';
    const id = await this.store.create('mnt_log', {
      plan_id: planId, item_id: i.itemId || null, kind: i.kind, title: clean(i.title), date: i.date, provider: clean(i.provider), cost_minor: i.cost ? toDb(i.cost) : null,
      coverage: i.coverage ?? 'keine', status, resolved_on: status === 'erledigt' || status === 'abgelehnt' ? i.resolvedOn || (i.kind === 'wartung' ? i.date : null) : null,
      description: clean(i.description), notes: clean(i.notes),
    });
    if (accountId && i.cost && i.cost.minor > 0n) await this.book(id, accountId);
    return id;
  }

  async updateLog(id: string, i: LogInput, version?: number) {
    this.checkLog(i);
    await this.itemName(i.itemId);
    const status = i.status ?? 'erledigt';
    await this.store.update('mnt_log', id, {
      item_id: i.itemId || null, kind: i.kind, title: clean(i.title), date: i.date, provider: clean(i.provider), cost_minor: i.cost ? toDb(i.cost) : null,
      coverage: i.coverage ?? 'keine', status, resolved_on: status === 'erledigt' || status === 'abgelehnt' ? i.resolvedOn || null : null, description: clean(i.description), notes: clean(i.notes),
    }, version);
  }

  async setStatus(id: string, status: LogStatus, date: string) {
    if (!DATE.test(date)) throw new MaintenanceError('Datum ungültig');
    await this.store.update('mnt_log', id, { status, resolved_on: status === 'erledigt' || status === 'abgelehnt' ? date : null });
  }

  async deleteLog(id: string) {
    await this.store.softDelete('mnt_log', id);
  }

  /** Kosten als Ausgabe im Haushaltsbuch buchen (einmalig). */
  async book(logId: string, accountId: string): Promise<string> {
    if (!this.ledger) throw new MaintenanceError('Modul „Haushaltsbuch“ ist ausgeschaltet');
    const l = await this.logRow(logId);
    if (l.tx_id) throw new MaintenanceError('Schon im Haushaltsbuch gebucht');
    if (!l.cost_minor) throw new MaintenanceError('Keine Kosten eingetragen');
    const name = await this.itemName(l.item_id).catch(() => null);
    const tx = await this.ledger.addTransaction({ accountId, date: l.date, amount: money(-BigInt(l.cost_minor)), counterparty: l.provider ?? LOG_KIND_LABEL[l.kind], purpose: `${LOG_KIND_LABEL[l.kind]}: ${l.title}${name ? ` (${name})` : ''}` });
    await this.store.update('mnt_log', logId, { tx_id: tx });
    return tx;
  }

  private async logRow(id: string): Promise<LogRow> {
    const [r] = await this.db.query<LogRow>('SELECT * FROM mnt_log WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new MaintenanceError('Eintrag nicht gefunden');
    return r;
  }

  async logs(today: string, opts: { itemId?: string; planId?: string; open?: boolean; year?: string } = {}): Promise<LogEntry[]> {
    const where = ['l.deleted_at IS NULL'];
    const params: SqlValue[] = [];
    if (opts.itemId) { where.push('l.item_id = ?'); params.push(opts.itemId); }
    if (opts.planId) { where.push('l.plan_id = ?'); params.push(opts.planId); }
    if (opts.open) where.push("l.status IN ('offen', 'in-bearbeitung')");
    if (opts.year) { where.push("substr(l.date, 1, 4) = ?"); params.push(opts.year); }
    const rows = await this.db.query<LogRow & { item_name: string | null }>(`SELECT l.*, i.name AS item_name FROM mnt_log l LEFT JOIN item i ON i.id = l.item_id
      WHERE ${where.join(' AND ')} ORDER BY l.date DESC, l.created_at DESC`, params);
    return rows.map((r) => {
      const open = r.status === 'offen' || r.status === 'in-bearbeitung';
      return { ...r, itemName: r.item_name, cost: r.cost_minor === null ? null : money(r.cost_minor), open, openDays: open ? Math.max(0, daysBetween(r.date, today)) : 0 };
    });
  }
  async log(id: string, today: string): Promise<LogEntry> {
    const l = (await this.logs(today)).find((x) => x.id === id);
    if (!l) throw new MaintenanceError('Eintrag nicht gefunden');
    return l;
  }

  /** Eingetragene Kosten in einem Jahr bzw. je Gegenstand. */
  async costs(opts: { year?: string; itemId?: string } = {}): Promise<Money> {
    const where = ["deleted_at IS NULL", "cost_minor IS NOT NULL"];
    const params: SqlValue[] = [];
    if (opts.year) { where.push('substr(date, 1, 4) = ?'); params.push(opts.year); }
    if (opts.itemId) { where.push('item_id = ?'); params.push(opts.itemId); }
    const rows = await this.db.query<{ c: number }>(`SELECT cost_minor AS c FROM mnt_log WHERE ${where.join(' AND ')}`, params);
    return money(rows.reduce((s, r) => s + BigInt(r.c), 0n));
  }
}
