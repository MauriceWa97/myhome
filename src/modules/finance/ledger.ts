import type { SqlDatabase, SqlValue, Statement } from '../../core/db/types';
import { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, negate, type Money } from '../../core/money';
import { uuidv7, nowIso } from '../../core/ids';
import type { ImportRow } from './csvImport';
import { addDays, monthlyEquivalent, nextOnOrAfter, occurrences, type Interval } from './recurrence';
import { categorize, validateRule, DEFAULT_CATEGORIES, type CategoryRule, type CategoryRuleDef, type CategoryMatch } from './categorize';

/** Haushaltsbuch (Modul 02): Konten, Buchungen, Soll/Ist, Umbuchungen. */

export type AccountKind = 'giro' | 'bargeld' | 'spar' | 'depot' | 'kreditkarte' | 'sonstiges';
export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  giro: 'Girokonto',
  bargeld: 'Bargeld',
  spar: 'Sparkonto',
  depot: 'Depot',
  kreditkarte: 'Kreditkarte',
  sonstiges: 'Sonstiges',
};

export type TxStatus = 'geplant' | 'tatsaechlich';
export const TX_STATUS_LABEL: Record<TxStatus, string> = { geplant: 'geplant', tatsaechlich: 'gebucht' };

export interface AccountRow {
  id: string;
  name: string;
  kind: AccountKind;
  opening_balance_minor: number;
  opening_date: string;
  institution: string | null;
  iban_last4: string | null;
  notes: string | null;
  is_archived: number;
  sort: number;
  version: number;
}

export interface Account extends AccountRow {
  /** Kontostand nur aus tatsächlichen Buchungen (bis heute und künftig gebuchte eingeschlossen). */
  balance: Money;
  /** Kontostand einschließlich geplanter Buchungen. */
  plannedBalance: Money;
}

export interface TxRow {
  id: string;
  account_id: string;
  booking_date: string;
  value_date: string | null;
  amount_minor: number;
  counterparty: string | null;
  purpose: string | null;
  category_id: string | null;
  category_name?: string | null;
  status: TxStatus;
  transfer_group_id: string | null;
  recurrence_id: string | null;
  is_tax_relevant: number;
  notes: string | null;
  category_source: 'manuell' | 'regel' | null;
  category_reason: string | null;
  category_rule_id: string | null;
  version: number;
}

export interface CategoryRow {
  id: string;
  name: string;
  kind: 'ausgabe' | 'einnahme';
  is_tax_relevant: number;
  sort: number;
  version: number;
}

export interface TxFilter {
  accountId?: string;
  from?: string;
  to?: string;
  status?: TxStatus;
  limit?: number;
  /** Freitext in Gegenpartei, Zweck, Notiz (Groß-/Kleinschreibung egal). */
  text?: string;
  /** Kategorie-ID oder 'ohne' für unkategorisierte Buchungen. */
  categoryId?: string;
  kind?: 'ausgabe' | 'einnahme' | 'umbuchung';
  taxOnly?: boolean;
  minAbs?: Money;
  maxAbs?: Money;
}

export interface MonthTotals {
  month: string; // YYYY-MM
  income: Money;
  expense: Money;
  net: Money;
}

export interface Transaction extends TxRow {
  account_name?: string;
  category_tax?: number | null;
  amount: Money;
  /** Bei Umbuchungen: das Gegenkonto. */
  counter_account_id?: string | null;
}

export class LedgerError extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function checkDate(d: string, label = 'Datum') {
  if (!DATE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) throw new LedgerError(`${label} ist ungültig`);
}
const clean = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

export interface NewTransaction {
  accountId: string;
  date: string;
  amount: Money; // Ausgabe negativ, Einnahme positiv
  counterparty?: string | null;
  purpose?: string | null;
  categoryId?: string | null;
  status?: TxStatus;
  valueDate?: string | null;
  isTaxRelevant?: boolean;
  notes?: string | null;
}

export interface NewTransfer {
  fromAccountId: string;
  toAccountId: string;
  date: string;
  amount: Money; // positiv
  purpose?: string | null;
  status?: TxStatus;
}

