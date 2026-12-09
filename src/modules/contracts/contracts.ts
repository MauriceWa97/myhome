import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';
import type { Ledger } from '../finance/ledger';
import { INTERVAL_LABEL, addDays, monthlyEquivalent, type Interval } from '../finance/recurrence';
import { computeNotice, consumerAlternative, validateTerms, NoticeError, type ContractTerms, type NoticeResult, type NoticeUnit, type Renewal } from './notice';

/** Verträge & Abos (Modul 04). Liest/schreibt Buchungen nur über die Haushaltsbuch-API. */

export class ContractError extends Error {}

export const CONTRACT_CATEGORY_LABEL: Record<string, string> = {
  mobilfunk: 'Mobilfunk', internet: 'Internet & Festnetz', strom: 'Strom', gas: 'Gas & Wärme', streaming: 'Streaming & Medien',
  software: 'Software & Cloud', fitness: 'Fitness & Sport', zeitung: 'Zeitung & Zeitschrift', verein: 'Verein & Mitgliedschaft',
  versicherung: 'Versicherung', miete: 'Miete & Wohnen', mobilitaet: 'Mobilität', sonstiges: 'Sonstiges',
};
export const RENEWAL_LABEL: Record<Renewal, string> = {
  verlaengerung: 'verlängert sich automatisch', unbefristet: 'unbefristet (nach Mindestlaufzeit jederzeit kündbar)', keine: 'endet automatisch',
};
export type ContractStatus = 'aktiv' | 'gekuendigt' | 'beendet';
export const STATUS_LABEL: Record<ContractStatus, string> = { aktiv: 'aktiv', gekuendigt: 'gekündigt', beendet: 'beendet' };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const de = (iso: string) => iso.split('-').reverse().join('.');

export interface ContractRow {
  id: string;
  name: string;
  provider: string | null;
  category: string;
  contract_no: string | null;
  customer_no: string | null;
  start_date: string;
  min_term_months: number;
  renewal: Renewal;
  renewal_months: number | null;
  notice_value: number;
  notice_unit: NoticeUnit;
  to_month_end: number;
  is_consumer: number;
  cost_minor: number;
  cost_interval: Interval;
  account_id: string | null;
  recurrence_id: string | null;
  ledger_category_id: string | null;
  status: ContractStatus;
  cancelled_on: string | null;
  cancellation_confirmed: number;
  end_date: string | null;
  manual_deadline: string | null;
  manual_end: string | null;
  manual_note: string | null;
  reminder_days: number;
  cancel_address: string | null;
  notes: string | null;
  version: number;
}

export interface Contract extends ContractRow {
  cost: Money;
  monthly: Money;
  computed: NoticeResult | null;
  /** Alternative nach § 309 Nr. 9 BGB (Hinweis), falls zutreffend. */
  alternative: NoticeResult | null;
  /** Gültige Frist: manuelle Korrektur vor Berechnung. */
  deadline: string | null;
  endDate: string | null;
  isManual: boolean;
  daysLeft: number | null;
  account_name: string | null;
  error: string | null;
}

export interface ContractInput {
  name: string;
  provider?: string | null;
  category?: string;
  contractNo?: string | null;
  customerNo?: string | null;
  startDate: string;
  minTermMonths: number;
  renewal: Renewal;
  renewalMonths?: number | null;
  noticeValue: number;
  noticeUnit: NoticeUnit;
  toMonthEnd?: boolean;
  consumer?: boolean;
  cost: Money;
  costInterval: Interval;
  /** Gesetzt: Kosten als wiederkehrende Buchung im Haushaltsbuch einplanen. */
  accountId?: string | null;
  ledgerCategoryId?: string | null;
  /** Erste Abbuchung (Standard: Vertragsbeginn). */
  firstPayment?: string | null;
  reminderDays?: number;
  cancelAddress?: string | null;
  notes?: string | null;
}

