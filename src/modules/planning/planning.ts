import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';
import type { AccountKind, Ledger, ProjectedFlow } from '../finance/ledger';
import { addDays, nthOccurrence, INTERVAL_LABEL, type Interval } from '../finance/recurrence';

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
const roundHalf = (a: bigint, b: bigint) => (2n * a + b) / (2n * b);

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

export type AssetKind = 'depot' | 'altersvorsorge' | 'immobilie' | 'fahrzeug' | 'sonstiges' | 'kredit';
export const ASSET_KIND_LABEL: Record<AssetKind, string> = {
  depot: 'Depot / Wertpapiere', altersvorsorge: 'Altersvorsorge', immobilie: 'Immobilie', fahrzeug: 'Fahrzeug', sonstiges: 'Sonstiger Wert', kredit: 'Kredit / Schulden',
};
/** Konten, die standardmäßig als verfügbares Geld zählen. */
export const LIQUID_KINDS: AccountKind[] = ['giro', 'bargeld', 'kreditkarte'];

export interface AssetRow {
  id: string;
  name: string;
  kind: AssetKind;
  institution: string | null;
  notes: string | null;
  is_archived: number;
  version: number;
}

export interface Asset extends AssetRow {
  /** Letzter erfasster Wert (bei Krediten: Restschuld, positiv). */
  value: Money | null;
  value_date: string | null;
  /** Vorheriger Wert für die Veränderung. */
  previous: Money | null;
  isLiability: boolean;
}

export interface AssetValue {
  id: string;
  value_date: string;
  value: Money;
  source: string;
  notes: string | null;
}