export class Ledger {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
  ) {}

  /** Nur lesender Zugriff (z. B. für Hinweisregeln anderer Module); Schreibversuche schlagen fehl. */
  static reader(db: SqlDatabase): Ledger {
    const inner = new EntityStore(db, 'produktiv');
    const ro = new Proxy(inner, {
      get(target, prop, recv) {
        if (prop === 'get' || prop === 'list') return Reflect.get(target, prop, recv).bind(target);
        throw new LedgerError('Nur lesender Zugriff');
      },
    });
    return new Ledger(db, ro);
  }

  // ---------- Konten ----------
  async createAccount(input: { name: string; kind: AccountKind; openingBalance?: Money; openingDate: string; institution?: string | null; ibanLast4?: string | null; notes?: string | null }): Promise<string> {
    const name = clean(input.name);
    if (!name) throw new LedgerError('Name fehlt');
    if (!(input.kind in ACCOUNT_KIND_LABEL)) throw new LedgerError('Unbekannte Kontoart');
    checkDate(input.openingDate, 'Startdatum');
    const last4 = clean(input.ibanLast4);
    if (last4 && !/^\d{4}$/.test(last4)) throw new LedgerError('Bitte nur die letzten 4 Ziffern der IBAN angeben');
    const n = (await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM fin_account'))[0]?.n ?? 0;
    return this.store.create('fin_account', {
      name, kind: input.kind, opening_balance_minor: toDb(input.openingBalance ?? money(0)), opening_date: input.openingDate,
      institution: clean(input.institution), iban_last4: last4, notes: clean(input.notes), sort: n,
    });
  }

  async updateAccount(id: string, patch: { name?: string; kind?: AccountKind; openingBalance?: Money; openingDate?: string; institution?: string | null; ibanLast4?: string | null; notes?: string | null; archived?: boolean }, version?: number) {
    const p: Record<string, SqlValue> = {};
    if (patch.name !== undefined) { const n = clean(patch.name); if (!n) throw new LedgerError('Name fehlt'); p.name = n; }
    if (patch.kind !== undefined) p.kind = patch.kind;
    if (patch.openingBalance !== undefined) p.opening_balance_minor = toDb(patch.openingBalance);
    if (patch.openingDate !== undefined) { checkDate(patch.openingDate, 'Startdatum'); p.opening_date = patch.openingDate; }
    if (patch.institution !== undefined) p.institution = clean(patch.institution);
    if (patch.ibanLast4 !== undefined) p.iban_last4 = clean(patch.ibanLast4);
    if (patch.notes !== undefined) p.notes = clean(patch.notes);
    if (patch.archived !== undefined) p.is_archived = patch.archived ? 1 : 0;
    await this.store.update('fin_account', id, p, version);
  }

  /** Konten mit Kontostand. Stand = Anfangssaldo + Buchungen ab Startdatum. */
  async accounts(opts: { includeArchived?: boolean } = {}): Promise<Account[]> {
    const rows = await this.db.query<AccountRow & { actual: number | null; planned: number | null }>(`
      SELECT a.*,
        (SELECT SUM(t.amount_minor) FROM fin_transaction t WHERE t.account_id = a.id AND t.deleted_at IS NULL AND t.status = 'tatsaechlich' AND t.booking_date >= a.opening_date) AS actual,
        (SELECT SUM(t.amount_minor) FROM fin_transaction t WHERE t.account_id = a.id AND t.deleted_at IS NULL AND t.booking_date >= a.opening_date) AS planned
      FROM fin_account a
      WHERE a.deleted_at IS NULL ${opts.includeArchived ? '' : 'AND a.is_archived = 0'}
      ORDER BY a.sort, a.name`);
    return rows.map(({ actual, planned, ...a }) => ({
      ...a,
      balance: money(a.opening_balance_minor + (actual ?? 0)),
      plannedBalance: money(a.opening_balance_minor + (planned ?? 0)),
    }));
  }

  private async requireAccount(id: string): Promise<AccountRow> {
    const a = await this.store.get<AccountRow & { deleted_at: string | null }>('fin_account', id);
    if (!a || a.deleted_at) throw new LedgerError('Konto nicht gefunden');
    return a;
  }

  // ---------- Buchungen ----------
  async addTransaction(t: NewTransaction): Promise<string> {
    await this.requireAccount(t.accountId);
    checkDate(t.date);
    if (t.valueDate) checkDate(t.valueDate, 'Wertstellung');
    if (t.amount.minor === 0n) throw new LedgerError('Betrag darf nicht 0 sein');
    const cat = t.categoryId ? await this.manualCategory(t.categoryId) : await this.autoCategory({ counterparty: clean(t.counterparty), purpose: clean(t.purpose), amountMinor: toDb(t.amount) });
    return this.store.create('fin_transaction', {
      account_id: t.accountId, booking_date: t.date, value_date: t.valueDate ?? null, amount_minor: toDb(t.amount),
      counterparty: clean(t.counterparty), purpose: clean(t.purpose), ...cat,
      status: t.status ?? 'tatsaechlich', is_tax_relevant: t.isTaxRelevant ? 1 : 0, notes: clean(t.notes),
    });
  }

  private async manualCategory(id: string) {
    const c = await this.store.get<CategoryRow & { deleted_at: string | null }>('fin_category', id);
    if (!c || c.deleted_at) throw new LedgerError('Kategorie nicht gefunden');
    return { category_id: id, category_source: 'manuell', category_reason: 'Manuell zugeordnet', category_rule_id: null } as const;
  }

  private async autoCategory(tx: { counterparty: string | null; purpose: string | null; amountMinor: number }) {
    const m = await this.match(tx);
    return m
      ? { category_id: m.categoryId, category_source: 'regel', category_reason: m.reason, category_rule_id: m.ruleId } as const
      : { category_id: null, category_source: null, category_reason: null, category_rule_id: null } as const;
  }

  /** Vorschau: welche Kategorie würde eine Regel vergeben? */
  async match(tx: { counterparty: string | null; purpose: string | null; amountMinor: number }): Promise<CategoryMatch | null> {
    const [rules, cats] = await Promise.all([this.rules(), this.categories()]);
    return categorize(tx, rules, new Map(cats.map((c) => [c.id, c.name])));
  }

  async updateTransaction(id: string, patch: Partial<Omit<NewTransaction, 'accountId'>> & { accountId?: string }, version?: number) {
    const cur = await this.store.get<TxRow>('fin_transaction', id);
    if (!cur) throw new LedgerError('Buchung nicht gefunden');
    if (cur.transfer_group_id) throw new LedgerError('Umbuchungen bitte über „Umbuchung bearbeiten“ ändern');
    const p: Record<string, SqlValue> = {};
    if (patch.accountId !== undefined) { await this.requireAccount(patch.accountId); p.account_id = patch.accountId; }
    if (patch.date !== undefined) { checkDate(patch.date); p.booking_date = patch.date; }
    if (patch.valueDate !== undefined) { if (patch.valueDate) checkDate(patch.valueDate, 'Wertstellung'); p.value_date = patch.valueDate; }
    if (patch.amount !== undefined) { if (patch.amount.minor === 0n) throw new LedgerError('Betrag darf nicht 0 sein'); p.amount_minor = toDb(patch.amount); }
    if (patch.counterparty !== undefined) p.counterparty = clean(patch.counterparty);
    if (patch.purpose !== undefined) p.purpose = clean(patch.purpose);
    if (patch.categoryId !== undefined) {
      if (patch.categoryId) Object.assign(p, await this.manualCategory(patch.categoryId));
      else if (cur.category_id) Object.assign(p, { category_id: null, category_source: null, category_reason: null, category_rule_id: null });
    }
    if (patch.status !== undefined) p.status = patch.status;
    if (patch.isTaxRelevant !== undefined) p.is_tax_relevant = patch.isTaxRelevant ? 1 : 0;
    if (patch.notes !== undefined) p.notes = clean(patch.notes);
    // Nicht manuell zugeordnete Buchungen nach Änderung erneut über Regeln kategorisieren
    const manualNow = p.category_source === 'manuell' || (cur.category_source === 'manuell' && patch.categoryId === undefined);
    if (!manualNow) {
      Object.assign(p, await this.autoCategory({
        counterparty: (p.counterparty as string | null | undefined) !== undefined ? (p.counterparty as string | null) : cur.counterparty,
        purpose: (p.purpose as string | null | undefined) !== undefined ? (p.purpose as string | null) : cur.purpose,
        amountMinor: (p.amount_minor as number | undefined) ?? cur.amount_minor,
      }));
    }
    await this.store.update('fin_transaction', id, p, version);
  }

  /** Umbuchung zwischen eigenen Konten: zwei Buchungen, gemeinsam angelegt (atomar). */
  async addTransfer(t: NewTransfer): Promise<string> {
    if (t.fromAccountId === t.toAccountId) throw new LedgerError('Quell- und Zielkonto müssen verschieden sein');
    const from = await this.requireAccount(t.fromAccountId);
    const to = await this.requireAccount(t.toAccountId);
    checkDate(t.date);
    if (t.amount.minor <= 0n) throw new LedgerError('Betrag muss größer als 0 sein');
    const group = uuidv7();
    const base = { booking_date: t.date, purpose: clean(t.purpose), status: t.status ?? 'tatsaechlich', transfer_group_id: group };
    const out = this.store.createStatements('fin_transaction', { ...base, account_id: from.id, amount_minor: toDb(negate(t.amount)), counterparty: `Umbuchung an ${to.name}` });
    const inn = this.store.createStatements('fin_transaction', { ...base, account_id: to.id, amount_minor: toDb(t.amount), counterparty: `Umbuchung von ${from.name}` });
    await this.store.batch([...out.statements, ...inn.statements]);
    return group;
  }

  async updateTransfer(groupId: string, patch: { date?: string; amount?: Money; purpose?: string | null; status?: TxStatus }) {
    const legs = await this.transferLegs(groupId);
    if (patch.date) checkDate(patch.date);
    if (patch.amount && patch.amount.minor <= 0n) throw new LedgerError('Betrag muss größer als 0 sein');
    const st: Statement[] = [];
    for (const leg of legs) {
      const p: Record<string, SqlValue> = {};
      if (patch.date !== undefined) p.booking_date = patch.date;
      if (patch.amount !== undefined) p.amount_minor = toDb(leg.amount_minor < 0 ? negate(patch.amount) : patch.amount);
      if (patch.purpose !== undefined) p.purpose = clean(patch.purpose);
      if (patch.status !== undefined) p.status = patch.status;
      st.push(...(await this.store.updateStatements('fin_transaction', leg.id, p)));
    }
    if (st.length) await this.store.batch(st);
  }

  private async transferLegs(groupId: string): Promise<TxRow[]> {
    const legs = await this.db.query<TxRow>('SELECT * FROM fin_transaction WHERE transfer_group_id = ? AND deleted_at IS NULL ORDER BY amount_minor', [groupId]);
    if (legs.length !== 2) throw new LedgerError('Umbuchung ist unvollständig');
    return legs;
  }

  /** Geplante Buchung als tatsächlich erfolgt markieren (bei Umbuchungen beide Seiten). */
  async markActual(id: string, date?: string) {
    const cur = await this.store.get<TxRow>('fin_transaction', id);
    if (!cur) throw new LedgerError('Buchung nicht gefunden');
    if (date) checkDate(date);
    if (cur.transfer_group_id) await this.updateTransfer(cur.transfer_group_id, { status: 'tatsaechlich', ...(date ? { date } : {}) });
    else await this.store.update('fin_transaction', id, { status: 'tatsaechlich', ...(date ? { booking_date: date } : {}) });
  }

  /** In den Papierkorb (Umbuchungen gemeinsam, siehe groupColumn). */
  deleteTransaction(id: string) {
    return this.store.softDelete('fin_transaction', id);
  }

  async transactions(filter: TxFilter = {}): Promise<Transaction[]> {
    const where = ['t.deleted_at IS NULL'];
    const params: SqlValue[] = [];
    if (filter.text?.trim()) {
      where.push("(lower(coalesce(t.counterparty, '') || ' ' || coalesce(t.purpose, '') || ' ' || coalesce(t.notes, '')) LIKE ? ESCAPE '\\')");
      params.push(`%${filter.text.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    }
    if (filter.categoryId === 'ohne') where.push('t.category_id IS NULL AND t.transfer_group_id IS NULL');
    else if (filter.categoryId) { where.push('t.category_id = ?'); params.push(filter.categoryId); }
    if (filter.kind === 'ausgabe') where.push('t.amount_minor < 0 AND t.transfer_group_id IS NULL');
    if (filter.kind === 'einnahme') where.push('t.amount_minor > 0 AND t.transfer_group_id IS NULL');
    if (filter.kind === 'umbuchung') where.push('t.transfer_group_id IS NOT NULL');
    if (filter.taxOnly) where.push('(t.is_tax_relevant = 1 OR c.is_tax_relevant = 1)');
    if (filter.minAbs !== undefined) { where.push('abs(t.amount_minor) >= ?'); params.push(toDb(filter.minAbs)); }
    if (filter.maxAbs !== undefined) { where.push('abs(t.amount_minor) <= ?'); params.push(toDb(filter.maxAbs)); }
    if (filter.accountId) { where.push('t.account_id = ?'); params.push(filter.accountId); }
    if (filter.from) { where.push('t.booking_date >= ?'); params.push(filter.from); }
    if (filter.to) { where.push('t.booking_date <= ?'); params.push(filter.to); }
    if (filter.status) { where.push('t.status = ?'); params.push(filter.status); }
    const limit = filter.limit ? ` LIMIT ${Math.max(1, Math.floor(filter.limit))}` : '';
    const rows = await this.db.query<TxRow & { counter_account_id: string | null }>(`
      SELECT t.*, c.name AS category_name, c.is_tax_relevant AS category_tax, a.name AS account_name,
        (SELECT o.account_id FROM fin_transaction o WHERE o.transfer_group_id = t.transfer_group_id AND o.id <> t.id AND o.deleted_at IS NULL) AS counter_account_id
      FROM fin_transaction t LEFT JOIN fin_category c ON c.id = t.category_id AND c.deleted_at IS NULL
      JOIN fin_account a ON a.id = t.account_id
      WHERE ${where.join(' AND ')}
      ORDER BY t.booking_date DESC, t.created_at DESC${limit}`, params);
    return rows.map((r) => ({ ...r, amount: money(r.amount_minor) }));
  }

  /** Einnahmen und Ausgaben eines Zeitraums. Umbuchungen und geplante Buchungen zählen nicht. */
  async totals(from: string, to: string, opts: { includePlanned?: boolean } = {}): Promise<{ income: Money; expense: Money; net: Money }> {
    const [r] = await this.db.query<{ inc: number | null; exp: number | null }>(`
      SELECT SUM(CASE WHEN amount_minor > 0 THEN amount_minor END) AS inc, SUM(CASE WHEN amount_minor < 0 THEN amount_minor END) AS exp
      FROM fin_transaction
      WHERE deleted_at IS NULL AND transfer_group_id IS NULL AND booking_date BETWEEN ? AND ? ${opts.includePlanned ? '' : "AND status = 'tatsaechlich'"}`, [from, to]);
    const inc = r?.inc ?? 0;
    const exp = r?.exp ?? 0;
    return { income: money(inc), expense: money(exp), net: money(inc + exp) };
  }

  // ---------- Kategorien ----------
  /** Legt Standardkategorien an, wenn der Datenraum noch keine hat (einmalig). */
  async ensureDefaultCategories(): Promise<boolean> {
    const n = (await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM fin_category'))[0]?.n ?? 0;
    if (n > 0) return false;
    const st: Statement[] = [];
    DEFAULT_CATEGORIES.forEach((c, i) => st.push(...this.store.createStatements('fin_category', { name: c.name, kind: c.kind, is_tax_relevant: c.tax ? 1 : 0, sort: i }).statements));
    await this.store.batch(st);
    return true;
  }

  categories(kind?: 'ausgabe' | 'einnahme'): Promise<CategoryRow[]> {
    return this.store.list<CategoryRow>('fin_category', kind ? { where: 'kind = ?', params: [kind], orderBy: 'kind, sort, name' } : { orderBy: 'kind, sort, name' });
  }

  async createCategory(input: { name: string; kind: 'ausgabe' | 'einnahme'; isTaxRelevant?: boolean }): Promise<string> {
    const name = clean(input.name);
    if (!name) throw new LedgerError('Name fehlt');
    const exists = await this.db.query('SELECT 1 FROM fin_category WHERE deleted_at IS NULL AND kind = ? AND lower(name) = lower(?)', [input.kind, name]);
    if (exists.length) throw new LedgerError('Diese Kategorie gibt es bereits');
    const n = (await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM fin_category'))[0]?.n ?? 0;
    return this.store.create('fin_category', { name, kind: input.kind, is_tax_relevant: input.isTaxRelevant ? 1 : 0, sort: n });
  }

  async updateCategory(id: string, patch: { name?: string; isTaxRelevant?: boolean }, version?: number) {
    const p: Record<string, SqlValue> = {};
    if (patch.name !== undefined) { const n = clean(patch.name); if (!n) throw new LedgerError('Name fehlt'); p.name = n; }
    if (patch.isTaxRelevant !== undefined) p.is_tax_relevant = patch.isTaxRelevant ? 1 : 0;
    await this.store.update('fin_category', id, p, version);
  }

  /** Kategorie in den Papierkorb. Buchungen behalten den Verweis und erscheinen bis zur Wiederherstellung als „Ohne Kategorie“. */
  deleteCategory(id: string) {
    return this.store.softDelete('fin_category', id);
  }

  // ---------- Regeln ----------
  async rules(): Promise<CategoryRule[]> {
    const rows = await this.db.query<{ id: string; definition: string; enabled: number }>(
      "SELECT id, definition, enabled FROM rule WHERE module = 'finance.ledger' AND kind = 'kategorie' AND deleted_at IS NULL ORDER BY created_at");
    return rows.map((r) => ({ ...(JSON.parse(r.definition) as CategoryRuleDef), id: r.id, enabled: r.enabled === 1 }));
  }

  async createRule(def: CategoryRuleDef): Promise<string> {
    const err = validateRule(def);
    if (err) throw new LedgerError(err);
    await this.manualCategory(def.categoryId);
    return this.store.create('rule', { module: 'finance.ledger', kind: 'kategorie', definition: JSON.stringify(def), enabled: 1 });
  }

  async updateRule(id: string, def: CategoryRuleDef, enabled = true) {
    const err = validateRule(def);
    if (err) throw new LedgerError(err);
    await this.store.update('rule', id, { definition: JSON.stringify(def), enabled: enabled ? 1 : 0 });
  }

  deleteRule(id: string) {
    return this.store.softDelete('rule', id);
  }

  /**
   * Wendet die Regeln erneut an. Manuell zugeordnete Kategorien bleiben immer erhalten;
   * Umbuchungen erhalten nie eine Kategorie. Gibt die Anzahl geänderter Buchungen zurück.
   */
  async applyRules(): Promise<number> {
    const [rules, cats] = await Promise.all([this.rules(), this.categories()]);
    const names = new Map(cats.map((c) => [c.id, c.name]));
    const rows = await this.db.query<TxRow>(
      "SELECT * FROM fin_transaction WHERE deleted_at IS NULL AND transfer_group_id IS NULL AND (category_source IS NULL OR category_source = 'regel')");
    const st: Statement[] = [];
    for (const r of rows) {
      const m = categorize({ counterparty: r.counterparty, purpose: r.purpose, amountMinor: r.amount_minor }, rules, names);
      const next = m ? { category_id: m.categoryId, category_source: 'regel', category_reason: m.reason, category_rule_id: m.ruleId } : { category_id: null, category_source: null, category_reason: null, category_rule_id: null };
      if (next.category_id === r.category_id && next.category_reason === r.category_reason) continue;
      st.push(...(await this.store.updateStatements('fin_transaction', r.id, next)));
    }
    if (st.length) await this.store.batch(st);
    return st.filter((s) => s.sql.startsWith('UPDATE fin_transaction')).length;
  }

  /** Summen je Kategorie (nur gebuchte, ohne Umbuchungen). */
  async totalsByCategory(from: string, to: string): Promise<{ categoryId: string | null; name: string; kind: 'ausgabe' | 'einnahme'; total: Money; count: number }[]> {
    const rows = await this.db.query<{ cid: string | null; name: string | null; total: number; n: number; sign: number }>(`
      SELECT c.id AS cid, c.name AS name, SUM(t.amount_minor) AS total, COUNT(*) AS n, CASE WHEN t.amount_minor < 0 THEN -1 ELSE 1 END AS sign
      FROM fin_transaction t LEFT JOIN fin_category c ON c.id = t.category_id AND c.deleted_at IS NULL
      WHERE t.deleted_at IS NULL AND t.transfer_group_id IS NULL AND t.status = 'tatsaechlich' AND t.booking_date BETWEEN ? AND ?
      GROUP BY c.id, sign ORDER BY SUM(t.amount_minor)`, [from, to]);
    return rows.map((r) => ({ categoryId: r.cid, name: r.name ?? 'Ohne Kategorie', kind: r.sign < 0 ? 'ausgabe' : 'einnahme', total: money(r.total), count: r.n }));
  }

  // ---------- CSV-Import ----------
  /** Vorhandene Buchungen eines Kontos für die Dublettenprüfung. */
  existingForImport(accountId: string) {
    return this.db.query<{ booking_date: string; amount_minor: number; import_hash: string | null; counterparty: string | null }>(
      "SELECT booking_date, amount_minor, import_hash, counterparty FROM fin_transaction WHERE account_id = ? AND deleted_at IS NULL AND transfer_group_id IS NULL AND status = 'tatsaechlich'", [accountId]);
  }

  /**
   * Übernimmt die ausgewählten Zeilen atomar als gebuchte Umsätze inkl. automatischer
   * Kategorisierung und legt einen Importlauf an (rückgängig machbar).
   */
  async importRows(accountId: string, rows: ImportRow[], meta: { fileName: string; profile: string | null }): Promise<{ batchId: string; imported: number }> {
    await this.requireAccount(accountId);
    const chosen = rows.filter((r) => r.selected && (r.state === 'neu' || r.state === 'moeglich'));
    const [rules, cats] = await Promise.all([this.rules(), this.categories()]);
    const names = new Map(cats.map((c) => [c.id, c.name]));
    const batch = this.store.createStatements('fin_import_batch', {
      account_id: accountId, file_name: meta.fileName.slice(0, 200), profile: meta.profile,
      rows_total: rows.length, rows_imported: chosen.length,
      rows_duplicate: rows.filter((r) => r.state === 'dublette').length,
      rows_skipped: rows.length - chosen.length - rows.filter((r) => r.state === 'dublette').length,
    });
    const st: Statement[] = [...batch.statements];
    const planned = await this.db.query<{ id: string; booking_date: string; amount_minor: number; recurrence_id: string | null; category_id: string | null }>(
      "SELECT id, booking_date, amount_minor, recurrence_id, category_id FROM fin_transaction WHERE account_id = ? AND status = 'geplant' AND transfer_group_id IS NULL AND deleted_at IS NULL ORDER BY booking_date", [accountId]);
    const replaced = new Set<string>();
    for (const r of chosen) {
      checkDate(r.date);
      const amount = money(r.amountMinor);
      // Geplante Buchung mit gleichem Betrag (±5 Tage) wird durch den echten Umsatz ersetzt
      const twin = planned.find((p) => !replaced.has(p.id) && BigInt(p.amount_minor) === r.amountMinor && Math.abs(Date.parse(p.booking_date) - Date.parse(r.date)) <= 5 * 86_400_000);
      if (twin) { replaced.add(twin.id); st.push(...this.removePlannedStatements([twin.id], 'durch Import ersetzt')); }
      const m = categorize({ counterparty: r.counterparty, purpose: r.purpose, amountMinor: toDb(amount) }, rules, names);
      const keepCat = twin?.category_id && !m ? { category_id: twin.category_id, category_source: 'regel', category_reason: 'Aus geplanter Buchung übernommen', category_rule_id: null } : null;
      st.push(...this.store.createStatements('fin_transaction', {
        recurrence_id: twin?.recurrence_id ?? null,
        account_id: accountId, booking_date: r.date, value_date: r.valueDate, amount_minor: toDb(amount),
        counterparty: clean(r.counterparty), purpose: clean(r.purpose), status: 'tatsaechlich',
        import_hash: r.hash, import_batch_id: batch.id,
        category_id: m?.categoryId ?? null, category_source: m ? 'regel' : null, category_reason: m?.reason ?? null, category_rule_id: m?.ruleId ?? null,
        ...(keepCat ?? {}),
      }).statements);
    }
    await this.store.batch(st);
    return { batchId: batch.id, imported: chosen.length };
  }

  imports() {
    return this.db.query<{ id: string; account_id: string; account_name: string; file_name: string; profile: string | null; rows_total: number; rows_imported: number; rows_duplicate: number; rows_skipped: number; created_at: string }>(`
      SELECT b.*, a.name AS account_name FROM fin_import_batch b JOIN fin_account a ON a.id = b.account_id
      WHERE b.deleted_at IS NULL ORDER BY b.created_at DESC LIMIT 50`);
  }

  /** Macht einen Import rückgängig: alle Buchungen des Laufs in den Papierkorb. */
  async undoImport(batchId: string): Promise<number> {
    const ids = await this.db.query<{ id: string }>('SELECT id FROM fin_transaction WHERE import_batch_id = ? AND deleted_at IS NULL', [batchId]);
    for (const { id } of ids) await this.store.softDelete('fin_transaction', id);
    await this.store.softDelete('fin_import_batch', batchId);
    return ids.length;
  }

  // ---------- Wiederkehrende Buchungen ----------
  /** Noch nicht gebuchte, geplante Termine endgültig entfernen (Serie geändert oder durch echten Umsatz ersetzt; protokolliert). */
  private removePlannedStatements(ids: string[], reason: string): Statement[] {
    return ids.flatMap((id) => [
      { sql: "DELETE FROM fin_transaction WHERE id = ? AND status = 'geplant'", params: [id] },
      { sql: 'DELETE FROM search_index WHERE entity_type = ? AND entity_id = ?', params: ['fin_transaction', id] },
      { sql: 'INSERT INTO change_log (entity_type, entity_id, action, changes, at, actor) VALUES (?, ?, ?, ?, ?, ?)', params: ['fin_transaction', id, 'endgültig gelöscht', JSON.stringify({ grund: reason }), nowIso(), 'system'] },
    ]);
  }

  private validateRecurrence(r: RecurrenceInput) {
    checkDate(r.startDate, 'Startdatum');
    if (r.endDate) { checkDate(r.endDate, 'Enddatum'); if (r.endDate < r.startDate) throw new LedgerError('Enddatum liegt vor dem Start'); }
    if (r.amount.minor === 0n) throw new LedgerError('Betrag darf nicht 0 sein');
    if (r.toAccountId) {
      if (r.toAccountId === r.accountId) throw new LedgerError('Quell- und Zielkonto müssen verschieden sein');
      if (r.amount.minor < 0n) throw new LedgerError('Betrag einer Umbuchung muss positiv sein');
    }
  }

  async createRecurrence(r: RecurrenceInput, today: string): Promise<string> {
    this.validateRecurrence(r);
    await this.requireAccount(r.accountId);
    if (r.toAccountId) await this.requireAccount(r.toAccountId);
    if (r.categoryId) await this.manualCategory(r.categoryId);
    const id = await this.store.create('fin_recurrence', {
      account_id: r.accountId, to_account_id: r.toAccountId ?? null, amount_minor: toDb(r.amount),
      counterparty: clean(r.counterparty), purpose: clean(r.purpose), category_id: r.toAccountId ? null : r.categoryId ?? null,
      interval: r.interval, start_date: r.startDate, end_date: r.endDate ?? null,
      // Vergangene Termine werden nicht nachträglich als „geplant“ angelegt
      next_date: r.startDate >= today ? r.startDate : nextOnOrAfter({ interval: r.interval, start: r.startDate, end: r.endDate }, today),
      auto_book: r.autoBook ? 1 : 0, notes: clean(r.notes),
    });
    await this.runRecurrences(today);
    return id;
  }

  /** Ändert eine Serie. Künftige, noch geplante Termine werden neu erzeugt; gebuchte bleiben unverändert. */
  async updateRecurrence(id: string, r: RecurrenceInput, today: string, active = true): Promise<void> {
    this.validateRecurrence(r);
    if (r.categoryId) await this.manualCategory(r.categoryId);
    const future = await this.db.query<{ id: string; transfer_group_id: string | null }>(
      "SELECT id, transfer_group_id FROM fin_transaction WHERE recurrence_id = ? AND status = 'geplant' AND booking_date >= ? AND deleted_at IS NULL", [id, today]);
    const schedule = { interval: r.interval, start: r.startDate, end: r.endDate };
    const next = r.startDate > today ? r.startDate : nextOnOrAfter(schedule, today);
    const upd = await this.store.updateStatements('fin_recurrence', id, {
      account_id: r.accountId, to_account_id: r.toAccountId ?? null, amount_minor: toDb(r.amount),
      counterparty: clean(r.counterparty), purpose: clean(r.purpose), category_id: r.toAccountId ? null : r.categoryId ?? null,
      interval: r.interval, start_date: r.startDate, end_date: r.endDate ?? null, next_date: next,
      auto_book: r.autoBook ? 1 : 0, is_active: active ? 1 : 0, notes: clean(r.notes),
    });
    await this.store.batch([...this.removePlannedStatements(future.map((f) => f.id), 'Serie geändert'), ...upd]);
    await this.runRecurrences(today);
  }

  async deleteRecurrence(id: string, today: string) {
    const future = await this.db.query<{ id: string }>(
      "SELECT id FROM fin_transaction WHERE recurrence_id = ? AND status = 'geplant' AND booking_date >= ? AND deleted_at IS NULL", [id, today]);
    await this.store.batch(this.removePlannedStatements(future.map((f) => f.id), 'Serie gelöscht'));
    await this.store.softDelete('fin_recurrence', id);
  }

  async recurrences(): Promise<Recurrence[]> {
    const rows = await this.db.query<RecurrenceRow & { category_name: string | null; account_name: string; to_account_name: string | null; next_planned: string | null }>(`
      SELECT r.*, c.name AS category_name, a.name AS account_name, b.name AS to_account_name,
        (SELECT MIN(t.booking_date) FROM fin_transaction t WHERE t.recurrence_id = r.id AND t.status = 'geplant' AND t.deleted_at IS NULL) AS next_planned
      FROM fin_recurrence r JOIN fin_account a ON a.id = r.account_id
      LEFT JOIN fin_account b ON b.id = r.to_account_id
      LEFT JOIN fin_category c ON c.id = r.category_id AND c.deleted_at IS NULL
      WHERE r.deleted_at IS NULL ORDER BY r.is_active DESC, r.next_date IS NULL, r.next_date, r.counterparty`);
    return rows.map(({ next_planned, ...r }) => ({ ...r, upcoming: next_planned ?? r.next_date, amount: money(r.amount_minor), monthly: money(monthlyEquivalent(BigInt(r.amount_minor), r.interval)) }));
  }

  /**
   * Erzeugt geplante Buchungen bis `horizonDays` in die Zukunft (Standard 62 Tage) und bucht
   * fällige Termine von Serien mit „automatisch buchen“. Idempotent: `next_date` merkt sich,
   * bis wohin erzeugt wurde; gelöschte Einzeltermine entstehen nicht neu.
   */
  async runRecurrences(today: string, horizonDays = 62): Promise<{ created: number; booked: number }> {
    checkDate(today);
    const horizon = addDays(today, horizonDays);
    const recs = await this.db.query<RecurrenceRow>("SELECT * FROM fin_recurrence WHERE deleted_at IS NULL AND is_active = 1 AND next_date IS NOT NULL AND next_date <= ?", [horizon]);
    const [rules, cats] = await Promise.all([this.rules(), this.categories()]);
    const names = new Map(cats.map((c) => [c.id, c.name]));
    let created = 0;
    for (const r of recs) {
      const schedule = { interval: r.interval, start: r.start_date, end: r.end_date };
      const dates = occurrences(schedule, r.next_date!, horizon, 120);
      const st: Statement[] = [];
      for (const date of dates) {
        if (r.to_account_id) {
          const group = uuidv7();
          const base = { booking_date: date, purpose: r.purpose, status: 'geplant', transfer_group_id: group, recurrence_id: r.id };
          const [from, to] = await Promise.all([this.store.get<AccountRow>('fin_account', r.account_id), this.store.get<AccountRow>('fin_account', r.to_account_id)]);
          st.push(...this.store.createStatements('fin_transaction', { ...base, account_id: r.account_id, amount_minor: -r.amount_minor, counterparty: r.counterparty ?? `Umbuchung an ${to?.name ?? ''}` }).statements);
          st.push(...this.store.createStatements('fin_transaction', { ...base, account_id: r.to_account_id, amount_minor: r.amount_minor, counterparty: r.counterparty ?? `Umbuchung von ${from?.name ?? ''}` }).statements);
        } else {
          const m = r.category_id ? null : categorize({ counterparty: r.counterparty, purpose: r.purpose, amountMinor: r.amount_minor }, rules, names);
          const cat = r.category_id
            ? { category_id: r.category_id, category_source: 'regel', category_reason: 'Kategorie der wiederkehrenden Buchung', category_rule_id: null }
            : { category_id: m?.categoryId ?? null, category_source: m ? 'regel' : null, category_reason: m?.reason ?? null, category_rule_id: m?.ruleId ?? null };
          st.push(...this.store.createStatements('fin_transaction', {
            account_id: r.account_id, booking_date: date, amount_minor: r.amount_minor, counterparty: r.counterparty, purpose: r.purpose,
            status: 'geplant', recurrence_id: r.id, ...cat,
          }).statements);
        }
        created++;
      }
      const after = dates.length ? addDays(dates[dates.length - 1]!, 1) : r.next_date!;
      const next = nextOnOrAfter(schedule, after > horizon ? after : addDays(horizon, 1));
      st.push({ sql: 'UPDATE fin_recurrence SET next_date = ?, updated_at = ? WHERE id = ?', params: [next, nowIso(), r.id] });
      await this.store.batch(st);
    }
    // Fällige Termine automatisch buchen (z. B. Dauerauftrag, Lastschrift ohne Import)
    const due = await this.db.query<{ id: string }>(`
      SELECT t.id FROM fin_transaction t JOIN fin_recurrence r ON r.id = t.recurrence_id
      WHERE t.status = 'geplant' AND t.deleted_at IS NULL AND r.auto_book = 1 AND t.booking_date <= ? AND (t.transfer_group_id IS NULL OR t.amount_minor < 0)`, [today]);
    for (const d of due) await this.markActual(d.id);
    return { created, booked: due.length };
  }

  /** Geplante Buchungen in der Vergangenheit (noch nicht bestätigt). */
  async overduePlanned(today: string) {
    return this.db.query<{ n: number; oldest: string | null }>(
      "SELECT COUNT(*) AS n, MIN(booking_date) AS oldest FROM fin_transaction WHERE status = 'geplant' AND deleted_at IS NULL AND booking_date < ? AND (transfer_group_id IS NULL OR amount_minor < 0)", [today]);
  }

  // ---------- Stichtage und Prognose (API für die Finanzplanung) ----------
  /** Gebuchte Kontostände zu einem Stichtag. Konten, die erst später beginnen, fehlen. */
  async balancesAt(date: string): Promise<{ accountId: string; name: string; kind: AccountKind; balance: Money }[]> {
    checkDate(date);
    const rows = await this.db.query<{ id: string; name: string; kind: AccountKind; opening_balance_minor: number; s: number | null }>(`
      SELECT a.id, a.name, a.kind, a.opening_balance_minor,
        (SELECT SUM(t.amount_minor) FROM fin_transaction t WHERE t.account_id = a.id AND t.deleted_at IS NULL AND t.status = 'tatsaechlich'
          AND t.booking_date >= a.opening_date AND t.booking_date <= ?) AS s
      FROM fin_account a WHERE a.deleted_at IS NULL AND a.opening_date <= ? ORDER BY a.sort, a.name`, [date, date]);
    return rows.map((r) => ({ accountId: r.id, name: r.name, kind: r.kind, balance: money(r.opening_balance_minor + (r.s ?? 0)) }));
  }

  /**
   * Erwartete Zahlungen (Prognose, keine Messwerte): offene geplante Buchungen bis `until`
   * (überfällige auf `today` gelegt) und künftige Serientermine, die noch nicht als geplante Buchung existieren.
   */
  async projectedFlows(today: string, until: string): Promise<ProjectedFlow[]> {
    checkDate(today); checkDate(until);
    const out: ProjectedFlow[] = [];
    const planned = await this.db.query<{ booking_date: string; account_id: string; amount_minor: number; counterparty: string | null; transfer_group_id: string | null; recurrence_id: string | null }>(`
      SELECT t.booking_date, t.account_id, t.amount_minor, t.counterparty, t.transfer_group_id, t.recurrence_id FROM fin_transaction t
      JOIN fin_account a ON a.id = t.account_id AND a.deleted_at IS NULL
      WHERE t.deleted_at IS NULL AND t.status = 'geplant' AND t.booking_date <= ? AND t.booking_date >= a.opening_date`, [until]);
    for (const p of planned) {
      out.push({ date: p.booking_date < today ? today : p.booking_date, accountId: p.account_id, amount: money(p.amount_minor), label: p.counterparty ?? '', source: 'geplant', overdue: p.booking_date < today, transfer: !!p.transfer_group_id });
    }
    const recs = await this.db.query<RecurrenceRow>("SELECT * FROM fin_recurrence WHERE deleted_at IS NULL AND is_active = 1 AND next_date IS NOT NULL AND next_date <= ?", [until]);
    const names = new Map((await this.accounts({ includeArchived: true })).map((a) => [a.id, a.name]));
    for (const r of recs) {
      const from = r.next_date! < today ? today : r.next_date!;
      for (const date of occurrences({ interval: r.interval, start: r.start_date, end: r.end_date }, from, until, 400)) {
        if (r.to_account_id) {
          out.push({ date, accountId: r.account_id, amount: money(-r.amount_minor), label: r.counterparty ?? `Umbuchung an ${names.get(r.to_account_id) ?? ''}`, source: 'serie', overdue: false, transfer: true });
          out.push({ date, accountId: r.to_account_id, amount: money(r.amount_minor), label: r.counterparty ?? `Umbuchung von ${names.get(r.account_id) ?? ''}`, source: 'serie', overdue: false, transfer: true });
        } else {
          out.push({ date, accountId: r.account_id, amount: money(r.amount_minor), label: r.counterparty ?? '', source: 'serie', overdue: false, transfer: false });
        }
      }
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  // ---------- Berichte ----------
  /** Einnahmen/Ausgaben je Monat eines Jahres (nur gebucht, ohne Umbuchungen); alle 12 Monate. */
  async monthlyTotals(year: number): Promise<MonthTotals[]> {
    const rows = await this.db.query<{ m: string; inc: number | null; exp: number | null }>(`
      SELECT substr(booking_date, 1, 7) AS m,
        SUM(CASE WHEN amount_minor > 0 THEN amount_minor END) AS inc, SUM(CASE WHEN amount_minor < 0 THEN amount_minor END) AS exp
      FROM fin_transaction WHERE deleted_at IS NULL AND transfer_group_id IS NULL AND status = 'tatsaechlich' AND booking_date BETWEEN ? AND ?
      GROUP BY m`, [`${year}-01-01`, `${year}-12-31`]);
    return Array.from({ length: 12 }, (_, i) => {
      const month = `${year}-${String(i + 1).padStart(2, '0')}`;
      const r = rows.find((x) => x.m === month);
      const inc = r?.inc ?? 0;
      const exp = r?.exp ?? 0;
      return { month, income: money(inc), expense: money(exp), net: money(inc + exp) };
    });
  }

  /** Summe steuerlich relevanter Buchungen (Buchung oder Kategorie markiert). */
  async taxRelevantTotals(from: string, to: string): Promise<{ income: Money; expense: Money; count: number }> {
    const [r] = await this.db.query<{ inc: number | null; exp: number | null; n: number }>(`
      SELECT SUM(CASE WHEN t.amount_minor > 0 THEN t.amount_minor END) AS inc, SUM(CASE WHEN t.amount_minor < 0 THEN t.amount_minor END) AS exp, COUNT(*) AS n
      FROM fin_transaction t LEFT JOIN fin_category c ON c.id = t.category_id AND c.deleted_at IS NULL
      WHERE t.deleted_at IS NULL AND t.transfer_group_id IS NULL AND t.status = 'tatsaechlich' AND t.booking_date BETWEEN ? AND ?
        AND (t.is_tax_relevant = 1 OR c.is_tax_relevant = 1)`, [from, to]);
    return { income: money(r?.inc ?? 0), expense: money(r?.exp ?? 0), count: r?.n ?? 0 };
  }
}


export interface RecurrenceInput {
  accountId: string;
  /** Gesetzt: wiederkehrende Umbuchung (z. B. Sparplan). */
  toAccountId?: string | null;
  amount: Money;
  counterparty?: string | null;
  purpose?: string | null;
  categoryId?: string | null;
  interval: Interval;
  startDate: string;
  endDate?: string | null;
  autoBook?: boolean;
  notes?: string | null;
}

export interface ProjectedFlow {
  date: string;
  accountId: string;
  amount: Money;
  label: string;
  source: 'geplant' | 'serie';
  /** Geplante Buchung mit Datum vor heute (auf heute gelegt). */
  overdue: boolean;
  transfer: boolean;
}

export interface RecurrenceRow {
  id: string;
  account_id: string;
  to_account_id: string | null;
  amount_minor: number;
  counterparty: string | null;
  purpose: string | null;
  category_id: string | null;
  interval: Interval;
  start_date: string;
  end_date: string | null;
  next_date: string | null;
  auto_book: number;
  is_active: number;
  notes: string | null;
  version: number;
}

export interface Recurrence extends RecurrenceRow {
  category_name: string | null;
  account_name: string;
  to_account_name: string | null;
  amount: Money;
  /** Monatlicher Gegenwert (Fixkosten). */
  monthly: Money;
  /** Nächster offener Termin (geplant, auch überfällig) oder nächster noch nicht erzeugter. */
  upcoming: string | null;
}
