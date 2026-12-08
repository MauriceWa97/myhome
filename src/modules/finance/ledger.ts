import type { SqlDatabase, SqlValue, Statement } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, negate, type Money } from '../../core/money';
import { uuidv7 } from '../../core/ids';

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
  is_tax_relevant: number;
  notes: string | null;
  version: number;
}

export interface Transaction extends TxRow {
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
    return this.store.create('fin_transaction', {
      account_id: t.accountId, booking_date: t.date, value_date: t.valueDate ?? null, amount_minor: toDb(t.amount),
      counterparty: clean(t.counterparty), purpose: clean(t.purpose), category_id: t.categoryId ?? null,
      status: t.status ?? 'tatsaechlich', is_tax_relevant: t.isTaxRelevant ? 1 : 0, notes: clean(t.notes),
    });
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
    if (patch.categoryId !== undefined) p.category_id = patch.categoryId;
    if (patch.status !== undefined) p.status = patch.status;
    if (patch.isTaxRelevant !== undefined) p.is_tax_relevant = patch.isTaxRelevant ? 1 : 0;
    if (patch.notes !== undefined) p.notes = clean(patch.notes);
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

  async transactions(filter: { accountId?: string; from?: string; to?: string; status?: TxStatus; limit?: number } = {}): Promise<Transaction[]> {
    const where = ['t.deleted_at IS NULL'];
    const params: SqlValue[] = [];
    if (filter.accountId) { where.push('t.account_id = ?'); params.push(filter.accountId); }
    if (filter.from) { where.push('t.booking_date >= ?'); params.push(filter.from); }
    if (filter.to) { where.push('t.booking_date <= ?'); params.push(filter.to); }
    if (filter.status) { where.push('t.status = ?'); params.push(filter.status); }
    const limit = filter.limit ? ` LIMIT ${Math.max(1, Math.floor(filter.limit))}` : '';
    const rows = await this.db.query<TxRow & { counter_account_id: string | null }>(`
      SELECT t.*, c.name AS category_name,
        (SELECT o.account_id FROM fin_transaction o WHERE o.transfer_group_id = t.transfer_group_id AND o.id <> t.id AND o.deleted_at IS NULL) AS counter_account_id
      FROM fin_transaction t LEFT JOIN fin_category c ON c.id = t.category_id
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
}
