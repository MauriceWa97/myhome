import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Inventory } from '../src/modules/inventory/inventory';
import { Lease, LeaseError, enrichStatement, tenantNotice, thirdWorkday } from '../src/modules/lease/lease';
import { upcomingDeadlines } from '../src/core/deadlines';
import { evaluateNotices, openNotices } from '../src/core/notices';
import { parseEuroInput as eur } from '../src/core/money';

const TODAY = '2026-12-09';
const ACTIVE = new Set(['home.lease']);

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const inv = new Inventory(db, store, null);
  const lease = new Lease(db, store, ledger);
  const res = await inv.createResidence({ name: 'Testwohnung', moveIn: '2025-03-01' });
  const bad = await inv.createRoom(res, { name: 'Bad' });
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('2.000'), openingDate: '2025-01-01' });
  const cid = await lease.createContract({ residenceId: res, landlord: 'Beispiel Vermietung', startDate: '2025-03-01', deposit: eur('2.100'), depositForm: 'konto' },
    { validFrom: '2025-03-01', cold: eur('700'), utilities: eur('150'), heating: eur('80') });
  return { db, store, ledger, inv, lease, res, bad, giro, cid };
}

describe('Kündigungsrechner Mieter', () => {
  it('dritter Werktag (Samstag zählt), Ende übernächster Monat, Befristung', () => {
    expect(thirdWorkday(2026, 12)).toBe('2026-12-03'); // Di 1., Mi 2., Do 3.
    expect(thirdWorkday(2027, 1)).toBe('2027-01-04'); // Fr 1., Sa 2., Mo 4.
    const a = tenantNotice('2026-12-03');
    expect(a).toMatchObject({ lastDay: '2026-12-03', endDate: '2027-02-28' });
    const b = tenantNotice('2026-12-09');
    expect(b).toMatchObject({ lastDay: '2027-01-04', endDate: '2027-03-31' });
    expect(b.steps.join(' ')).toContain('§ 568');
    expect(tenantNotice('2026-12-09', '2027-08-31').endDate).toBe('2027-08-31');
    expect(tenantNotice('2027-10-20').endDate).toBe('2028-01-31'); // Jahreswechsel
  });
});

describe('Nebenkostenabrechnung', () => {
  it('Fristen, Saldo, verspätete Abrechnung', () => {
    const base = { id: 's', contract_id: 'c', period_from: '2025-01-01', period_to: '2025-12-31', due_on: null, settled_on: null, tx_id: null, objection_sent_on: null, notes: null, version: 1 };
    const s = enrichStatement({ ...base, received_on: '2026-06-15', costs_minor: 280000, prepaid_minor: 270000 });
    expect(s).toMatchObject({ deliveryLimit: '2026-12-31', objectionUntil: '2027-06-30', late: false, kind: 'nachzahlung' });
    expect(s.balance.minor).toBe(-10000n);
    const late = enrichStatement({ ...base, received_on: '2027-01-05', costs_minor: 280000, prepaid_minor: 270000 });
    expect(late.late).toBe(true);
    expect(late.steps[1]).toContain('Nachforderung ist grundsätzlich ausgeschlossen');
  });
});