/** Monatsende (YYYY-MM-DD) eines Monats relativ zu today: offset 0 = laufender Monat (dann today). */
export function monthEnds(today: string, months: number): string[] {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const out: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const t = y * 12 + (m - 1) - i;
    const yy = Math.floor(t / 12);
    const mm = (t % 12) + 1;
    const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const end = `${yy}-${String(mm).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
    out.push(end > today ? today : end);
  }
  return out;
}

export interface LiquidityPoint { date: string; balance: Money }

/** Verlauf des verfügbaren Geldes aus Startstand und erwarteten Zahlungen (Prognose). */
export function liquiditySeries(start: Money, today: string, flows: ProjectedFlow[]) {
  let bal = start.minor;
  const points: LiquidityPoint[] = [{ date: today, balance: start }];
  let lowest: LiquidityPoint = { date: today, balance: start };
  for (const f of flows) {
    bal += f.amount.minor;
    const last = points[points.length - 1]!;
    if (last.date === f.date) last.balance = money(bal);
    else points.push({ date: f.date, balance: money(bal) });
  }
  for (const p of points) if (p.balance.minor < lowest.balance.minor) lowest = p;
  return { points, lowest, end: money(bal) };
}

export interface InstallmentRow {
  id: string;
  created_at: string;
  name: string;
  rate_minor: number;
  rate_count: number;
  last_rate_minor: number | null;
  interval: Interval;
  first_date: string;
  account_id: string | null;
  recurrence_id: string | null;
  last_transaction_id: string | null;
  is_archived: number;
  notes: string | null;
  version: number;
}

/** Termine, Gesamtbetrag und Stand eines Ratenplans zum Stichtag (fällige Raten gelten laut Plan als bezahlt). */
export function installmentStatus(r: Pick<InstallmentRow, 'rate_minor' | 'rate_count' | 'last_rate_minor' | 'interval' | 'first_date'>, asOf: string) {
  const dates = Array.from({ length: r.rate_count }, (_, i) => nthOccurrence({ interval: r.interval, start: r.first_date }, i));
  const amountAt = (i: number) => BigInt(i === r.rate_count - 1 && r.last_rate_minor ? r.last_rate_minor : r.rate_minor);
  const total = dates.reduce((s, _d, i) => s + amountAt(i), 0n);
  const paidCount = dates.filter((d) => d <= asOf).length;
  const paid = dates.slice(0, paidCount).reduce((s, _d, i) => s + amountAt(i), 0n);
  return {
    dates, total: money(total), paidCount, paid: money(paid), remaining: money(total - paid),
    next: dates[paidCount] ?? null, last: dates[dates.length - 1]!, done: paidCount === r.rate_count,
  };
}

export interface Installment extends InstallmentRow {
  rate: Money;
  account_name: string | null;
  status: ReturnType<typeof installmentStatus>;
}

export interface InstallmentInput {
  name: string;
  rate: Money;
  count: number;
  lastRate?: Money | null;
  interval?: Interval;
  firstDate: string;
  /** Gesetzt: Raten als wiederkehrende Buchung im Haushaltsbuch einplanen. */
  accountId?: string | null;
  categoryId?: string | null;
  notes?: string | null;
}

export type ReceivableDirection = 'forderung' | 'schuld';
export interface ReceivableRow {
  id: string;
  direction: ReceivableDirection;
  counterparty: string;
  amount_minor: number;
  paid_minor: number;
  reason: string | null;
  entry_date: string;
  due_date: string | null;
  settled_date: string | null;
  notes: string | null;
  version: number;
}
export interface Receivable extends ReceivableRow {
  amount: Money;
  paid: Money;
  open: Money;
  overdue: boolean;
}
export interface ReceivableInput {
  direction: ReceivableDirection;
  counterparty: string;
  amount: Money;
  reason?: string | null;
  entryDate: string;
  dueDate?: string | null;
  notes?: string | null;
}

export type ScenarioKind = 'anschaffung' | 'wohnkosten';
export interface Scenario {
  id: string;
  kind: ScenarioKind;
  name: string;
  params: Record<string, unknown>;
  updated_at: string;
  version: number;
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

  // ---------- Vermögen ----------
  async createAsset(input: { name: string; kind: AssetKind; institution?: string | null; notes?: string | null; value?: Money | null; valueDate?: string }): Promise<string> {
    const name = clean(input.name);
    if (!name) throw new PlanningError('Name fehlt');
    if (!(input.kind in ASSET_KIND_LABEL)) throw new PlanningError('Unbekannte Art');
    const n = (await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM plan_asset'))[0]?.n ?? 0;
    const id = await this.store.create('plan_asset', { name, kind: input.kind, institution: clean(input.institution), notes: clean(input.notes), sort: n });
    if (input.value && input.valueDate) await this.addAssetValue(id, input.valueDate, input.value);
    return id;
  }

  async updateAsset(id: string, input: { name: string; kind: AssetKind; institution?: string | null; notes?: string | null; archived?: boolean }, version?: number) {
    const name = clean(input.name);
    if (!name) throw new PlanningError('Name fehlt');
    if (!(input.kind in ASSET_KIND_LABEL)) throw new PlanningError('Unbekannte Art');
    await this.store.update('plan_asset', id, { name, kind: input.kind, institution: clean(input.institution), notes: clean(input.notes), is_archived: input.archived ? 1 : 0 }, version);
  }

  deleteAsset(id: string) {
    return this.store.softDelete('plan_asset', id);
  }

  /** Neuer Wertstand (manuell erfasst). Pro Tag gilt der zuletzt erfasste. */
  async addAssetValue(assetId: string, date: string, value: Money, notes?: string | null): Promise<string> {
    if (!DATE.test(date)) throw new PlanningError('Ungültiges Datum');
    if (value.minor < 0n) throw new PlanningError('Bitte den Betrag ohne Minus eingeben (Schulden als Restschuld)');
    const [a] = await this.db.query<{ id: string }>('SELECT id FROM plan_asset WHERE id = ? AND deleted_at IS NULL', [assetId]);
    if (!a) throw new PlanningError('Vermögenswert nicht gefunden');
    return this.store.create('plan_asset_value', { asset_id: assetId, value_date: date, value_minor: toDb(value), source: 'manuell', notes: clean(notes) });
  }

  deleteAssetValue(id: string) {
    return this.store.softDelete('plan_asset_value', id);
  }

  async assetValues(assetId: string): Promise<AssetValue[]> {
    const rows = await this.db.query<{ id: string; value_date: string; value_minor: number; source: string; notes: string | null }>(
      'SELECT id, value_date, value_minor, source, notes FROM plan_asset_value WHERE asset_id = ? AND deleted_at IS NULL ORDER BY value_date DESC, created_at DESC', [assetId]);
    return rows.map((r) => ({ ...r, value: money(r.value_minor) }));
  }

  /** Vermögenswerte mit dem letzten Wert bis zum Stichtag. */
  async assets(asOf: string, opts: { includeArchived?: boolean } = {}): Promise<Asset[]> {
    const rows = await this.db.query<AssetRow>(`SELECT * FROM plan_asset WHERE deleted_at IS NULL ${opts.includeArchived ? '' : 'AND is_archived = 0'} ORDER BY is_archived, kind = 'kredit', sort, name`);
    const vals = await this.db.query<{ asset_id: string; value_date: string; value_minor: number }>(
      'SELECT asset_id, value_date, value_minor FROM plan_asset_value WHERE deleted_at IS NULL AND value_date <= ? ORDER BY value_date DESC, created_at DESC', [asOf]);
    return rows.map((r) => {
      const v = vals.filter((x) => x.asset_id === r.id);
      return {
        ...r, value: v[0] ? money(v[0].value_minor) : null, value_date: v[0]?.value_date ?? null,
        previous: v[1] ? money(v[1].value_minor) : null, isLiability: r.kind === 'kredit',
      };
    });
  }

  /** Nettovermögen zu einem Stichtag: Kontostände + Vermögenswerte + offene Forderungen − Schulden, Restraten, private Schulden. */
  async netWorth(asOf: string) {
    const [balances, assets, inst, recv] = await Promise.all([
      this.ledger.balancesAt(asOf), this.assets(asOf, { includeArchived: true }), this.installmentRows(), this.receivableRows(),
    ]);
    const accounts = balances.reduce((s, b) => s + b.balance.minor, 0n);
    const assetSum = assets.filter((a) => !a.isLiability).reduce((s, a) => s + (a.value?.minor ?? 0n), 0n);
    const debt = assets.filter((a) => a.isLiability).reduce((s, a) => s + (a.value?.minor ?? 0n), 0n);
    // Restschuld besteht ab Anlage des Plans bzw. ab der ersten Rate, falls diese früher liegt (nachträglich erfasster Kauf)
    const installments = inst.filter((r) => (r.first_date < r.created_at.slice(0, 10) ? r.first_date : r.created_at.slice(0, 10)) <= asOf).reduce((s, r) => s + installmentStatus(r, asOf).remaining.minor, 0n);
    const openAt = (r: ReceivableRow) => r.entry_date <= asOf && (!r.settled_date || r.settled_date > asOf);
    const claims = recv.filter((r) => r.direction === 'forderung' && openAt(r)).reduce((s, r) => s + BigInt(r.amount_minor - r.paid_minor), 0n);
    const owed = recv.filter((r) => r.direction === 'schuld' && openAt(r)).reduce((s, r) => s + BigInt(r.amount_minor - r.paid_minor), 0n);
    const liabilities = debt + installments + owed;
    return {
      date: asOf, accounts: money(accounts), assets: money(assetSum + claims), liabilities: money(liabilities),
      installments: money(installments), receivables: money(claims), privateDebts: money(owed),
      net: money(accounts + assetSum + claims - liabilities),
    };
  }

  /** Nettovermögen zum Ende der letzten `months` Monate (laufender Monat: heute). */
  async netWorthHistory(today: string, months = 12) {
    const out = [];
    for (const d of monthEnds(today, months)) out.push(await this.netWorth(d));
    return out;
  }

  // ---------- Liquiditätsprognose ----------
  /**
   * Prognose des verfügbaren Geldes auf den gewählten Konten (Standard: Giro, Bargeld, Kreditkarte).
   * Grundlage: heutiger gebuchter Stand + geplante Buchungen + künftige Serientermine. Keine Messwerte.
   */
  async liquidity(today: string, days: number, opts: { accountIds?: string[]; kinds?: AccountKind[] } = {}) {
    if (!DATE.test(today)) throw new PlanningError('Ungültiges Datum');
    const until = addDays(today, days);
    const accounts = (await this.ledger.accounts()).filter((a) => (opts.accountIds ? opts.accountIds.includes(a.id) : (opts.kinds ?? LIQUID_KINDS).includes(a.kind)));
    const ids = new Set(accounts.map((a) => a.id));
    const start = money(accounts.reduce((s, a) => s + a.balance.minor, 0n));
    const flows = (await this.ledger.projectedFlows(today, until)).filter((f) => ids.has(f.accountId));
    // Umbuchungen zwischen zwei einbezogenen Konten heben sich auf; hier bleiben sie sichtbar, ändern aber nichts am Saldo.
    const series = liquiditySeries(start, today, flows);
    const income = flows.filter((f) => f.amount.minor > 0n && !f.transfer).reduce((s, f) => s + f.amount.minor, 0n);
    const expense = flows.filter((f) => f.amount.minor < 0n && !f.transfer).reduce((s, f) => s + f.amount.minor, 0n);
    return { accounts: accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, balance: a.balance })), start, until, flows, ...series, income: money(income), expense: money(expense) };
  }

  // ---------- Ratenpläne ----------
  private installmentRows() {
    return this.db.query<InstallmentRow>('SELECT * FROM plan_installment WHERE deleted_at IS NULL ORDER BY is_archived, first_date');
  }

  async installments(today: string): Promise<Installment[]> {
    const rows = await this.installmentRows();
    const accounts = rows.some((r) => r.account_id) ? await this.ledger.accounts({ includeArchived: true }) : [];
    return rows.map((r) => ({ ...r, rate: money(r.rate_minor), account_name: accounts.find((a) => a.id === r.account_id)?.name ?? null, status: installmentStatus(r, today) }));
  }

  /** Legt einen Ratenplan an; optional werden die Raten im Haushaltsbuch als wiederkehrende Buchung eingeplant. */
  async createInstallment(i: InstallmentInput, today: string): Promise<string> {
    const name = clean(i.name);
    if (!name) throw new PlanningError('Name fehlt');
    if (i.rate.minor <= 0n) throw new PlanningError('Die Rate muss größer als 0 sein');
    if (!Number.isInteger(i.count) || i.count < 1 || i.count > 600) throw new PlanningError('Anzahl der Raten 1 bis 600');
    if (i.lastRate && i.lastRate.minor <= 0n) throw new PlanningError('Die letzte Rate muss größer als 0 sein');
    if (!DATE.test(i.firstDate)) throw new PlanningError('Ungültiges Datum der ersten Rate');
    const interval = i.interval ?? 'monatlich';
    if (!(interval in INTERVAL_LABEL)) throw new PlanningError('Unbekannter Rhythmus');
    const lastDiffers = !!i.lastRate && i.lastRate.minor !== i.rate.minor && i.count > 1;
    let recurrenceId: string | null = null;
    let lastTx: string | null = null;
    if (i.accountId) {
      const schedule = { interval, start: i.firstDate };
      const equalCount = lastDiffers ? i.count - 1 : i.count;
      recurrenceId = await this.ledger.createRecurrence({
        accountId: i.accountId, amount: money(-i.rate.minor), counterparty: name, purpose: `Rate (${i.count} Raten)`, categoryId: i.categoryId ?? null,
        interval, startDate: i.firstDate, endDate: nthOccurrence(schedule, equalCount - 1),
      }, today);
      if (lastDiffers) {
        const lastDate = nthOccurrence(schedule, i.count - 1);
        lastTx = await this.ledger.addTransaction({
          accountId: i.accountId, date: lastDate, amount: money(-i.lastRate!.minor), counterparty: name, purpose: 'Letzte Rate', categoryId: i.categoryId ?? null,
          status: lastDate <= today ? 'tatsaechlich' : 'geplant',
        });
      }
    }
    return this.store.create('plan_installment', {
      name, rate_minor: toDb(i.rate), rate_count: i.count, last_rate_minor: lastDiffers ? toDb(i.lastRate!) : null, interval, first_date: i.firstDate,
      account_id: i.accountId || null, recurrence_id: recurrenceId, last_transaction_id: lastTx, notes: clean(i.notes),
    });
  }

  async updateInstallment(id: string, patch: { name: string; notes?: string | null; archived?: boolean }, version?: number) {
    const name = clean(patch.name);
    if (!name) throw new PlanningError('Name fehlt');
    await this.store.update('plan_installment', id, { name, notes: clean(patch.notes), is_archived: patch.archived ? 1 : 0 }, version);
  }

  /** Löscht den Plan; künftige geplante Raten im Haushaltsbuch werden entfernt, gebuchte bleiben. */
  async deleteInstallment(id: string, today: string) {
    const [r] = await this.db.query<InstallmentRow>('SELECT * FROM plan_installment WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) return;
    if (r.recurrence_id) await this.ledger.deleteRecurrence(r.recurrence_id, today);
    if (r.last_transaction_id) {
      const [t] = await this.ledger.transactions({ status: 'geplant' }).then((l) => l.filter((x) => x.id === r.last_transaction_id));
      if (t) await this.ledger.deleteTransaction(t.id);
    }
    await this.store.softDelete('plan_installment', id);
  }

  // ---------- Forderungen und Auslagen ----------
  private receivableRows() {
    return this.db.query<ReceivableRow>('SELECT * FROM plan_receivable WHERE deleted_at IS NULL ORDER BY settled_date IS NOT NULL, coalesce(due_date, entry_date)');
  }

  async receivables(today: string, opts: { includeSettled?: boolean } = {}): Promise<Receivable[]> {
    const rows = (await this.receivableRows()).filter((r) => opts.includeSettled || !r.settled_date);
    return rows.map((r) => ({
      ...r, amount: money(r.amount_minor), paid: money(r.paid_minor), open: money(r.amount_minor - r.paid_minor),
      overdue: !r.settled_date && !!r.due_date && r.due_date < today,
    }));
  }

  private validateReceivable(r: ReceivableInput) {
    const counterparty = clean(r.counterparty);
    if (!counterparty) throw new PlanningError(r.direction === 'forderung' ? 'Wer schuldet dir das Geld?' : 'Wem schuldest du das Geld?');
    if (r.direction !== 'forderung' && r.direction !== 'schuld') throw new PlanningError('Unbekannte Art');
    if (r.amount.minor <= 0n) throw new PlanningError('Der Betrag muss größer als 0 sein');
    if (!DATE.test(r.entryDate)) throw new PlanningError('Ungültiges Datum');
    if (r.dueDate && !DATE.test(r.dueDate)) throw new PlanningError('Ungültiges Fälligkeitsdatum');
    return counterparty;
  }

  async createReceivable(r: ReceivableInput): Promise<string> {
    const counterparty = this.validateReceivable(r);
    return this.store.create('plan_receivable', {
      direction: r.direction, counterparty, amount_minor: toDb(r.amount), reason: clean(r.reason), entry_date: r.entryDate, due_date: r.dueDate || null, notes: clean(r.notes),
    });
  }

  async updateReceivable(id: string, r: ReceivableInput, version?: number) {
    const counterparty = this.validateReceivable(r);
    const [cur] = await this.db.query<ReceivableRow>('SELECT * FROM plan_receivable WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!cur) throw new PlanningError('Eintrag nicht gefunden');
    if (r.amount.minor < BigInt(cur.paid_minor)) throw new PlanningError('Der Betrag ist kleiner als das bereits Bezahlte');
    const settled = r.amount.minor === BigInt(cur.paid_minor);
    await this.store.update('plan_receivable', id, {
      direction: r.direction, counterparty, amount_minor: toDb(r.amount), reason: clean(r.reason), entry_date: r.entryDate, due_date: r.dueDate || null, notes: clean(r.notes),
      settled_date: settled ? cur.settled_date ?? r.entryDate : null,
    }, version);
  }

  deleteReceivable(id: string) {
    return this.store.softDelete('plan_receivable', id);
  }

  /**
   * (Teil-)Zahlung erfassen. Optional als Buchung im Haushaltsbuch: Forderung = Einnahme, Schuld = Ausgabe.
   * Ist alles bezahlt, gilt der Eintrag als erledigt.
   */
  async payReceivable(id: string, amount: Money, date: string, bookOnAccountId?: string | null): Promise<{ settled: boolean; transactionId: string | null }> {
    if (!DATE.test(date)) throw new PlanningError('Ungültiges Datum');
    const [r] = await this.db.query<ReceivableRow>('SELECT * FROM plan_receivable WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new PlanningError('Eintrag nicht gefunden');
    if (r.settled_date) throw new PlanningError('Bereits erledigt');
    const open = BigInt(r.amount_minor - r.paid_minor);
    if (amount.minor <= 0n) throw new PlanningError('Der Betrag muss größer als 0 sein');
    if (amount.minor > open) throw new PlanningError(`Höchstens der offene Betrag (${open / 100n},${String(open % 100n).padStart(2, '0')} €)`);
    let transactionId: string | null = null;
    if (bookOnAccountId) {
      transactionId = await this.ledger.addTransaction({
        accountId: bookOnAccountId, date, amount: r.direction === 'forderung' ? amount : money(-amount.minor), counterparty: r.counterparty,
        purpose: r.reason ? `${r.direction === 'forderung' ? 'Erstattung' : 'Rückzahlung'}: ${r.reason}` : r.direction === 'forderung' ? 'Erstattung' : 'Rückzahlung',
      });
    }
    const paid = BigInt(r.paid_minor) + amount.minor;
    const settled = paid === BigInt(r.amount_minor);
    await this.store.update('plan_receivable', id, { paid_minor: Number(paid), settled_date: settled ? date : null });
    return { settled, transactionId };
  }

  // ---------- Simulationen ----------
  /** Kennzahlen aus dem Haushaltsbuch als Ausgangswerte: Durchschnitt der letzten 3 abgeschlossenen Monate. */
  async baseline(today: string, months = 3) {
    const [y, m] = today.split('-').map(Number) as [number, number];
    const endT = y * 12 + (m - 1) - 1;
    const startT = endT - (months - 1);
    const from = `${Math.floor(startT / 12)}-${String((startT % 12) + 1).padStart(2, '0')}-01`;
    const to = monthRange(`${Math.floor(endT / 12)}-${String((endT % 12) + 1).padStart(2, '0')}`).to;
    const [totals, byCat, accounts, cats] = await Promise.all([
      this.ledger.totals(from, to), this.ledger.totalsByCategory(from, to), this.ledger.accounts(), this.ledger.categories('ausgabe'),
    ]);
    const n = BigInt(months);
    const avg = (v: bigint) => money(v < 0n ? -roundHalf(-v, n) : roundHalf(v, n));
    const housingIds = new Set(cats.filter((c) => /miete|nebenkosten|wohnen/i.test(c.name)).map((c) => c.id));
    const housing = byCat.filter((c) => c.kind === 'ausgabe' && c.categoryId && housingIds.has(c.categoryId)).reduce((s, c) => s + c.total.minor, 0n);
    const liquid = accounts.filter((a) => LIQUID_KINDS.includes(a.kind)).reduce((s, a) => s + a.balance.minor, 0n);
    const savings = accounts.filter((a) => a.kind === 'spar').reduce((s, a) => s + a.balance.minor, 0n);
    return {
      from, to, months,
      avgIncome: avg(totals.income.minor), avgExpense: avg(totals.expense.minor), avgNet: avg(totals.net.minor),
      currentHousing: avg(-housing), liquid: money(liquid), savings: money(savings), available: money(liquid + savings),
    };
  }

  async scenarios(kind?: ScenarioKind): Promise<Scenario[]> {
    const rows = await this.db.query<Omit<Scenario, 'params'> & { params: string }>(
      `SELECT id, kind, name, params, updated_at, version FROM plan_scenario WHERE deleted_at IS NULL ${kind ? 'AND kind = ?' : ''} ORDER BY updated_at DESC`, kind ? [kind] : []);
    return rows.map((r) => ({ ...r, params: JSON.parse(r.params) as Record<string, unknown> }));
  }

  async saveScenario(kind: ScenarioKind, name: string, params: string, id?: string, version?: number): Promise<string> {
    const n = clean(name);
    if (!n) throw new PlanningError('Name fehlt');
    if (kind !== 'anschaffung' && kind !== 'wohnkosten') throw new PlanningError('Unbekannte Simulation');
    try { JSON.parse(params); } catch { throw new PlanningError('Ungültige Parameter'); }
    if (id) { await this.store.update('plan_scenario', id, { name: n, params }, version); return id; }
    return this.store.create('plan_scenario', { kind, name: n, params });
  }

  deleteScenario(id: string) {
    return this.store.softDelete('plan_scenario', id);
  }

  // ---------- Jahresbericht ----------
  async yearReport(year: number, today: string) {
    const from = `${year}-01-01`;
    const endOfYear = `${year}-12-31`;
    const to = endOfYear < today ? endOfYear : today;
    const [months, totals, byCat, tax, startNw, endNw] = await Promise.all([
      this.ledger.monthlyTotals(year), this.ledger.totals(from, endOfYear), this.ledger.totalsByCategory(from, endOfYear),
      this.ledger.taxRelevantTotals(from, endOfYear), this.netWorth(`${year - 1}-12-31`), this.netWorth(to),
    ]);
    const savingsRate = totals.income.minor > 0n ? Number((totals.net.minor * 1000n) / totals.income.minor) / 10 : null;
    const topExpenses = byCat.filter((c) => c.kind === 'ausgabe').slice(0, 8);
    // Budgets: Monate über Budget (bis zum aktuellen Monat)
    const lastMonth = to.slice(0, 7);
    const budgetMonths: Record<string, { name: string; over: number; warn: number; months: number }> = {};
    for (let i = 1; i <= 12; i++) {
      const mm = `${year}-${String(i).padStart(2, '0')}`;
      if (mm > lastMonth) break;
      for (const b of await this.budgets(mm)) {
        if (!b.is_active) continue;
        const e = (budgetMonths[b.id] ??= { name: b.name, over: 0, warn: 0, months: 0 });
        e.months++;
        if (b.level === 'ueberschritten') e.over++;
        else if (b.level === 'warnung') e.warn++;
      }
    }
    const goalRows = await this.db.query<{ name: string; kind: GoalKind; dep: number | null; wd: number | null }>(`
      SELECT g.name, g.kind,
        SUM(CASE WHEN e.amount_minor > 0 THEN e.amount_minor END) AS dep, SUM(CASE WHEN e.amount_minor < 0 THEN e.amount_minor END) AS wd
      FROM plan_goal g JOIN plan_goal_entry e ON e.goal_id = g.id AND e.deleted_at IS NULL AND e.entry_date BETWEEN ? AND ?
      WHERE g.deleted_at IS NULL GROUP BY g.id ORDER BY g.sort`, [from, endOfYear]);
    return {
      year, from, to, months, totals, savingsRate, topExpenses, tax,
      netWorthStart: startNw, netWorthEnd: endNw, netWorthChange: money(endNw.net.minor - startNw.net.minor),
      budgets: Object.values(budgetMonths),
      goals: goalRows.map((g) => ({ name: g.name, kind: g.kind, deposits: money(g.dep ?? 0), withdrawals: money(g.wd ?? 0) })),
    };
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