export function termsOf(r: Pick<ContractRow, 'start_date' | 'min_term_months' | 'renewal' | 'renewal_months' | 'notice_value' | 'notice_unit' | 'to_month_end' | 'is_consumer'>): ContractTerms {
  return {
    start: r.start_date, minTermMonths: r.min_term_months, renewal: r.renewal, renewalMonths: r.renewal_months,
    noticeValue: r.notice_value, noticeUnit: r.notice_unit, toMonthEnd: !!r.to_month_end, consumer: !!r.is_consumer,
  };
}

function dayDiff(from: string, to: string) {
  return Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86_400_000);
}

export function enrich(r: ContractRow, today: string): Omit<Contract, 'account_name'> {
  const cost = money(r.cost_minor);
  const monthly = money(monthlyEquivalent(BigInt(r.cost_minor), r.cost_interval));
  let computed: NoticeResult | null = null;
  let alternative: NoticeResult | null = null;
  let error: string | null = null;
  if (r.status === 'aktiv') {
    try {
      computed = computeNotice(termsOf(r), today);
      alternative = consumerAlternative(termsOf(r), today);
    } catch (e) { error = (e as Error).message; }
  }
  const isManual = r.status === 'aktiv' && !!(r.manual_deadline || r.manual_end);
  const deadline = r.status === 'aktiv' ? r.manual_deadline ?? computed?.deadline ?? null : null;
  const endDate = r.status === 'aktiv' ? r.manual_end ?? computed?.endDate ?? null : r.end_date;
  return { ...r, cost, monthly, computed, alternative, deadline, endDate, isManual, daysLeft: deadline ? dayDiff(today, deadline) : null, error };
}

/** Text eines Kündigungsschreibens (Vorlage, vom Nutzer zu prüfen). */
export function cancellationLetter(c: Pick<Contract, 'name' | 'provider' | 'contract_no' | 'customer_no' | 'cancel_address' | 'endDate'>, sender: { name: string; address: string }, today: string): string {
  const lines = [
    sender.name || '[Dein Name]',
    ...(sender.address || '[Deine Anschrift]').split('\n'),
    '',
    c.provider || '[Anbieter]',
    ...(c.cancel_address ? c.cancel_address.split('\n') : ['[Anschrift des Anbieters]']),
    '',
    `${de(today)}`,
    '',
    `Kündigung ${c.name}${c.contract_no ? `, Vertragsnummer ${c.contract_no}` : ''}${c.customer_no ? `, Kundennummer ${c.customer_no}` : ''}`,
    '',
    'Sehr geehrte Damen und Herren,',
    '',
    `hiermit kündige ich den oben genannten Vertrag fristgerecht${c.endDate ? ` zum ${de(c.endDate)}` : ''}, hilfsweise zum nächstmöglichen Zeitpunkt.`,
    'Einer Verlängerung oder Änderung des Vertrags widerspreche ich. Eine erteilte Einzugsermächtigung (SEPA-Lastschriftmandat) widerrufe ich zum Vertragsende.',
    '',
    'Bitte bestätigen Sie mir den Eingang der Kündigung und das Vertragsende schriftlich.',
    '',
    'Mit freundlichen Grüßen',
    '',
    sender.name || '[Dein Name]',
  ];
  return lines.join('\n');
}