describe('Mietwohnung', () => {
  it('Vertrag, Mietverlauf, Kautionsprüfung, Mieterhöhung mit Hinweisen', async () => {
    const { db, lease, cid } = await setup();
    expect((await schemaVersions(db))['home.lease']).toBe(1);
    let c = await lease.contract(cid, TODAY);
    expect(c.rent!.total.minor).toBe(93000n);
    expect(c.depositWarning).toBeNull();
    await lease.addRent(cid, { validFrom: '2026-06-01', cold: eur('750'), utilities: eur('150'), heating: eur('80'), reason: 'erhoehung' });
    c = await lease.contract(cid, TODAY);
    expect(c.rent!.cold.minor).toBe(75000n);
    expect(lease.rentAt(c.rents, '2026-05-31')!.cold.minor).toBe(70000n);
    // zweite Erhöhung zu früh und über 15 %
    const hints = await lease.checkIncrease(cid, '2027-01-01', eur('850'));
    expect(hints.some((h) => h.includes('Kappungsgrenze'))).toBe(true);
    expect(hints.some((h) => h.includes('nicht vor 01.09.2027'))).toBe(true);
    await expect(lease.addRent(cid, { validFrom: '2026-06-01', cold: eur('1') })).rejects.toThrow(LeaseError);
    await lease.updateContract(cid, { residenceId: c.residence_id, landlord: 'Beispiel Vermietung', startDate: '2025-03-01', deposit: eur('2.500') });
    expect((await lease.contract(cid, TODAY)).depositWarning).toContain('§ 551');
  });

  it('Miete im Haushaltsbuch, Abgleich nach Mietänderung', async () => {
    const { lease, ledger, cid, giro } = await setup();
    const rid = await lease.createRentRecurrence(cid, giro, '2027-01-01', TODAY);
    expect((await ledger.recurrences()).find((r) => r.id === rid)!.amount.minor).toBe(-93000n);
    await expect(lease.createRentRecurrence(cid, giro, '2027-01-01', TODAY)).rejects.toThrow('schon');
    expect(await lease.recurrenceMismatch(cid, TODAY)).toBeNull();
    await lease.addRent(cid, { validFrom: '2026-12-01', cold: eur('700'), utilities: eur('170'), heating: eur('80'), reason: 'vorauszahlung' });
    expect((await lease.recurrenceMismatch(cid, TODAY))!.rent.minor).toBe(95000n);
    await lease.syncRecurrence(cid, TODAY);
    expect(await lease.recurrenceMismatch(cid, TODAY)).toBeNull();
  });

  it('Abrechnung mit Einwendungsfrist als Kern-Frist, Ausgleich im Haushaltsbuch', async () => {
    const { db, lease, ledger, cid, giro } = await setup();
    const sid = await lease.addStatement(cid, { periodFrom: '2025-03-01', periodTo: '2025-12-31', receivedOn: '2026-11-20', costs: eur('2.200'), prepaid: eur('2.300') });
    let dl = await upcomingDeadlines(db, ACTIVE, TODAY);
    expect(dl.map((d) => [d.kind, d.date])).toEqual([['einwendung', '2027-11-30']]);
    await expect(lease.addStatement(cid, { periodFrom: '2025-01-01', periodTo: '2026-01-31', receivedOn: TODAY, costs: eur('1'), prepaid: eur('1') })).rejects.toThrow('ein Jahr');
    await lease.settleStatement(sid, TODAY, giro);
    const s = (await lease.statements(cid))[0]!;
    expect(s).toMatchObject({ settled_on: TODAY, kind: 'guthaben' });
    expect((await ledger.transactions({ accountId: giro })).find((t) => t.id === s.tx_id)!.amount.minor).toBe(10000n);
    await lease.objectionSent(sid, TODAY);
    dl = await upcomingDeadlines(db, ACTIVE, TODAY);
    expect(dl).toEqual([]);
  });

  it('Mängel: Meldung, Frist, Hinweise; Schriftverkehr mit Antwortfrist und Bezug', async () => {
    const { db, lease, cid, bad } = await setup();
    const d1 = await lease.addDefect(cid, { title: 'Schimmel im Bad', roomId: bad, noticedOn: '2026-12-01' });
    const d2 = await lease.addDefect(cid, { title: 'Heizung kalt', noticedOn: '2026-11-20', reportedOn: '2026-11-21', fixBy: '2026-12-05' });
    let list = await lease.defects(cid, TODAY);
    expect(list.find((d) => d.id === d1)).toMatchObject({ status: 'offen', roomName: 'Bad', overdue: false });
    expect(list.find((d) => d.id === d2)).toMatchObject({ status: 'gemeldet', overdue: true });
    const lid = await lease.addLetter(cid, { date: '2026-11-21', direction: 'aus', channel: 'email', subject: 'Mängelanzeige Heizung', answerBy: '2026-11-28' }, { type: 'lease_defect', id: d2 });
    expect((await lease.letters(cid, TODAY, { type: 'lease_defect', id: d2 })).map((l) => l.id)).toEqual([lid]);
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T12:00:00'));
    const titles = (await openNotices(db, new Set(registry.enabledIds()))).map((n) => n.title);
    expect(titles).toEqual(expect.arrayContaining(['Mangel melden: Schimmel im Bad', 'Frist abgelaufen: Heizung kalt', 'Keine Antwort erhalten: Mängelanzeige Heizung']));
    await lease.setDefectStatus(d2, 'behoben', TODAY);
    await lease.answered(lid, '2026-12-08');
    await lease.setDefectStatus(d1, 'gemeldet', TODAY);
    list = await lease.defects(cid, TODAY);
    expect(list.find((d) => d.id === d1)!.reported_on).toBe(TODAY);
    expect(await upcomingDeadlines(db, ACTIVE, '2026-01-01')).toEqual([]);
  });
});
