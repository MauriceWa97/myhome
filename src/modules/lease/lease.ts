import type { SqlDatabase, SqlValue } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';
import type { Ledger } from '../finance/ledger';

/**
 * Mietwohnung (Modul 26): Mietvertrag mit Mietverlauf, Kaution, Kündigungsrechner, Nebenkostenabrechnungen,
 * Mängel und Schriftverkehr. Wohnung ist die Kern-Entität `residence`; Buchungen nur über die Haushaltsbuch-API.
 * Alle Rechtsangaben sind Orientierung nach BGB, keine Rechtsberatung.
 */

export class LeaseError extends Error {}

export type RentReason = 'vertrag' | 'erhoehung' | 'staffel' | 'index' | 'vorauszahlung' | 'minderung' | 'sonstiges';
export const RENT_REASON_LABEL: Record<RentReason, string> = { vertrag: 'Mietvertrag', erhoehung: 'Mieterhöhung', staffel: 'Staffelmiete', index: 'Indexmiete', vorauszahlung: 'Anpassung Vorauszahlung', minderung: 'Mietminderung', sonstiges: 'Sonstiges' };
export type DefectStatus = 'offen' | 'gemeldet' | 'in-bearbeitung' | 'behoben' | 'abgelehnt';
export const DEFECT_STATUS_LABEL: Record<DefectStatus, string> = { offen: 'noch nicht gemeldet', gemeldet: 'gemeldet', 'in-bearbeitung': 'in Bearbeitung', behoben: 'behoben', abgelehnt: 'abgelehnt' };
export type LetterChannel = 'brief' | 'einschreiben' | 'email' | 'telefon' | 'persoenlich' | 'portal';
export const CHANNEL_LABEL: Record<LetterChannel, string> = { brief: 'Brief', einschreiben: 'Einschreiben', email: 'E-Mail', telefon: 'Telefon', persoenlich: 'persönlich', portal: 'Mieterportal' };
export const DEPOSIT_FORM_LABEL = { konto: 'Kautionskonto', bar: 'Barkaution/Überweisung', buergschaft: 'Bürgschaft', sonstiges: 'Sonstiges' } as const;
export type DepositForm = keyof typeof DEPOSIT_FORM_LABEL;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const de = (d: string) => d.split('-').reverse().join('.');
const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const endOfMonth = (y: number, m: number) => { const ty = y + Math.floor((m - 1) / 12), tm = ((m - 1) % 12) + 1; return `${ty}-${pad(tm)}-${pad(lastDay(ty, tm))}`; };
const weekday = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay();
const WEEKDAY = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const fmt = (m: bigint) => `${(Number(m) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/** Dritter Werktag (Montag bis Samstag) eines Monats; Feiertage werden nicht berücksichtigt (früheres Datum = sichere Seite). */
export function thirdWorkday(y: number, m: number): string {
  let n = 0;
  for (let d = 1; d <= 31; d++) {
    const iso = `${y}-${pad(m)}-${pad(d)}`;
    const wd = weekday(iso);
    if (wd !== 0 && ++n === 3) return iso;
  }
  throw new Error('unreachable');
}

export interface NoticeCalc { lastDay: string; endDate: string; steps: string[] }

/**
 * Ordentliche Kündigung durch den Mieter (§ 573c Abs. 1 BGB): Zugang spätestens am dritten Werktag eines Monats,
 * Ende mit Ablauf des übernächsten Monats. Samstag zählt hier als Werktag (BGH, Urteil vom 27.04.2005, VIII ZR 206/04);
 * fällt der dritte Werktag auf einen Samstag, verschiebt § 193 BGB auf den Montag – MyHome nennt vorsichtshalber den Samstag.
 */
export function tenantNotice(today: string, fixedUntil?: string | null): NoticeCalc {
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  let ny = y, nm = m;
  let last = thirdWorkday(y, m);
  if (today > last) { nm = m + 1; if (nm > 12) { nm = 1; ny++; } last = thirdWorkday(ny, nm); }
  let end = endOfMonth(ny, nm + 2);
  const steps = [
    `Die Kündigung muss dem Vermieter spätestens am dritten Werktag eines Monats zugehen; Samstage zählen dabei als Werktag, Feiertage berücksichtigt MyHome nicht (sicherere, frühere Angabe).`,
    `Nächster solcher Tag: ${WEEKDAY[weekday(last)]}, ${de(last)}.${weekday(last) === 6 ? ' Fällt er auf einen Samstag, verschiebt sich die Frist auf Montag (§ 193 BGB); sicherer ist Zugang am Samstag.' : ''}`,
    `Dann endet das Mietverhältnis mit Ablauf des übernächsten Monats: ${de(end)} (§ 573c Abs. 1 BGB, 3 Monate für Mieter, unabhängig von der Wohndauer).`,
    'Die Kündigung braucht Schriftform mit eigenhändiger Unterschrift (§ 568 BGB); E-Mail oder Fax genügen nicht. Zugang nachweisbar machen, z. B. per Einwurf-Einschreiben oder Bote.',
  ];
  if (fixedUntil && end < fixedUntil) {
    end = fixedUntil;
    steps.push(`Laut deinen Angaben ist eine Kündigung erst zum ${de(fixedUntil)} möglich (Befristung oder Kündigungsverzicht im Vertrag) – bitte Vertrag prüfen.`);
  }
  return { lastDay: last, endDate: end, steps };
}

interface ContractRow {
  id: string; residence_id: string; landlord: string; landlord_contact: string | null; manager: string | null; manager_contact: string | null; start_date: string; fixed_until: string | null;
  ended_on: string | null; deposit_minor: number | null; deposit_paid_on: string | null; deposit_form: DepositForm | null; deposit_note: string | null; deposit_returned_minor: number | null;
  deposit_returned_on: string | null; rent_kind: 'normal' | 'staffel' | 'index'; recurrence_id: string | null; notes: string | null; version: number;
}
interface RentRow { id: string; contract_id: string; valid_from: string; cold_minor: number; utilities_minor: number; heating_minor: number; reason: RentReason; note: string | null; version: number }
export interface Rent extends RentRow { cold: Money; utilities: Money; heating: Money; total: Money }
export interface Contract extends ContractRow {
  residenceName: string; rent: Rent | null; rents: Rent[]; deposit: Money | null; depositWarning: string | null; active: boolean;
}

interface StatementRow {
  id: string; contract_id: string; period_from: string; period_to: string; received_on: string; costs_minor: number; prepaid_minor: number; due_on: string | null; settled_on: string | null;
  tx_id: string | null; objection_sent_on: string | null; notes: string | null; version: number;
}
export interface Statement extends StatementRow { costs: Money; prepaid: Money; balance: Money; kind: 'guthaben' | 'nachzahlung' | 'ausgeglichen'; deliveryLimit: string; late: boolean; objectionUntil: string; steps: string[] }

interface DefectRow {
  id: string; contract_id: string; title: string; description: string | null; room_id: string | null; noticed_on: string; reported_on: string | null; fix_by: string | null;
  status: DefectStatus; fixed_on: string | null; reduction_note: string | null; notes: string | null; version: number;
}
export interface Defect extends DefectRow { roomName: string | null; open: boolean; overdue: boolean }

interface LetterRow { id: string; contract_id: string; date: string; direction: 'ein' | 'aus'; channel: LetterChannel; subject: string; summary: string | null; answer_by: string | null; answered_on: string | null; version: number }
export interface Letter extends LetterRow { waiting: boolean; overdue: boolean }

export interface ContractInput {
  residenceId: string; landlord: string; landlordContact?: string | null; manager?: string | null; managerContact?: string | null; startDate: string; fixedUntil?: string | null;
  deposit?: Money | null; depositPaidOn?: string | null; depositForm?: DepositForm | null; depositNote?: string | null; rentKind?: 'normal' | 'staffel' | 'index'; notes?: string | null;
}
export interface RentInput { validFrom: string; cold: Money; utilities?: Money | null; heating?: Money | null; reason?: RentReason; note?: string | null }

function enrichRent(r: RentRow): Rent {
  const cold = money(r.cold_minor), utilities = money(r.utilities_minor), heating = money(r.heating_minor);
  return { ...r, cold, utilities, heating, total: money(cold.minor + utilities.minor + heating.minor) };
}

/** Nebenkostenabrechnung: Fristen nach § 556 Abs. 3 BGB. */
export function enrichStatement(r: StatementRow): Statement {
  const costs = money(r.costs_minor), prepaid = money(r.prepaid_minor);
  const bal = prepaid.minor - costs.minor;
  const to = r.period_to;
  const deliveryLimit = endOfMonth(+to.slice(0, 4), +to.slice(5, 7) + 12);
  const objectionUntil = endOfMonth(+r.received_on.slice(0, 4), +r.received_on.slice(5, 7) + 12);
  const late = r.received_on > deliveryLimit;
  const kind = bal > 0n ? 'guthaben' : bal < 0n ? 'nachzahlung' : 'ausgeglichen';
  const steps = [
    `Abrechnungszeitraum ${de(r.period_from)} bis ${de(to)}; der Vermieter muss bis ${de(deliveryLimit)} abrechnen (Ablauf des 12. Monats nach Ende des Zeitraums).`,
    late
      ? `Zugegangen am ${de(r.received_on)}, also verspätet: ${kind === 'nachzahlung' ? 'Eine Nachforderung ist grundsätzlich ausgeschlossen, außer der Vermieter hat die Verspätung nicht zu vertreten. Ein Guthaben steht dir trotzdem zu.' : 'Ein Guthaben steht dir trotzdem zu.'}`
      : `Zugegangen am ${de(r.received_on)}, also rechtzeitig.`,
    `Einwendungen spätestens bis ${de(objectionUntil)} (Ablauf des 12. Monats nach Zugang). Du darfst die Belege beim Vermieter einsehen.`,
  ];
  return { ...r, costs, prepaid, balance: money(bal), kind, deliveryLimit, late, objectionUntil, steps };
}

export class Lease {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore, private readonly ledger: Ledger | null) {}

  // ---------- Vertrag und Miete ----------
  private contractCols(i: ContractInput): Record<string, SqlValue> {
    if (!clean(i.landlord)) throw new LeaseError('Vermieter fehlt');
    if (!DATE.test(i.startDate)) throw new LeaseError('Mietbeginn fehlt oder ist ungültig');
    for (const d of [i.fixedUntil, i.depositPaidOn]) if (d && !DATE.test(d)) throw new LeaseError('Datum ungültig');
    if (i.deposit && i.deposit.minor < 0n) throw new LeaseError('Kaution darf nicht negativ sein');
    return {
      residence_id: i.residenceId, landlord: clean(i.landlord), landlord_contact: clean(i.landlordContact), manager: clean(i.manager), manager_contact: clean(i.managerContact),
      start_date: i.startDate, fixed_until: i.fixedUntil || null, deposit_minor: i.deposit ? toDb(i.deposit) : null, deposit_paid_on: i.depositPaidOn || null,
      deposit_form: i.depositForm ?? null, deposit_note: clean(i.depositNote), rent_kind: i.rentKind ?? 'normal', notes: clean(i.notes),
    };
  }
  private async requireResidence(id: string) {
    const [r] = await this.db.query<{ id: string }>('SELECT id FROM residence WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new LeaseError('Wohnung nicht gefunden');
  }

  async createContract(i: ContractInput, rent: RentInput): Promise<string> {
    await this.requireResidence(i.residenceId);
    const cols = this.contractCols(i);
    this.checkRent(rent);
    const id = await this.store.create('lease_contract', cols);
    await this.addRent(id, { ...rent, reason: 'vertrag' });
    return id;
  }
  async updateContract(id: string, i: ContractInput, version?: number) {
    await this.requireResidence(i.residenceId);
    await this.store.update('lease_contract', id, this.contractCols(i), version);
  }
  async endContract(id: string, date: string | null) {
    if (date && !DATE.test(date)) throw new LeaseError('Datum ungültig');
    await this.store.update('lease_contract', id, { ended_on: date });
  }
  async depositReturned(id: string, amount: Money | null, date: string | null) {
    if (date && !DATE.test(date)) throw new LeaseError('Datum ungültig');
    await this.store.update('lease_contract', id, { deposit_returned_minor: amount ? toDb(amount) : null, deposit_returned_on: date });
  }
  async deleteContract(id: string) {
    for (const t of ['lease_rent', 'lease_statement', 'lease_defect', 'lease_letter']) {
      for (const r of await this.db.query<{ id: string }>(`SELECT id FROM ${t} WHERE contract_id = ? AND deleted_at IS NULL`, [id])) {
        await this.store.softDelete(t, r.id);
        if (t !== 'lease_rent') await this.syncDeadline(t as 'lease_statement' | 'lease_defect' | 'lease_letter', r.id);
      }
    }
    await this.store.softDelete('lease_contract', id);
  }

  private checkRent(r: RentInput) {
    if (!DATE.test(r.validFrom)) throw new LeaseError('Gültig ab fehlt oder ist ungültig');
    for (const m of [r.cold, r.utilities, r.heating]) if (m && m.minor < 0n) throw new LeaseError('Beträge dürfen nicht negativ sein');
    if (r.cold.minor === 0n) throw new LeaseError('Kaltmiete fehlt');
  }
  async addRent(contractId: string, r: RentInput): Promise<string> {
    this.checkRent(r);
    const [dup] = await this.db.query<{ id: string }>('SELECT id FROM lease_rent WHERE contract_id = ? AND valid_from = ? AND deleted_at IS NULL', [contractId, r.validFrom]);
    if (dup) throw new LeaseError('Für dieses Datum gibt es schon einen Eintrag');
    return this.store.create('lease_rent', {
      contract_id: contractId, valid_from: r.validFrom, cold_minor: toDb(r.cold), utilities_minor: r.utilities ? toDb(r.utilities) : 0, heating_minor: r.heating ? toDb(r.heating) : 0,
      reason: r.reason ?? 'erhoehung', note: clean(r.note),
    });
  }
  async deleteRent(id: string) {
    const [r] = await this.db.query<{ contract_id: string; reason: string }>('SELECT contract_id, reason FROM lease_rent WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) return;
    const n = await this.db.query<{ id: string }>('SELECT id FROM lease_rent WHERE contract_id = ? AND deleted_at IS NULL', [r.contract_id]);
    if (n.length <= 1) throw new LeaseError('Der Vertrag braucht mindestens einen Mietbetrag');
    await this.store.softDelete('lease_rent', id);
  }

  async rents(contractId: string): Promise<Rent[]> {
    return (await this.db.query<RentRow>('SELECT * FROM lease_rent WHERE contract_id = ? AND deleted_at IS NULL ORDER BY valid_from DESC', [contractId])).map(enrichRent);
  }
  rentAt(rents: Rent[], date: string): Rent | null {
    return rents.find((r) => r.valid_from <= date) ?? rents.at(-1) ?? null;
  }

  /**
   * Hinweise zu einer Mieterhöhung auf die ortsübliche Vergleichsmiete (§ 558 BGB): Kappungsgrenze 20 % in drei Jahren
   * (in vielen Städten 15 %) und frühestens 15 Monate nach Einzug oder letzter Erhöhung wirksam. Bei Staffel- oder Indexmiete gelten andere Regeln.
   */
  async checkIncrease(contractId: string, validFrom: string, cold: Money): Promise<string[]> {
    const c = await this.contractRow(contractId);
    if (c.rent_kind !== 'normal') return [`Bei ${c.rent_kind === 'staffel' ? 'Staffelmiete' : 'Indexmiete'} gelten Kappungsgrenze und Vergleichsmiete nicht; maßgeblich ist der Vertrag.`];
    const rents = (await this.rents(contractId)).filter((r) => r.valid_from < validFrom);
    const prev = rents[0];
    if (!prev) return [];
    const out: string[] = [];
    const threeYears = `${+validFrom.slice(0, 4) - 3}${validFrom.slice(4)}`;
    const base = this.rentAt(rents, threeYears) ?? rents.at(-1)!;
    if (cold.minor > base.cold.minor) {
      const pct = Number(((cold.minor - base.cold.minor) * 10000n) / base.cold.minor) / 100;
      if (pct > 15) out.push(`Die Kaltmiete steigt gegenüber ${de(base.valid_from > threeYears ? base.valid_from : threeYears)} um ${pct.toLocaleString('de-DE')} %. Bei Erhöhungen auf die Vergleichsmiete gilt eine Kappungsgrenze von 20 % in drei Jahren, in vielen Städten 15 % (§ 558 Abs. 3 BGB). Modernisierungsumlagen zählen nicht mit.`);
    }
    const lastChange = rents.find((r) => r.reason === 'erhoehung' || r.reason === 'vertrag')!;
    const fifteen = (() => { const y = +lastChange.valid_from.slice(0, 4), m = +lastChange.valid_from.slice(5, 7) + 15; return `${y + Math.floor((m - 1) / 12)}-${pad(((m - 1) % 12) + 1)}-${lastChange.valid_from.slice(8, 10)}`; })();
    if (validFrom < fifteen) out.push(`Eine Erhöhung auf die Vergleichsmiete wird frühestens 15 Monate nach ${lastChange.reason === 'vertrag' ? 'Mietbeginn' : 'der letzten Erhöhung'} wirksam, hier also nicht vor ${de(fifteen)} (§ 558 Abs. 1 BGB).`);
    if (cold.minor > prev.cold.minor) out.push('Du musst einer Erhöhung auf die Vergleichsmiete zustimmen; Zeit hast du bis zum Ende des zweiten Monats nach Zugang des Schreibens (§ 558b BGB). Prüfe die Begründung, z. B. den Mietspiegel.');
    return out;
  }

  private async contractRow(id: string): Promise<ContractRow> {
    const [r] = await this.db.query<ContractRow>('SELECT * FROM lease_contract WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new LeaseError('Mietvertrag nicht gefunden');
    return r;
  }

  async contracts(today: string): Promise<Contract[]> {
    const rows = await this.db.query<ContractRow & { residence_name: string }>(`SELECT c.*, r.name AS residence_name FROM lease_contract c JOIN residence r ON r.id = c.residence_id
      WHERE c.deleted_at IS NULL ORDER BY c.ended_on IS NOT NULL, c.start_date DESC`);
    const out: Contract[] = [];
    for (const c of rows) {
      const rents = await this.rents(c.id);
      const rent = this.rentAt(rents, today);
      const first = rents.at(-1);
      const deposit = c.deposit_minor === null ? null : money(c.deposit_minor);
      const depositWarning = deposit && first && deposit.minor > first.cold.minor * 3n
        ? `Die Kaution ist höher als drei Monatskaltmieten (${fmt(first.cold.minor * 3n)}). Mehr darf nicht verlangt werden (§ 551 BGB); du darfst sie in drei Monatsraten zahlen.` : null;
      out.push({ ...c, residenceName: c.residence_name, rents, rent, deposit, depositWarning, active: !c.ended_on || c.ended_on >= today });
    }
    return out;
  }
  async contract(id: string, today: string): Promise<Contract> {
    const c = (await this.contracts(today)).find((x) => x.id === id);
    if (!c) throw new LeaseError('Mietvertrag nicht gefunden');
    return c;
  }
  async current(today: string): Promise<Contract | null> {
    return (await this.contracts(today)).find((c) => c.active) ?? null;
  }

  // ---------- Haushaltsbuch ----------
  /** Miete als monatliche wiederkehrende Ausgabe im Haushaltsbuch anlegen (Gesamtmiete laut aktuellem Stand). */
  async createRentRecurrence(contractId: string, accountId: string, startDate: string, today: string): Promise<string> {
    if (!this.ledger) throw new LeaseError('Modul „Haushaltsbuch“ ist ausgeschaltet');
    const c = await this.contract(contractId, today);
    if (c.recurrence_id && (await this.ledger.recurrences()).some((r) => r.id === c.recurrence_id)) throw new LeaseError('Die Miete ist schon im Haushaltsbuch angelegt');
    const rent = this.rentAt(c.rents, startDate)!;
    const id = await this.ledger.createRecurrence({ accountId, amount: money(-rent.total.minor), counterparty: c.manager ?? c.landlord, purpose: `Miete ${c.residenceName}`, interval: 'monatlich', startDate }, today);
    await this.store.update('lease_contract', contractId, { recurrence_id: id });
    return id;
  }
  /** Betrag der wiederkehrenden Mietzahlung, falls er nicht mehr zur aktuellen Miete passt. */
  async recurrenceMismatch(contractId: string, today: string): Promise<{ booked: Money; rent: Money } | null> {
    if (!this.ledger) return null;
    const c = await this.contract(contractId, today);
    if (!c.recurrence_id || !c.rent) return null;
    const r = (await this.ledger.recurrences()).find((x) => x.id === c.recurrence_id);
    if (!r) return null;
    const booked = money(-r.amount.minor);
    return booked.minor === c.rent.total.minor ? null : { booked, rent: c.rent.total };
  }
  async syncRecurrence(contractId: string, today: string) {
    if (!this.ledger) throw new LeaseError('Modul „Haushaltsbuch“ ist ausgeschaltet');
    const c = await this.contract(contractId, today);
    const r = (await this.ledger.recurrences()).find((x) => x.id === c.recurrence_id);
    if (!r || !c.rent) throw new LeaseError('Keine Mietzahlung im Haushaltsbuch gefunden');
    await this.ledger.updateRecurrence(r.id, {
      accountId: r.account_id, amount: money(-c.rent.total.minor), counterparty: r.counterparty, purpose: r.purpose, categoryId: r.category_id, interval: r.interval,
      startDate: r.start_date, endDate: r.end_date, autoBook: !!r.auto_book, notes: r.notes,
    }, today, !!r.is_active);
  }

  // ---------- Nebenkostenabrechnungen ----------
  private statementCols(i: { periodFrom: string; periodTo: string; receivedOn: string; costs: Money; prepaid: Money; dueOn?: string | null; notes?: string | null }): Record<string, SqlValue> {
    for (const d of [i.periodFrom, i.periodTo, i.receivedOn]) if (!DATE.test(d)) throw new LeaseError('Bitte Zeitraum und Zugang angeben');
    if (i.dueOn && !DATE.test(i.dueOn)) throw new LeaseError('Datum ungültig');
    if (i.periodTo < i.periodFrom) throw new LeaseError('Zeitraum: Ende vor Beginn');
    const maxEnd = (() => { const y = +i.periodFrom.slice(0, 4) + 1; return `${y}${i.periodFrom.slice(4)}`; })();
    if (i.periodTo >= maxEnd) throw new LeaseError('Ein Abrechnungszeitraum darf höchstens ein Jahr umfassen (§ 556 Abs. 3 BGB)');
    if (i.costs.minor < 0n || i.prepaid.minor < 0n) throw new LeaseError('Beträge bitte positiv eingeben');
    return { period_from: i.periodFrom, period_to: i.periodTo, received_on: i.receivedOn, costs_minor: toDb(i.costs), prepaid_minor: toDb(i.prepaid), due_on: i.dueOn || null, notes: clean(i.notes) };
  }
  async addStatement(contractId: string, i: Parameters<Lease['statementCols']>[0]): Promise<string> {
    await this.contractRow(contractId);
    const id = await this.store.create('lease_statement', { contract_id: contractId, ...this.statementCols(i) });
    await this.syncDeadline('lease_statement', id);
    return id;
  }
  async updateStatement(id: string, i: Parameters<Lease['statementCols']>[0], version?: number) {
    await this.store.update('lease_statement', id, this.statementCols(i), version);
    await this.syncDeadline('lease_statement', id);
  }
  /** Guthaben erhalten bzw. Nachzahlung bezahlt; optional im Haushaltsbuch gebucht. */
  async settleStatement(id: string, date: string, accountId?: string | null) {
    if (!DATE.test(date)) throw new LeaseError('Datum ungültig');
    const s = enrichStatement(await this.statementRow(id));
    let tx: string | null = s.tx_id;
    if (accountId && !tx && s.balance.minor !== 0n) {
      if (!this.ledger) throw new LeaseError('Modul „Haushaltsbuch“ ist ausgeschaltet');
      const [c] = await this.db.query<{ landlord: string; manager: string | null }>('SELECT landlord, manager FROM lease_contract WHERE id = ?', [s.contract_id]);
      tx = await this.ledger.addTransaction({ accountId, date, amount: s.balance, counterparty: c?.manager ?? c?.landlord ?? 'Vermieter', purpose: `Nebenkostenabrechnung ${de(s.period_from)}–${de(s.period_to)} (${s.kind === 'guthaben' ? 'Guthaben' : 'Nachzahlung'})` });
    }
    await this.store.update('lease_statement', id, { settled_on: date, tx_id: tx });
  }
  async objectionSent(id: string, date: string | null) {
    if (date && !DATE.test(date)) throw new LeaseError('Datum ungültig');
    await this.store.update('lease_statement', id, { objection_sent_on: date });
    await this.syncDeadline('lease_statement', id);
  }
  async deleteStatement(id: string) {
    await this.store.softDelete('lease_statement', id);
    await this.syncDeadline('lease_statement', id);
  }
  private async statementRow(id: string): Promise<StatementRow> {
    const [r] = await this.db.query<StatementRow>('SELECT * FROM lease_statement WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new LeaseError('Abrechnung nicht gefunden');
    return r;
  }
  async statements(contractId: string): Promise<Statement[]> {
    return (await this.db.query<StatementRow>('SELECT * FROM lease_statement WHERE contract_id = ? AND deleted_at IS NULL ORDER BY period_to DESC', [contractId])).map(enrichStatement);
  }

  // ---------- Mängel ----------
  private defectCols(i: { title: string; description?: string | null; roomId?: string | null; noticedOn: string; reportedOn?: string | null; fixBy?: string | null; reductionNote?: string | null; notes?: string | null }): Record<string, SqlValue> {
    if (!clean(i.title)) throw new LeaseError('Was ist kaputt?');
    if (!DATE.test(i.noticedOn)) throw new LeaseError('Datum ungültig');
    for (const d of [i.reportedOn, i.fixBy]) if (d && !DATE.test(d)) throw new LeaseError('Datum ungültig');
    return { title: clean(i.title), description: clean(i.description), room_id: i.roomId || null, noticed_on: i.noticedOn, reported_on: i.reportedOn || null, fix_by: i.fixBy || null, reduction_note: clean(i.reductionNote), notes: clean(i.notes) };
  }
  async addDefect(contractId: string, i: Parameters<Lease['defectCols']>[0]): Promise<string> {
    await this.contractRow(contractId);
    const cols = this.defectCols(i);
    const id = await this.store.create('lease_defect', { contract_id: contractId, ...cols, status: cols.reported_on ? 'gemeldet' : 'offen' });
    await this.syncDeadline('lease_defect', id);
    return id;
  }
  async updateDefect(id: string, i: Parameters<Lease['defectCols']>[0], version?: number) {
    const cur = await this.defectRow(id);
    const cols = this.defectCols(i);
    const status = cur.status === 'offen' && cols.reported_on ? 'gemeldet' : cur.status === 'gemeldet' && !cols.reported_on ? 'offen' : cur.status;
    await this.store.update('lease_defect', id, { ...cols, status }, version);
    await this.syncDeadline('lease_defect', id);
  }
  async setDefectStatus(id: string, status: DefectStatus, date: string) {
    if (!DATE.test(date)) throw new LeaseError('Datum ungültig');
    const cur = await this.defectRow(id);
    const patch: Record<string, SqlValue> = { status, fixed_on: status === 'behoben' ? date : null };
    if (status !== 'offen' && !cur.reported_on) patch.reported_on = date;
    await this.store.update('lease_defect', id, patch);
    await this.syncDeadline('lease_defect', id);
  }
  async deleteDefect(id: string) {
    await this.store.softDelete('lease_defect', id);
    await this.syncDeadline('lease_defect', id);
  }
  private async defectRow(id: string): Promise<DefectRow> {
    const [r] = await this.db.query<DefectRow>('SELECT * FROM lease_defect WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new LeaseError('Mangel nicht gefunden');
    return r;
  }
  async defects(contractId: string | null, today: string): Promise<Defect[]> {
    const rows = await this.db.query<DefectRow & { room_name: string | null }>(`SELECT d.*, r.name AS room_name FROM lease_defect d LEFT JOIN room r ON r.id = d.room_id AND r.deleted_at IS NULL
      JOIN lease_contract c ON c.id = d.contract_id AND c.deleted_at IS NULL
      WHERE d.deleted_at IS NULL ${contractId ? 'AND d.contract_id = ?' : ''} ORDER BY d.status IN ('behoben', 'abgelehnt'), d.noticed_on DESC`, contractId ? [contractId] : []);
    return rows.map((r) => {
      const open = r.status !== 'behoben' && r.status !== 'abgelehnt';
      return { ...r, roomName: r.room_name, open, overdue: open && !!r.fix_by && r.fix_by < today };
    });
  }

  // ---------- Schriftverkehr ----------
  private letterCols(i: { date: string; direction: 'ein' | 'aus'; channel?: LetterChannel; subject: string; summary?: string | null; answerBy?: string | null }): Record<string, SqlValue> {
    if (!clean(i.subject)) throw new LeaseError('Betreff fehlt');
    if (!DATE.test(i.date)) throw new LeaseError('Datum ungültig');
    if (i.answerBy && !DATE.test(i.answerBy)) throw new LeaseError('Datum ungültig');
    return { date: i.date, direction: i.direction, channel: i.channel ?? 'brief', subject: clean(i.subject), summary: clean(i.summary), answer_by: i.answerBy || null };
  }
  async addLetter(contractId: string, i: Parameters<Lease['letterCols']>[0], link?: { type: string; id: string }): Promise<string> {
    await this.contractRow(contractId);
    const id = await this.store.create('lease_letter', { contract_id: contractId, ...this.letterCols(i) });
    if (link) await this.store.link('lease_letter', id, link.type, link.id, 'betrifft');
    await this.syncDeadline('lease_letter', id);
    return id;
  }
  async updateLetter(id: string, i: Parameters<Lease['letterCols']>[0], version?: number) {
    await this.store.update('lease_letter', id, this.letterCols(i), version);
    await this.syncDeadline('lease_letter', id);
  }
  async answered(id: string, date: string | null) {
    if (date && !DATE.test(date)) throw new LeaseError('Datum ungültig');
    await this.store.update('lease_letter', id, { answered_on: date });
    await this.syncDeadline('lease_letter', id);
  }
  async deleteLetter(id: string) {
    await this.store.softDelete('lease_letter', id);
    await this.syncDeadline('lease_letter', id);
  }
  async letters(contractId: string, today: string, about?: { type: string; id: string }): Promise<Letter[]> {
    const rows = about
      ? await this.db.query<LetterRow>(`SELECT l.* FROM lease_letter l JOIN link k ON k.from_type = 'lease_letter' AND k.from_id = l.id AND k.to_type = ? AND k.to_id = ?
          WHERE l.contract_id = ? AND l.deleted_at IS NULL ORDER BY l.date DESC`, [about.type, about.id, contractId])
      : await this.db.query<LetterRow>('SELECT * FROM lease_letter WHERE contract_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC', [contractId]);
    return rows.map((r) => ({ ...r, waiting: !!r.answer_by && !r.answered_on, overdue: !!r.answer_by && !r.answered_on && r.answer_by < today }));
  }

  // ---------- Kern-Fristen ----------
  /** Einwendungsfrist (Abrechnung), Frist zur Mängelbeseitigung, Antwortfrist (Schriftverkehr) als Kern-`deadline`. */
  async syncDeadline(table: 'lease_statement' | 'lease_defect' | 'lease_letter', id: string) {
    const kind = table === 'lease_statement' ? 'einwendung' : table === 'lease_defect' ? 'mangel' : 'antwort';
    const existing = await this.db.query<{ id: string; date: string; basis: string }>(
      "SELECT id, date, basis FROM deadline WHERE source_module = 'home.lease' AND source_id = ? AND kind = ? AND deleted_at IS NULL", [id, kind]);
    let want: { date: string; basis: string } | null = null;
    if (table === 'lease_statement') {
      const [r] = await this.db.query<StatementRow>('SELECT * FROM lease_statement WHERE id = ? AND deleted_at IS NULL', [id]);
      if (r && !r.objection_sent_on) { const s = enrichStatement(r); want = { date: s.objectionUntil, basis: s.steps.join('\n') }; }
    } else if (table === 'lease_defect') {
      const [r] = await this.db.query<DefectRow>('SELECT * FROM lease_defect WHERE id = ? AND deleted_at IS NULL', [id]);
      if (r?.fix_by && r.status !== 'behoben' && r.status !== 'abgelehnt') want = { date: r.fix_by, basis: `Frist zur Beseitigung des Mangels „${r.title}“, gesetzt${r.reported_on ? ` mit Meldung vom ${de(r.reported_on)}` : ''}.` };
    } else {
      const [r] = await this.db.query<LetterRow>('SELECT * FROM lease_letter WHERE id = ? AND deleted_at IS NULL', [id]);
      if (r?.answer_by && !r.answered_on) want = { date: r.answer_by, basis: r.direction === 'ein' ? `Antwort auf „${r.subject}“ vom ${de(r.date)} fällig.` : `Antwort des Vermieters auf „${r.subject}“ vom ${de(r.date)} erwartet.` };
    }
    if (!want) { for (const e of existing) await this.store.softDelete('deadline', e.id); return; }
    const fields = { kind, date: want.date, basis: want.basis, is_manual_override: kind === 'einwendung' ? 0 : 1, reminder_offsets: JSON.stringify(kind === 'einwendung' ? [30, 7] : [3, 1]), source_module: 'home.lease', source_id: id };
    if (existing[0]) {
      if (existing[0].date !== want.date || existing[0].basis !== want.basis) await this.store.update('deadline', existing[0].id, fields);
      for (const e of existing.slice(1)) await this.store.softDelete('deadline', e.id);
    } else await this.store.create('deadline', fields);
  }
}
