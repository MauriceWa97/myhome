import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';
import type { Ledger } from '../finance/ledger';

/**
 * Finanzplanung (Modul 03): Budgets, Sparziele, Rücklagentöpfe.
 * Buchungen, Kategorien und Konten werden ausschließlich über die Haushaltsbuch-API gelesen.
 */

export class PlanningError extends Error {}

export type BudgetLevel = 'ok' | 'warnung' | 'ueberschritten';
export type GoalKind = 'sparziel' | 'ruecklage';
export const GOAL_KIND_LABEL: Record<GoalKind, string> = { sparziel: 'Sparziel', ruecklage: 'Rücklage' };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const abs = (n: bigint) => (n < 0n ? -n : n);

export function monthRange(month: string) {
  if (!MONTH.test(month)) throw new PlanningError('Ungültiger Monat');
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** Prozent (abgerundet, ganzzahlig) von part an whole; whole > 0. */
export function percentOf(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 100n) / whole);
}

/** Stand eines Budgets: limit positiv, spent als (negative) Ausgabensumme. */
export function budgetStatus(limit: Money, spent: Money, warnPercent: number) {
  const used = abs(spent.minor);
  const percent = percentOf(used, limit.minor);
  // Vergleich exakt in Cent: used * 100 >= limit * warnPercent
  const level: BudgetLevel = used > limit.minor ? 'ueberschritten' : used * 100n >= limit.minor * BigInt(warnPercent) ? 'warnung' : 'ok';
  return { used: money(used), left: money(limit.minor - used), percent, level };
}

/** Anzahl der Monate für Einzahlungen ab dem aktuellen Monat bis einschließlich Zielmonat (mindestens 1). */
export function monthsUntil(today: string, targetDate: string): number {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const [ty, tm] = targetDate.split('-').map(Number) as [number, number];
  return Math.max(1, (ty * 12 + tm) - (y * 12 + m) + 1);
}

export type GoalStatus = 'erreicht' | 'im-plan' | 'hinter-plan' | 'ohne-termin' | 'termin-vorbei';

/** Fortschritt eines Sparziels oder Rücklagentopfs. Monatsbedarf aufgerundet auf volle Cent. */
export function goalProgress(target: Money, saved: Money, targetDate: string | null, monthly: Money | null, today: string) {
  const remaining = target.minor - saved.minor > 0n ? target.minor - saved.minor : 0n;
  const percent = Math.min(100, percentOf(saved.minor > 0n ? saved.minor : 0n, target.minor));
  let neededMonthly: Money | null = null;
  let monthsLeft: number | null = null;
  let status: GoalStatus;
  if (remaining === 0n) status = 'erreicht';
  else if (!targetDate) status = 'ohne-termin';
  else if (targetDate < today) status = 'termin-vorbei';
  else {
    monthsLeft = monthsUntil(today, targetDate);
    const n = BigInt(monthsLeft);
    neededMonthly = money((remaining + n - 1n) / n);
    status = monthly && monthly.minor >= neededMonthly.minor ? 'im-plan' : monthly ? 'hinter-plan' : 'im-plan';
  }
  // Voraussichtliches Erreichen bei gleichbleibender Monatsrate
  let reachMonths: number | null = null;
  if (remaining > 0n && monthly && monthly.minor > 0n) reachMonths = Number((remaining + monthly.minor - 1n) / monthly.minor);
  return { remaining: money(remaining), percent, neededMonthly, monthsLeft, status, reachMonths };
}

export interface BudgetRow {
  id: string;
  category_id: string | null;
  amount_minor: number;
  warn_percent: number;
  is_active: number;
  notes: string | null;
  version: number;
}

export interface Budget extends BudgetRow {
  name: string;
  limit: Money;
  spent: Money;
  /** Geplante, noch nicht gebuchte Ausgaben im Monat (Prognose). */
  planned: Money;
  used: Money;
  left: Money;
  percent: number;
  level: BudgetLevel;
  /** Prognose inkl. geplanter Ausgaben. */
  forecastLevel: BudgetLevel;
}

export interface GoalRow {
  id: string;
  name: string;
  kind: GoalKind;
  target_minor: number;
  target_date: string | null;
  monthly_minor: number | null;
  account_id: string | null;
  is_archived: number;
  notes: string | null;
  version: number;
}

export interface Goal extends GoalRow {
  target: Money;
  saved: Money;
  monthly: Money | null;
  account_name: string | null;
  progress: ReturnType<typeof goalProgress>;
}

export interface GoalEntry {
  id: string;
  goal_id: string;
  entry_date: string;
  amount: Money;
  notes: string | null;
}

export interface BudgetInput {
  categoryId: string | null;
  amount: Money;
  warnPercent?: number;
  notes?: string | null;
}

export interface GoalInput {
  name: string;
  kind: GoalKind;
  target: Money;
  targetDate?: string | null;
  monthly?: Money | null;
  accountId?: string | null;
  notes?: string | null;
}

