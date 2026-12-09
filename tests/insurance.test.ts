import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Contracts } from '../src/modules/contracts/contracts';
import { Insurance, InsuranceError, specialTermination } from '../src/modules/insurance/insurance';
import { parseEuroInput as eur } from '../src/core/money';
import { evaluateNotices, openNotices } from '../src/core/notices';
import { schemaVersions } from '../src/core/db/migrations';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const contracts = new Contracts(db, store, ledger);
  const ins = new Insurance(db, store, contracts, ledger);
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('500'), openingDate: '2026-01-01' });
  return { db, store, ledger, contracts, ins, giro };
}

const hausrat = { name: 'Hausrat Test', provider: 'Beispiel Versicherung AG', startDate: '2026-01-01', minTermMonths: 12, renewal: 'verlaengerung' as const, renewalMonths: 12, noticeValue: 1, noticeUnit: 'monate' as const, cost: eur('96'), costInterval: 'jaehrlich' as const };

describe('Versicherungen', () => {
  it('Schema-Version und Police mit Vertrag (Frist über Verträge)', async () => {
    const { db, ins, contracts } = await setup();
    expect((await schemaVersions(db))['contracts.insurance']).toBe(1);
    const id = await ins.createPolicy(hausrat, { kind: 'hausrat', policyNo: 'HR-1', insuredSum: eur('50.000'), deductible: eur('150'), coverage: 'Feuer, Leitungswasser, Einbruch' }, TODAY);
    const p = await ins.policy(id, TODAY);
    expect(p.contract.category).toBe('versicherung');
    expect(p.contract.contract_no).toBe('HR-1');
    expect(p.contract.deadline).toBe('2026-11-30' > TODAY ? '2026-11-30' : '2027-11-30');
    expect(p.yearly.minor).toBe(9600n);
    expect(p.insuredSum!.minor).toBe(5_000_000n);
    expect((await ins.yearlyTotal(TODAY)).minor).toBe(9600n);
    expect((await contracts.list(TODAY))).toHaveLength(1);
    await expect(ins.createPolicy(hausrat, { kind: 'quatsch' }, TODAY)).rejects.toThrow(InsuranceError);
    await expect(ins.createPolicy({ ...hausrat, name: '' }, { kind: 'hausrat' }, TODAY)).rejects.toThrow(InsuranceError);
    expect(await contracts.list(TODAY)).toHaveLength(1);
  });

  it('Schadensfall: melden, bearbeiten, Erstattung mit Buchung, Sonderkündigung', async () => {
    const { ins, ledger, giro } = await setup();
    const pid = await ins.createPolicy(hausrat, { kind: 'hausrat' }, TODAY);
    await expect(ins.createClaim(pid, { title: ' ', occurredOn: '2026-12-01' })).rejects.toThrow('beschreiben');
    await expect(ins.createClaim(pid, { title: 'x', occurredOn: '2026-12-05', reportedOn: '2026-12-01' })).rejects.toThrow('Gemeldet vor');
    const cid = await ins.createClaim(pid, { title: 'Wasserschaden Küche', occurredOn: '2026-12-01', damage: eur('1.200') });
    let [c] = await ins.claims({ policyId: pid });
    expect(c!.status).toBe('offen');
    expect(Insurance.followUp(c!, '2026-12-03')).toBeNull();
    expect(Insurance.followUp(c!, '2026-12-04')).toBe('melden');
    await ins.setClaimStatus(cid, 'gemeldet', '2026-12-02');
    [c] = await ins.claims();
    expect(c!.reported_on).toBe('2026-12-02');
    expect(Insurance.followUp(c!, '2027-01-01')).toBe('nachfragen');
    await ins.recordPayout(cid, eur('1.050'), '2026-12-20', giro);
    [c] = await ins.claims();
    expect(c!.status).toBe('reguliert');
    expect(c!.paid!.minor).toBe(105000n);
    expect(c!.specialTermination).toEqual({ basis: '§ 92 VVG', until: '2027-01-20' });
    const tx = (await ledger.transactions({})).find((t) => t.id === c!.transaction_id)!;
    expect(tx.amount.minor).toBe(105000n);
    expect(tx.counterparty).toBe('Beispiel Versicherung AG');
    await expect(ins.recordPayout(cid, eur('0'), TODAY, null)).rejects.toThrow('größer als 0');
  });

  it('Sonderkündigung nur für passende Arten und abgeschlossene Fälle', () => {
    expect(specialTermination('haftpflicht', { status: 'abgelehnt', closed_on: '2027-01-31' })).toEqual({ basis: '§ 111 VVG', until: '2027-02-28' });
    expect(specialTermination('berufsunfaehigkeit', { status: 'reguliert', closed_on: '2027-01-31' })).toBeNull();
    expect(specialTermination('hausrat', { status: 'zurueckgezogen', closed_on: '2027-01-31' })).toBeNull();
    expect(specialTermination('hausrat', { status: 'in_bearbeitung', closed_on: null })).toBeNull();
  });

  it('Löschen: Police, Schäden und Vertrag in den Papierkorb', async () => {
    const { ins, contracts, db } = await setup();
    const pid = await ins.createPolicy(hausrat, { kind: 'hausrat' }, TODAY);
    await ins.createClaim(pid, { title: 'Fahrrad gestohlen', occurredOn: '2026-12-01' });
    await ins.deletePolicy(pid, TODAY);
    expect(await ins.policies(TODAY)).toHaveLength(0);
    expect(await ins.claims()).toHaveLength(0);
    expect(await contracts.list(TODAY)).toHaveLength(0);
    expect(await db.query("SELECT id FROM deadline WHERE deleted_at IS NULL")).toHaveLength(0);
  });

  it('Hinweise: melden, nachfragen, Sonderkündigung', async () => {
    const { db, ins } = await setup();
    const pid = await ins.createPolicy(hausrat, { kind: 'haftpflicht' }, TODAY);
    const a = await ins.createClaim(pid, { title: 'Brille des Nachbarn', occurredOn: '2026-12-01' });
    const b = await ins.createClaim(pid, { title: 'Glasschaden', occurredOn: '2026-10-01', reportedOn: '2026-10-02' });
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T12:00:00'));
    const ids = (await openNotices(db, new Set(registry.enabledIds()))).map((n) => n.rule_id);
    expect(ids).toContain('insurance.schaden-melden');
    expect(ids).toContain('insurance.schaden-nachfragen');
    await ins.setClaimStatus(a, 'gemeldet', '2026-12-09');
    await ins.setClaimStatus(b, 'abgelehnt', '2026-12-09');
    await evaluateNotices(db, registry, {}, new Date('2026-12-10T12:00:00'));
    const n = (await openNotices(db, new Set(registry.enabledIds()))).filter((x) => x.rule_id === 'insurance.sonderkuendigung');
    expect(n).toHaveLength(1);
    expect(n[0]!.title).toContain('09.01.2027');
  });
});
