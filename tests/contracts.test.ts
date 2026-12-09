import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Contracts, ContractError, cancellationLetter, type ContractInput } from '../src/modules/contracts/contracts';
import { parseEuroInput as eur } from '../src/core/money';
import { evaluateNotices, openNotices } from '../src/core/notices';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const contracts = new Contracts(db, store, ledger);
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('1.000'), openingDate: '2026-01-01' });
  return { db, store, ledger, contracts, giro };
}

const handy = (accountId?: string): ContractInput => ({
  name: 'Handyvertrag Test', provider: 'Mobilfunk Beispiel GmbH', category: 'mobilfunk', contractNo: 'V-123',
  startDate: '2026-01-01', minTermMonths: 24, renewal: 'verlaengerung', renewalMonths: 12, noticeValue: 3, noticeUnit: 'monate',
  cost: eur('19,99'), costInterval: 'monatlich', accountId, firstPayment: '2027-01-01',
});

async function deadlines(db: Awaited<ReturnType<typeof setup>>['db']) {
  return db.query<{ date: string; basis: string; is_manual_override: number }>("SELECT date, basis, is_manual_override FROM deadline WHERE source_module = 'contracts.contracts' AND deleted_at IS NULL");
}

describe('Verträge', () => {
  it('Anlegen: Frist berechnet, als Kern-Frist mit Herleitung gespeichert, Serie im Haushaltsbuch', async () => {
    const { db, ledger, contracts, giro } = await setup();
    const id = await contracts.create(handy(giro), TODAY);
    const c = await contracts.get(id, TODAY);
    expect(c.endDate).toBe('2027-12-31');
    expect(c.deadline).toBe('2027-09-30');
    expect(c.monthly.minor).toBe(1999n);
    expect(c.account_name).toBe('Giro Test');
    const d = await deadlines(db);
    expect(d).toHaveLength(1);
    expect(d[0]!.date).toBe('2027-09-30');
    expect(d[0]!.basis).toContain('3 Monate');
    expect(d[0]!.is_manual_override).toBe(0);
    const rec = (await ledger.recurrences()).find((r) => r.id === c.recurrence_id)!;
    expect(rec.amount.minor).toBe(-1999n);
    expect(rec.start_date).toBe('2027-01-01');
    expect((await contracts.monthlyTotal(TODAY)).minor).toBe(1999n);
  });

  it('Validierung', async () => {
    const { contracts } = await setup();
    await expect(contracts.create({ ...handy(), name: ' ' }, TODAY)).rejects.toThrow(ContractError);
    await expect(contracts.create({ ...handy(), noticeValue: -1 }, TODAY)).rejects.toThrow(ContractError);
    await expect(contracts.create({ ...handy(), cost: eur('-1') }, TODAY)).rejects.toThrow('negativ');
  });

  it('Manuelle Korrektur: nur mit Begründung, bleibt erhalten und ist gekennzeichnet', async () => {
    const { db, contracts } = await setup();
    const id = await contracts.create(handy(), TODAY);
    await expect(contracts.setManual(id, { deadline: '2027-09-15' }, TODAY)).rejects.toThrow('begründen');
    await contracts.setManual(id, { deadline: '2027-09-15', note: 'laut AGB 6 Wochen' }, TODAY);
    let c = await contracts.get(id, TODAY);
    expect(c.deadline).toBe('2027-09-15');
    expect(c.computed?.deadline).toBe('2027-09-30');
    expect(c.isManual).toBe(true);
    const d = await deadlines(db);
    expect(d[0]!.date).toBe('2027-09-15');
    expect(d[0]!.is_manual_override).toBe(1);
    expect(d[0]!.basis).toContain('laut AGB 6 Wochen');
    // Stammdatenänderung überschreibt die Korrektur nicht
    await contracts.update(id, { ...handy(), name: 'Handy neu' }, TODAY);
    c = await contracts.get(id, TODAY);
    expect(c.deadline).toBe('2027-09-15');
    await contracts.setManual(id, {}, TODAY);
    expect((await contracts.get(id, TODAY)).deadline).toBe('2027-09-30');
  });

  it('Preisänderung: Historie und Serie angepasst', async () => {
    const { ledger, contracts, giro } = await setup();
    const id = await contracts.create(handy(giro), TODAY);
    await contracts.changePrice(id, eur('24,99'), '2027-03-01', TODAY, 'Preiserhöhung');
    const p = await contracts.prices(id);
    expect(p.map((x) => x.cost.minor)).toEqual([2499n, 1999n]);
    const c = await contracts.get(id, TODAY);
    expect(c.cost.minor).toBe(2499n);
    expect((await ledger.recurrences()).find((r) => r.id === c.recurrence_id)!.amount.minor).toBe(-2499n);
  });

  it('Kündigen, bestätigen, zurücknehmen', async () => {
    const { db, ledger, contracts, giro } = await setup();
    const id = await contracts.create(handy(giro), TODAY);
    await contracts.markCancelled(id, '2027-05-02', '2027-12-31', TODAY);
    let c = await contracts.get(id, TODAY);
    expect(c.status).toBe('gekuendigt');
    expect(c.endDate).toBe('2027-12-31');
    expect(c.deadline).toBeNull();
    expect(await deadlines(db)).toHaveLength(0);
    expect((await ledger.recurrences()).find((r) => r.id === c.recurrence_id)!.end_date).toBe('2027-12-31');
    await contracts.confirmCancellation(id, true);
    expect((await contracts.get(id, TODAY)).cancellation_confirmed).toBe(1);
    await contracts.reactivate(id, TODAY);
    c = await contracts.get(id, TODAY);
    expect(c.status).toBe('aktiv');
    expect(c.deadline).toBe('2027-09-30');
    expect((await ledger.recurrences()).find((r) => r.id === c.recurrence_id)!.end_date).toBeNull();
    expect(await deadlines(db)).toHaveLength(1);
    await expect(contracts.markCancelled(id, '2027-05-02', '2027-01-01', TODAY)).rejects.toThrow('vor dem Kündigungsdatum');
  });

  it('Täglicher Lauf: abgelaufene Kündigung wird beendet, Frist rollt weiter', async () => {
    const { db, contracts } = await setup();
    const a = await contracts.create(handy(), TODAY);
    const b = await contracts.create({ ...handy(), name: 'Streaming' , minTermMonths: 1, renewal: 'verlaengerung', renewalMonths: 1, noticeValue: 1, noticeUnit: 'monate', startDate: '2026-01-15' }, TODAY);
    await contracts.markCancelled(a, '2026-12-01', '2026-12-31', TODAY);
    const before = (await contracts.get(b, TODAY)).deadline!;
    await contracts.refresh('2027-01-02');
    expect((await contracts.get(a, '2027-01-02')).status).toBe('beendet');
    const after = (await deadlines(db)).map((d) => d.date);
    expect(after).toHaveLength(1);
    expect(after[0]! > before).toBe(true);
  });

  it('Löschen entfernt Frist und Serie', async () => {
    const { db, ledger, contracts, giro } = await setup();
    const id = await contracts.create(handy(giro), TODAY);
    await contracts.delete(id, TODAY);
    expect(await deadlines(db)).toHaveLength(0);
    expect(await contracts.list(TODAY)).toHaveLength(0);
    expect((await ledger.recurrences()).length).toBe(0);
  });

  it('Kündigungsschreiben enthält Vertragsdaten und Platzhalter', () => {
    const t = cancellationLetter({ name: 'Handy', provider: 'Anbieter X', contract_no: 'V-1', customer_no: null, cancel_address: 'Postfach 1\n12345 Ort', endDate: '2027-12-31' }, { name: '', address: '' }, TODAY);
    expect(t).toContain('V-1');
    expect(t).toContain('31.12.2027');
    expect(t).toContain('[Dein Name]');
  });

  it('Hinweise: Erinnerung vor Frist, Warnung ab 7 Tagen, fehlende Bestätigung', async () => {
    const { db, contracts } = await setup();
    const a = await contracts.create(handy(), TODAY);
    await evaluateNotices(db, registry, {}, new Date('2027-09-10T12:00:00'));
    let n = (await openNotices(db, new Set(registry.enabledIds()))).filter((x) => x.rule_id === 'contracts.kuendigungsfrist');
    expect(n).toHaveLength(1);
    expect(n[0]!.severity).toBe('info');
    await evaluateNotices(db, registry, {}, new Date('2027-09-25T12:00:00'));
    n = (await openNotices(db, new Set(registry.enabledIds()))).filter((x) => x.rule_id === 'contracts.kuendigungsfrist');
    expect(n.some((x) => x.severity === 'warnung')).toBe(true);
    await contracts.markCancelled(a, '2027-09-01', '2027-12-31', '2027-09-26');
    await evaluateNotices(db, registry, {}, new Date('2027-09-20T12:00:00'));
    n = (await openNotices(db, new Set(registry.enabledIds()))).filter((x) => x.rule_id === 'contracts.kuendigung-unbestaetigt');
    expect(n).toHaveLength(1);
  });
});