export class Planning {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
    private readonly ledger: Ledger,
  ) {}

  // ---------- Budgets ----------
  private async validateBudget(b: BudgetInput, exceptId?: string) {
    if (b.amount.minor <= 0n) throw new PlanningError('Das Budget muss größer als 0 sein');
    const warn = b.warnPercent ?? 80;
    if (!Number.isInteger(warn) || warn < 1 || warn > 100) throw new PlanningError('Warnschwelle zwischen 1 und 100 %');
    if (b.categoryId) {
      const cat = (await this.ledger.categories('ausgabe')).find((c) => c.id === b.categoryId);
      if (!cat) throw new PlanningError('Budgets gibt es nur für Ausgabenkategorien');
    }
    const dup = await this.db.query<{ id: string }>(
      'SELECT id FROM plan_budget WHERE deleted_at IS NULL AND category_id IS ? AND id IS NOT ?', [b.categoryId, exceptId ?? null]);
    if (dup.length) throw new PlanningError(b.categoryId ? 'Für diese Kategorie gibt es schon ein Budget' : 'Es gibt schon ein Gesamtbudget');
    return warn;
  }

  async createBudget(b: BudgetInput): Promise<string> {
    const warn = await this.validateBudget(b);
    return this.store.create('plan_budget', { category_id: b.categoryId, amount_minor: toDb(b.amount), warn_percent: warn, notes: clean(b.notes) });
  }

  async updateBudget(id: string, b: BudgetInput & { active?: boolean }, version?: number) {
    const warn = await this.validateBudget(b, id);
    await this.store.update('plan_budget', id, {
      category_id: b.categoryId, amount_minor: toDb(b.amount), warn_percent: warn, notes: clean(b.notes), is_active: b.active === false ? 0 : 1,
    }, version);
  }

  deleteBudget(id: string) {
    return this.store.softDelete('plan_budget', id);
  }

  /** Budgets eines Monats (YYYY-MM) mit Verbrauch aus dem Haushaltsbuch. */
  async budgets(month: string): Promise<Budget[]> {
    const { from, to } = monthRange(month);
    const rows = await this.db.query<BudgetRow>('SELECT * FROM plan_budget WHERE deleted_at IS NULL ORDER BY category_id IS NOT NULL, created_at');
    if (rows.length === 0) return [];
    const [cats, byCat, totals, planned] = await Promise.all([
      this.ledger.categories('ausgabe'),
      this.ledger.totalsByCategory(from, to),
      this.ledger.totals(from, to),
      this.ledger.transactions({ from, to, status: 'geplant', kind: 'ausgabe' }),
    ]);
    return rows.map((r) => {
      const limit = money(r.amount_minor);
      const spent = r.category_id === null
        ? totals.expense
        : byCat.find((c) => c.kind === 'ausgabe' && c.categoryId === r.category_id)?.total ?? money(0);
      const plannedMinor = planned.filter((t) => r.category_id === null || t.category_id === r.category_id).reduce((s, t) => s + t.amount.minor, 0n);
      const st = budgetStatus(limit, spent, r.warn_percent);
      const fc = budgetStatus(limit, money(spent.minor + plannedMinor), r.warn_percent);
      const name = r.category_id === null ? 'Gesamtbudget (alle Ausgaben)' : cats.find((c) => c.id === r.category_id)?.name ?? 'Gelöschte Kategorie';
      return { ...r, name, limit, spent, planned: money(plannedMinor), ...st, forecastLevel: fc.level };
    });
  }

  // ---------- Sparziele und Rücklagen ----------
  private async validateGoal(g: GoalInput) {
    const name = clean(g.name);
    if (!name) throw new PlanningError('Name fehlt');
    if (!(g.kind in GOAL_KIND_LABEL)) throw new PlanningError('Unbekannte Art');
    if (g.target.minor <= 0n) throw new PlanningError('Der Zielbetrag muss größer als 0 sein');
    if (g.targetDate && !DATE.test(g.targetDate)) throw new PlanningError('Ungültiges Zieldatum');
    if (g.monthly && g.monthly.minor < 0n) throw new PlanningError('Die Monatsrate darf nicht negativ sein');
    if (g.accountId && !(await this.ledger.accounts({ includeArchived: true })).some((a) => a.id === g.accountId)) throw new PlanningError('Konto nicht gefunden');
    return name;
  }

  async createGoal(g: GoalInput): Promise<string> {
    const name = await this.validateGoal(g);
    const n = (await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM plan_goal'))[0]?.n ?? 0;
    return this.store.create('plan_goal', {
      name, kind: g.kind, target_minor: toDb(g.target), target_date: g.targetDate || null,
      monthly_minor: g.monthly && g.monthly.minor > 0n ? toDb(g.monthly) : null, account_id: g.accountId || null, notes: clean(g.notes), sort: n,
    });
  }

  async updateGoal(id: string, g: GoalInput & { archived?: boolean }, version?: number) {
    const name = await this.validateGoal(g);
    await this.store.update('plan_goal', id, {
      name, kind: g.kind, target_minor: toDb(g.target), target_date: g.targetDate || null,
      monthly_minor: g.monthly && g.monthly.minor > 0n ? toDb(g.monthly) : null, account_id: g.accountId || null, notes: clean(g.notes),
      is_archived: g.archived ? 1 : 0,
    }, version);
  }

  deleteGoal(id: string) {
    return this.store.softDelete('plan_goal', id);
  }

  async goals(today: string, opts: { includeArchived?: boolean } = {}): Promise<Goal[]> {
    const rows = await this.db.query<GoalRow & { saved: number | null }>(`
      SELECT g.*, (SELECT SUM(e.amount_minor) FROM plan_goal_entry e WHERE e.goal_id = g.id AND e.deleted_at IS NULL) AS saved
      FROM plan_goal g WHERE g.deleted_at IS NULL ${opts.includeArchived ? '' : 'AND g.is_archived = 0'} ORDER BY g.is_archived, g.sort, g.created_at`);
    const accounts = rows.some((r) => r.account_id) ? await this.ledger.accounts({ includeArchived: true }) : [];
    return rows.map(({ saved, ...r }) => {
      const target = money(r.target_minor);
      const s = money(saved ?? 0);
      const monthly = r.monthly_minor ? money(r.monthly_minor) : null;
      return {
        ...r, target, saved: s, monthly,
        account_name: accounts.find((a) => a.id === r.account_id)?.name ?? null,
        progress: goalProgress(target, s, r.target_date, monthly, today),
      };
    });
  }

  /** Einzahlung (positiv) oder Entnahme (negativ) für einen Topf. Entnahmen dürfen den Topf nicht ins Minus bringen. */
  async addGoalEntry(goalId: string, date: string, amount: Money, notes?: string | null): Promise<string> {
    if (!DATE.test(date)) throw new PlanningError('Ungültiges Datum');
    if (amount.minor === 0n) throw new PlanningError('Bitte einen Betrag eingeben');
    const [g] = await this.db.query<{ saved: number | null }>(
      'SELECT (SELECT SUM(amount_minor) FROM plan_goal_entry WHERE goal_id = g.id AND deleted_at IS NULL) AS saved FROM plan_goal g WHERE g.id = ? AND g.deleted_at IS NULL', [goalId]);
    if (!g) throw new PlanningError('Topf nicht gefunden');
    if (BigInt(g.saved ?? 0) + amount.minor < 0n) throw new PlanningError('Die Entnahme ist größer als der Stand des Topfs');
    return this.store.create('plan_goal_entry', { goal_id: goalId, entry_date: date, amount_minor: toDb(amount), notes: clean(notes) });
  }

  async deleteGoalEntry(id: string) {
    const [e] = await this.db.query<{ goal_id: string; amount_minor: number }>('SELECT goal_id, amount_minor FROM plan_goal_entry WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!e) return;
    if (e.amount_minor > 0) {
      const [g] = await this.db.query<{ saved: number | null }>('SELECT SUM(amount_minor) AS saved FROM plan_goal_entry WHERE goal_id = ? AND deleted_at IS NULL', [e.goal_id]);
      if (BigInt(g?.saved ?? 0) - BigInt(e.amount_minor) < 0n) throw new PlanningError('Erst die späteren Entnahmen löschen');
    }
    await this.store.softDelete('plan_goal_entry', id);
  }

  async goalEntries(goalId: string): Promise<GoalEntry[]> {
    const rows = await this.db.query<{ id: string; goal_id: string; entry_date: string; amount_minor: number; notes: string | null }>(
      'SELECT id, goal_id, entry_date, amount_minor, notes FROM plan_goal_entry WHERE goal_id = ? AND deleted_at IS NULL ORDER BY entry_date DESC, created_at DESC', [goalId]);
    return rows.map((r) => ({ ...r, amount: money(r.amount_minor) }));
  }

  /**
   * Aufteilung verknüpfter Konten: Kontostand, davon in Töpfen, frei verfügbar.
   * Ein negativer freier Betrag heißt: Die Töpfe sind durch das Konto nicht gedeckt.
   */
  async allocation(today: string) {
    const goals = await this.goals(today);
    const linked = goals.filter((g) => g.account_id);
    if (!linked.length) return [];
    const accounts = await this.ledger.accounts({ includeArchived: true });
    return accounts.filter((a) => linked.some((g) => g.account_id === a.id)).map((a) => {
      const allocated = linked.filter((g) => g.account_id === a.id).reduce((s, g) => s + g.saved.minor, 0n);
      return { accountId: a.id, name: a.name, balance: a.balance, allocated: money(allocated), free: money(a.balance.minor - allocated) };
    });
  }
}
