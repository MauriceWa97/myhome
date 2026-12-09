import type { SqlDatabase, SqlValue } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';
import type { Ledger } from '../finance/ledger';
import { addDays } from '../finance/recurrence';
import { addMonths } from '../contracts/notice';
import { ContractError, type Contract, type ContractInput, type Contracts } from '../contracts/contracts';

/** Versicherungen und Schadensfälle (Modul 05). Vertragsdaten nur über die Verträge-API, Buchungen nur über die Haushaltsbuch-API. */

export class InsuranceError extends Error {}

export const POLICY_KIND_LABEL: Record<string, string> = {
  haftpflicht: 'Privathaftpflicht', hausrat: 'Hausrat', wohngebaeude: 'Wohngebäude', rechtsschutz: 'Rechtsschutz', kfz: 'Kfz',
  kranken: 'Kranken(zusatz)', zahn: 'Zahnzusatz', berufsunfaehigkeit: 'Berufsunfähigkeit', unfall: 'Unfall', leben: 'Leben/Risiko',
  reise: 'Reise', elektronik: 'Elektronik/Handy', tier: 'Tierhalter/Tierkranken', sonstiges: 'Sonstige',
};
export type ClaimStatus = 'offen' | 'gemeldet' | 'in_bearbeitung' | 'reguliert' | 'abgelehnt' | 'zurueckgezogen';
export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  offen: 'noch nicht gemeldet', gemeldet: 'gemeldet', in_bearbeitung: 'in Bearbeitung', reguliert: 'reguliert', abgelehnt: 'abgelehnt', zurueckgezogen: 'zurückgezogen',
};
const CLOSED: ClaimStatus[] = ['reguliert', 'abgelehnt', 'zurueckgezogen'];
/** Sachversicherungen (§ 92 VVG) und Haftpflicht (§ 111 VVG): Kündigungsrecht nach dem Versicherungsfall. */
const SPECIAL_TERMINATION: Record<string, string> = {
  hausrat: '§ 92 VVG', wohngebaeude: '§ 92 VVG', elektronik: '§ 92 VVG', haftpflicht: '§ 111 VVG', tier: '§ 111 VVG (Tierhalterhaftpflicht)', kfz: '§§ 92, 111 VVG bzw. AKB',
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const optMoney = (v: number | null) => (v === null ? null : money(v));

export interface PolicyRow {
  id: string; contract_id: string; kind: string; policy_no: string | null; insured_sum_minor: number | null; deductible_minor: number | null;
  coverage: string | null; hotline: string | null; claim_contact: string | null; notes: string | null; version: number;
}
export interface Policy extends PolicyRow {
  contract: Contract;
  insuredSum: Money | null;
  deductible: Money | null;
  /** Beitrag pro Jahr (aus dem Vertrag, umgerechnet). */
  yearly: Money;
  openClaims: number;
}
export interface PolicyFields {
  kind: string; policyNo?: string | null; insuredSum?: Money | null; deductible?: Money | null; coverage?: string | null;
  hotline?: string | null; claimContact?: string | null; notes?: string | null;
}

export interface ClaimRow {
  id: string; policy_id: string; title: string; description: string | null; occurred_on: string; reported_on: string | null; claim_no: string | null;
  status: ClaimStatus; damage_minor: number | null; paid_minor: number | null; paid_on: string | null; transaction_id: string | null;
  closed_on: string | null; last_contact_on: string | null; notes: string | null; version: number; created_at: string;
}
export interface Claim extends ClaimRow {
  damage: Money | null;
  paid: Money | null;
  /** Hinweis auf Kündigungsrecht nach dem Schadensfall (bis einschließlich `until`). */
  specialTermination: { basis: string; until: string } | null;
}
export interface ClaimInput {
  title: string; description?: string | null; occurredOn: string; reportedOn?: string | null; claimNo?: string | null;
  damage?: Money | null; notes?: string | null;
}

export function specialTermination(kind: string, c: Pick<ClaimRow, 'status' | 'closed_on'>): { basis: string; until: string } | null {
  const basis = SPECIAL_TERMINATION[kind];
  if (!basis || !c.closed_on || (c.status !== 'reguliert' && c.status !== 'abgelehnt')) return null;
  return { basis, until: addMonths(c.closed_on, 1) };
}

export class Insurance {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
    private readonly contracts: Contracts,
    private readonly ledger: Ledger,
  ) {}

  private checkPolicy(f: PolicyFields) {
    if (!(f.kind in POLICY_KIND_LABEL)) throw new InsuranceError('Versicherungsart ungültig');
    if (f.insuredSum && f.insuredSum.minor < 0n) throw new InsuranceError('Versicherungssumme darf nicht negativ sein');
    if (f.deductible && f.deductible.minor < 0n) throw new InsuranceError('Selbstbeteiligung darf nicht negativ sein');
  }

  private policyCols(f: PolicyFields) {
    return {
      kind: f.kind, policy_no: clean(f.policyNo), insured_sum_minor: f.insuredSum ? toDb(f.insuredSum) : null, deductible_minor: f.deductible ? toDb(f.deductible) : null,
      coverage: clean(f.coverage), hotline: clean(f.hotline), claim_contact: clean(f.claimContact), notes: clean(f.notes),
    };
  }

  /** Legt Vertrag (Modul 04, Kategorie „Versicherung“) und Police an. */
  async createPolicy(contract: ContractInput, f: PolicyFields, today: string): Promise<string> {
    this.checkPolicy(f);
    let contractId: string;
    try {
      contractId = await this.contracts.create({ ...contract, category: 'versicherung', contractNo: contract.contractNo ?? f.policyNo }, today);
    } catch (e) { if (e instanceof ContractError) throw new InsuranceError(e.message); throw e; }
    try {
      return await this.store.create('ins_policy', { contract_id: contractId, ...this.policyCols(f) });
    } catch (e) {
      await this.contracts.delete(contractId, today);
      throw e;
    }
  }

  async updatePolicy(id: string, f: PolicyFields, version?: number) {
    this.checkPolicy(f);
    await this.store.update('ins_policy', id, this.policyCols(f), version);
  }

  /** Police samt Vertrag und Schadensfällen in den Papierkorb. */
  async deletePolicy(id: string, today: string) {
    const p = await this.row(id);
    for (const c of await this.db.query<{ id: string }>('SELECT id FROM ins_claim WHERE policy_id = ? AND deleted_at IS NULL', [id])) await this.store.softDelete('ins_claim', c.id);
    await this.store.softDelete('ins_policy', id);
    try { await this.contracts.delete(p.contract_id, today); } catch (e) { if (!(e instanceof ContractError)) throw e; }
  }

  private async row(id: string): Promise<PolicyRow> {
    const [r] = await this.db.query<PolicyRow>('SELECT * FROM ins_policy WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new InsuranceError('Police nicht gefunden');
    return r;
  }

  async policies(today: string): Promise<Policy[]> {
    const rows = await this.db.query<PolicyRow & { open_claims: number }>(`
      SELECT p.*, (SELECT COUNT(*) FROM ins_claim c WHERE c.policy_id = p.id AND c.deleted_at IS NULL AND c.status NOT IN ('reguliert', 'abgelehnt', 'zurueckgezogen')) AS open_claims
      FROM ins_policy p WHERE p.deleted_at IS NULL`);
    if (!rows.length) return [];
    const byId = new Map((await this.contracts.list(today)).map((c) => [c.id, c]));
    return rows.flatMap((r) => {
      const contract = byId.get(r.contract_id);
      if (!contract) return [];
      const { open_claims, ...row } = r;
      return [{ ...row, contract, insuredSum: optMoney(r.insured_sum_minor), deductible: optMoney(r.deductible_minor), yearly: money(contract.monthly.minor * 12n), openClaims: open_claims }];
    }).sort((a, b) => (a.contract.status === 'beendet' ? 1 : 0) - (b.contract.status === 'beendet' ? 1 : 0) || POLICY_KIND_LABEL[a.kind]!.localeCompare(POLICY_KIND_LABEL[b.kind]!) || a.contract.name.localeCompare(b.contract.name));
  }

  async policy(id: string, today: string): Promise<Policy> {
    const p = (await this.policies(today)).find((x) => x.id === id);
    if (!p) throw new InsuranceError('Police nicht gefunden');
    return p;
  }

  /** Jahresbeiträge laufender Policen. */
  async yearlyTotal(today: string): Promise<Money> {
    return money((await this.policies(today)).filter((p) => p.contract.status !== 'beendet').reduce((s, p) => s + p.yearly.minor, 0n));
  }

  // ---------- Schadensfälle ----------
  private checkClaim(i: ClaimInput) {
    if (!clean(i.title)) throw new InsuranceError('Bitte kurz beschreiben, was passiert ist');
    if (!DATE.test(i.occurredOn)) throw new InsuranceError('Schadensdatum fehlt');
    if (i.reportedOn && !DATE.test(i.reportedOn)) throw new InsuranceError('Meldedatum ungültig');
    if (i.reportedOn && i.reportedOn < i.occurredOn) throw new InsuranceError('Gemeldet vor dem Schadensdatum?');
    if (i.damage && i.damage.minor < 0n) throw new InsuranceError('Schadenshöhe darf nicht negativ sein');
  }

  async createClaim(policyId: string, i: ClaimInput): Promise<string> {
    await this.row(policyId);
    this.checkClaim(i);
    return this.store.create('ins_claim', {
      policy_id: policyId, title: clean(i.title), description: clean(i.description), occurred_on: i.occurredOn, reported_on: i.reportedOn || null,
      claim_no: clean(i.claimNo), status: i.reportedOn ? 'gemeldet' : 'offen', damage_minor: i.damage ? toDb(i.damage) : null, notes: clean(i.notes),
    });
  }

  async updateClaim(id: string, i: ClaimInput, version?: number) {
    this.checkClaim(i);
    const cur = await this.claimRow(id);
    const status: ClaimStatus = cur.status === 'offen' && i.reportedOn ? 'gemeldet' : cur.status === 'gemeldet' && !i.reportedOn ? 'offen' : cur.status;
    await this.store.update('ins_claim', id, {
      title: clean(i.title), description: clean(i.description), occurred_on: i.occurredOn, reported_on: i.reportedOn || null, claim_no: clean(i.claimNo),
      damage_minor: i.damage ? toDb(i.damage) : null, notes: clean(i.notes), status,
    }, version);
  }

  /** Statuswechsel mit Datum (Meldung, Kontakt, Abschluss). */
  async setClaimStatus(id: string, status: ClaimStatus, date: string) {
    if (!(status in CLAIM_STATUS_LABEL)) throw new InsuranceError('Status ungültig');
    if (!DATE.test(date)) throw new InsuranceError('Datum ungültig');
    const cur = await this.claimRow(id);
    const patch: Record<string, SqlValue> = { status, last_contact_on: date };
    if (status !== 'offen' && !cur.reported_on) patch.reported_on = date;
    if (status === 'offen') patch.reported_on = null;
    patch.closed_on = CLOSED.includes(status) ? date : null;
    await this.store.update('ins_claim', id, patch);
  }

  /** Erstattung eintragen, optional als Einnahme im Haushaltsbuch buchen. */
  async recordPayout(id: string, amount: Money, date: string, accountId: string | null) {
    if (amount.minor <= 0n) throw new InsuranceError('Erstattung muss größer als 0 sein');
    if (!DATE.test(date)) throw new InsuranceError('Datum ungültig');
    const c = await this.claimRow(id);
    const p = await this.row(c.policy_id);
    let txId = c.transaction_id;
    if (accountId) {
      const contract = (await this.contracts.list(date)).find((x) => x.id === p.contract_id);
      txId = await this.ledger.addTransaction({ accountId, date, amount, counterparty: contract?.provider ?? contract?.name ?? 'Versicherung', purpose: `Erstattung ${c.title}${c.claim_no ? ` (${c.claim_no})` : ''}` });
    }
    await this.store.update('ins_claim', id, { paid_minor: toDb(money(BigInt(c.paid_minor ?? 0) + amount.minor)), paid_on: date, transaction_id: txId, status: 'reguliert', closed_on: date, last_contact_on: date, reported_on: c.reported_on ?? date });
  }

  async deleteClaim(id: string) {
    await this.store.softDelete('ins_claim', id);
  }

  private async claimRow(id: string): Promise<ClaimRow> {
    const [r] = await this.db.query<ClaimRow>('SELECT * FROM ins_claim WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new InsuranceError('Schadensfall nicht gefunden');
    return r;
  }

  async claims(opts: { policyId?: string } = {}): Promise<(Claim & { policy_kind: string })[]> {
    const rows = await this.db.query<ClaimRow & { policy_kind: string }>(`
      SELECT c.*, p.kind AS policy_kind FROM ins_claim c JOIN ins_policy p ON p.id = c.policy_id
      WHERE c.deleted_at IS NULL AND p.deleted_at IS NULL ${opts.policyId ? 'AND c.policy_id = ?' : ''}
      ORDER BY c.status IN ('reguliert', 'abgelehnt', 'zurueckgezogen'), c.occurred_on DESC`, opts.policyId ? [opts.policyId] : []);
    return rows.map((r) => ({ ...r, damage: optMoney(r.damage_minor), paid: optMoney(r.paid_minor), specialTermination: specialTermination(r.policy_kind, r) }));
  }

  /** Offene Schadensfälle, deren Meldung bzw. letzte Rückmeldung überfällig ist. */
  static followUp(c: Pick<ClaimRow, 'status' | 'occurred_on' | 'reported_on' | 'last_contact_on'>, today: string): 'melden' | 'nachfragen' | null {
    if (c.status === 'offen') return addDays(c.occurred_on, 3) <= today ? 'melden' : null;
    if (c.status === 'gemeldet' || c.status === 'in_bearbeitung') {
      const last = c.last_contact_on ?? c.reported_on ?? c.occurred_on;
      return addDays(last, 30) <= today ? 'nachfragen' : null;
    }
    return null;
  }
}