export class Contracts {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
    private readonly ledger: Ledger,
  ) {}

  private validate(i: ContractInput) {
    const name = clean(i.name);
    if (!name) throw new ContractError('Name fehlt');
    if (i.cost.minor < 0n) throw new ContractError('Kosten dürfen nicht negativ sein');
    if (!(i.costInterval in INTERVAL_LABEL)) throw new ContractError('Zahlungsrhythmus ungültig');
    if (i.category && !(i.category in CONTRACT_CATEGORY_LABEL)) throw new ContractError('Kategorie ungültig');
    if (i.reminderDays !== undefined && (!Number.isInteger(i.reminderDays) || i.reminderDays < 1 || i.reminderDays > 365)) throw new ContractError('Erinnerung 1 bis 365 Tage vorher');
    try {
      validateTerms({ start: i.startDate, minTermMonths: i.minTermMonths, renewal: i.renewal, renewalMonths: i.renewalMonths, noticeValue: i.noticeValue, noticeUnit: i.noticeUnit });
    } catch (e) { if (e instanceof NoticeError) throw new ContractError(e.message); throw e; }
    if (i.firstPayment && !DATE.test(i.firstPayment)) throw new ContractError('Datum der ersten Zahlung ungültig');
    return name;
  }

  private fields(i: ContractInput, name: string) {
    return {
      name, provider: clean(i.provider), category: i.category ?? 'sonstiges', contract_no: clean(i.contractNo), customer_no: clean(i.customerNo),
      start_date: i.startDate, min_term_months: i.minTermMonths, renewal: i.renewal, renewal_months: i.renewal === 'verlaengerung' ? i.renewalMonths ?? null : null,
      notice_value: i.noticeValue, notice_unit: i.noticeUnit, to_month_end: i.toMonthEnd ? 1 : 0, is_consumer: i.consumer === false ? 0 : 1,
      cost_minor: toDb(i.cost), cost_interval: i.costInterval, ledger_category_id: i.ledgerCategoryId ?? null,
      reminder_days: i.reminderDays ?? 30, cancel_address: clean(i.cancelAddress), notes: clean(i.notes),
    };
  }

  async create(i: ContractInput, today: string): Promise<string> {
    const name = this.validate(i);
    let recurrenceId: string | null = null;
    if (i.accountId && i.cost.minor > 0n) {
      recurrenceId = await this.ledger.createRecurrence({
        accountId: i.accountId, amount: money(-i.cost.minor), counterparty: clean(i.provider) ?? name, purpose: name, categoryId: i.ledgerCategoryId ?? null,
        interval: i.costInterval, startDate: i.firstPayment || i.startDate,
      }, today);
    }
    const id = await this.store.create('con_contract', { ...this.fields(i, name), account_id: i.accountId || null, recurrence_id: recurrenceId });
    await this.store.create('con_price', { contract_id: id, valid_from: i.startDate, cost_minor: toDb(i.cost), note: 'Vertragsbeginn' });
    await this.syncDeadline(id, today);
    return id;
  }

  /** Ändert Stammdaten und Fristregeln. Kostenänderungen bitte über changePrice (mit Datum). */
  async update(id: string, i: Omit<ContractInput, 'cost' | 'accountId' | 'firstPayment'>, today: string, version?: number) {
    const cur = await this.row(id);
    const name = this.validate({ ...i, cost: money(cur.cost_minor) });
    const f = this.fields({ ...i, cost: money(cur.cost_minor) }, name);
    await this.store.update('con_contract', id, f, version);
    await this.syncDeadline(id, today);
  }

  /** Neuer Preis ab Datum; die Serie im Haushaltsbuch wird ab heute angepasst. */
  async changePrice(id: string, cost: Money, validFrom: string, today: string, note?: string | null) {
    if (cost.minor < 0n) throw new ContractError('Kosten dürfen nicht negativ sein');
    if (!DATE.test(validFrom)) throw new ContractError('Ungültiges Datum');
    const cur = await this.row(id);
    await this.store.create('con_price', { contract_id: id, valid_from: validFrom, cost_minor: toDb(cost), note: clean(note) });
    const latest = (await this.prices(id))[0]!;
    await this.store.update('con_contract', id, { cost_minor: Number(latest.cost.minor) });
    if (cur.recurrence_id && latest.cost.minor !== BigInt(cur.cost_minor)) await this.updateSeries(cur, latest.cost, today, null);
  }

  async prices(id: string) {
    const rows = await this.db.query<{ id: string; valid_from: string; cost_minor: number; note: string | null }>(
      'SELECT id, valid_from, cost_minor, note FROM con_price WHERE contract_id = ? AND deleted_at IS NULL ORDER BY valid_from DESC, created_at DESC', [id]);
    return rows.map((r) => ({ ...r, cost: money(r.cost_minor) }));
  }

  private async updateSeries(c: ContractRow, cost: Money, today: string, endDate: string | null) {
    const rec = (await this.ledger.recurrences()).find((r) => r.id === c.recurrence_id);
    if (!rec) return;
    await this.ledger.updateRecurrence(rec.id, {
      accountId: rec.account_id, amount: money(-cost.minor), counterparty: rec.counterparty, purpose: rec.purpose, categoryId: rec.category_id,
      interval: rec.interval, startDate: rec.start_date, endDate: endDate ?? rec.end_date, autoBook: !!rec.auto_book, notes: rec.notes,
    }, today, !!rec.is_active);
  }

  /** Manuelle Korrektur der Frist bzw. des Vertragsendes (Berechnung bleibt als Herleitung sichtbar). */
  async setManual(id: string, m: { deadline?: string | null; end?: string | null; note?: string | null }, today: string) {
    if (m.deadline && !DATE.test(m.deadline)) throw new ContractError('Ungültiges Fristdatum');
    if (m.end && !DATE.test(m.end)) throw new ContractError('Ungültiges Vertragsende');
    if ((m.deadline || m.end) && !clean(m.note)) throw new ContractError('Bitte kurz begründen, woher das abweichende Datum stammt');
    await this.store.update('con_contract', id, { manual_deadline: m.deadline || null, manual_end: m.end || null, manual_note: m.deadline || m.end ? clean(m.note) : null });
    await this.syncDeadline(id, today);
  }

  /** Kündigung eingetragen: Vertrag endet am Enddatum; Serie im Haushaltsbuch endet dann ebenfalls. */
  async markCancelled(id: string, cancelledOn: string, endDate: string, today: string) {
    if (!DATE.test(cancelledOn) || !DATE.test(endDate)) throw new ContractError('Ungültiges Datum');
    if (endDate < cancelledOn) throw new ContractError('Das Vertragsende liegt vor dem Kündigungsdatum');
    const cur = await this.row(id);
    await this.store.update('con_contract', id, { status: endDate < today ? 'beendet' : 'gekuendigt', cancelled_on: cancelledOn, end_date: endDate });
    if (cur.recurrence_id) await this.updateSeries(cur, money(cur.cost_minor), today, endDate);
    await this.syncDeadline(id, today);
  }

  async confirmCancellation(id: string, confirmed: boolean) {
    await this.store.update('con_contract', id, { cancellation_confirmed: confirmed ? 1 : 0 });
  }

  /** Kündigung zurücknehmen (z. B. Rückgewinnungsangebot angenommen). */
  async reactivate(id: string, today: string) {
    const cur = await this.row(id);
    await this.store.update('con_contract', id, { status: 'aktiv', cancelled_on: null, end_date: null, cancellation_confirmed: 0 });
    if (cur.recurrence_id) {
      const rec = (await this.ledger.recurrences()).find((r) => r.id === cur.recurrence_id);
      if (rec) await this.ledger.updateRecurrence(rec.id, { accountId: rec.account_id, amount: rec.amount, counterparty: rec.counterparty, purpose: rec.purpose, categoryId: rec.category_id, interval: rec.interval, startDate: rec.start_date, endDate: null, autoBook: !!rec.auto_book, notes: rec.notes }, today, !!rec.is_active);
    }
    await this.syncDeadline(id, today);
  }

  async delete(id: string, today: string) {
    const cur = await this.row(id);
    if (cur.recurrence_id) await this.ledger.deleteRecurrence(cur.recurrence_id, today);
    await this.store.softDelete('con_contract', id);
    await this.syncDeadline(id, today);
  }

  private async row(id: string): Promise<ContractRow> {
    const [r] = await this.db.query<ContractRow>('SELECT * FROM con_contract WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new ContractError('Vertrag nicht gefunden');
    return r;
  }

  async list(today: string): Promise<Contract[]> {
    const rows = await this.db.query<ContractRow>("SELECT * FROM con_contract WHERE deleted_at IS NULL ORDER BY status = 'beendet', name");
    const accounts = rows.some((r) => r.account_id) ? await this.ledger.accounts({ includeArchived: true }) : [];
    return rows.map((r) => ({ ...enrich(r, today), account_name: accounts.find((a) => a.id === r.account_id)?.name ?? null }))
      .sort((a, b) => (a.status === 'beendet' ? 1 : 0) - (b.status === 'beendet' ? 1 : 0) || (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999'));
  }

  async get(id: string, today: string): Promise<Contract> {
    return (await this.list(today)).find((c) => c.id === id) ?? (() => { throw new ContractError('Vertrag nicht gefunden'); })();
  }

  /**
   * Aktualisiert die Kern-Frist (deadline) eines Vertrags: Kündigungsfrist mit Herleitung,
   * manuelle Korrektur gekennzeichnet. Laufende Verträge rollen nach verstrichener Frist weiter.
   */
  async syncDeadline(id: string, today: string) {
    const [r] = await this.db.query<ContractRow & { deleted_at: string | null }>('SELECT * FROM con_contract WHERE id = ?', [id]);
    const existing = await this.db.query<{ id: string; date: string; basis: string; is_manual_override: number }>(
      "SELECT id, date, basis, is_manual_override FROM deadline WHERE source_module = 'contracts.contracts' AND source_id = ? AND kind = 'kuendigung' AND deleted_at IS NULL", [id]);
    const c = r && !r.deleted_at ? enrich(r, today) : null;
    if (!c || c.status !== 'aktiv' || !c.deadline) {
      for (const e of existing) await this.store.softDelete('deadline', e.id);
      return;
    }
    const basis = [
      ...(c.computed?.steps ?? []),
      ...(c.isManual ? [`Manuell korrigiert: ${c.manual_deadline ? `Frist ${de(c.manual_deadline)}` : ''}${c.manual_deadline && c.manual_end ? ', ' : ''}${c.manual_end ? `Vertragsende ${de(c.manual_end)}` : ''} – ${c.manual_note ?? ''}`] : []),
    ].join('\n');
    const fields = { kind: 'kuendigung', date: c.deadline, basis, is_manual_override: c.isManual ? 1 : 0, reminder_offsets: JSON.stringify([c.reminder_days, 7, 1]), source_module: 'contracts.contracts', source_id: id };
    if (existing[0]) {
      if (existing[0].date !== fields.date || existing[0].basis !== basis || existing[0].is_manual_override !== fields.is_manual_override) await this.store.update('deadline', existing[0].id, fields);
      for (const e of existing.slice(1)) await this.store.softDelete('deadline', e.id);
    } else await this.store.create('deadline', fields);
  }

  /** Täglich: Fristen fortschreiben, abgelaufene Kündigungen auf „beendet“ setzen. */
  async refresh(today: string) {
    const rows = await this.db.query<{ id: string; status: ContractStatus; end_date: string | null }>('SELECT id, status, end_date FROM con_contract WHERE deleted_at IS NULL');
    for (const r of rows) {
      if (r.status === 'gekuendigt' && r.end_date && r.end_date < today) await this.store.update('con_contract', r.id, { status: 'beendet' });
      await this.syncDeadline(r.id, today);
    }
  }

  /** Fixkosten aus aktiven und gekündigten (noch laufenden) Verträgen, auf den Monat umgerechnet. */
  async monthlyTotal(today: string): Promise<Money> {
    const list = await this.list(today);
    return money(list.filter((c) => c.status !== 'beendet').reduce((s, c) => s + c.monthly.minor, 0n));
  }

  /** Nächste Erinnerungstage einer Frist (für Hinweise). */
  static reminderDue(c: Pick<Contract, 'deadline' | 'reminder_days' | 'status'>, today: string): 'bald' | 'dringend' | null {
    if (c.status !== 'aktiv' || !c.deadline) return null;
    if (c.deadline < today) return null;
    if (c.deadline <= addDays(today, 7)) return 'dringend';
    if (c.deadline <= addDays(today, c.reminder_days)) return 'bald';
    return null;
  }
}
