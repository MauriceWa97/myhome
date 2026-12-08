import { describe, expect, it } from 'vitest';
import { monthlyEquivalent, nthOccurrence, occurrences, nextOnOrAfter } from '../src/modules/finance/recurrence';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { money } from '../src/core/money';
import { analyzeFile, classifyRows, mapRows } from '../src/modules/finance/csvImport';
import { evaluateNotices, openNotices } from '../src/core/notices';

describe('Serientermine', () => {
  it('Monatsende: 31.01. → 28.02. → 31.03., Schaltjahr 29.02.', () => {
    const s = { interval: 'monatlich' as const, start: '2027-01-31' };
    expect([0, 1, 2, 3].map((n) => nthOccurrence(s, n))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(nthOccurrence({ interval: 'monatlich', start: '2028-01-31' }, 1)).toBe('2028-02-29');
    expect(nthOccurrence({ interval: 'jaehrlich', start: '2028-02-29' }, 1)).toBe('2029-02-28');
  });
  it('wöchentlich, vierteljährlich, Ende, Bereich', () => {
    expect(occurrences({ interval: 'woechentlich', start: '2026-12-01' }, '2026-12-01', '2026-12-31')).toEqual(['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29']);
    expect(occurrences({ interval: 'quartalsweise', start: '2026-01-15', end: '2026-12-31' }, '2026-06-01', '2027-12-31')).toEqual(['2026-07-15', '2026-10-15']);
    expect(nextOnOrAfter({ interval: 'monatlich', start: '2020-05-03' }, '2026-12-04')).toBe('2027-01-03');
    expect(nextOnOrAfter({ interval: 'monatlich', start: '2020-05-03', end: '2026-12-01' }, '2026-12-04')).toBeNull();
  });
  it('monatlicher Gegenwert in Cent, kaufmännisch gerundet', () => {
    expect(monthlyEquivalent(-10000n, 'jaehrlich')).toBe(-833n);
    expect(monthlyEquivalent(-1000n, 'woechentlich')).toBe(-4333n);
    expect(monthlyEquivalent(-30000n, 'quartalsweise')).toBe(-10000n);
    expect(monthlyEquivalent(-5n, 'halbjaehrlich')).toBe(-1n);
  });
});

describe('Wiederkehrende Buchungen im Haushaltsbuch', () => {
  async function setup() {
    const db = await migratedDb();
    const ledger = new Ledger(db, new EntityStore(db, 'produktiv'));
    const giro = await ledger.createAccount({ name: 'Giro', kind: 'giro', openingDate: '2026-01-01', openingBalance: money(100000) });
    const spar = await ledger.createAccount({ name: 'Spar', kind: 'spar', openingDate: '2026-01-01' });
    return { db, ledger, giro, spar };
  }

  it('erzeugt geplante Termine bis zum Horizont, idempotent, keine Vergangenheit bei Anlage', async () => {
    const { ledger, giro } = await setup();
    await ledger.createRecurrence({ accountId: giro, amount: money(-80000), counterparty: 'Vermieter', interval: 'monatlich', startDate: '2026-01-01' }, '2026-12-08');
    let planned = await ledger.transactions({ status: 'geplant' });
    expect(planned.map((t) => t.booking_date).sort()).toEqual(['2027-01-01', '2027-02-01']);
    await ledger.runRecurrences('2026-12-08');
    expect(await ledger.transactions({ status: 'geplant' })).toHaveLength(2);
    // einen Monat später: ein weiterer Termin
    await ledger.runRecurrences('2027-01-05');
    planned = await ledger.transactions({ status: 'geplant' });
    expect(planned.map((t) => t.booking_date).sort()).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
    const [rec] = await ledger.recurrences();
    expect(rec!.monthly.minor).toBe(-80000n);
  });

  it('gelöschter Einzeltermin entsteht nicht neu; Änderung erzeugt künftige Termine neu', async () => {
    const { ledger, giro } = await setup();
    const id = await ledger.createRecurrence({ accountId: giro, amount: money(-1299), counterparty: 'Streaming', interval: 'monatlich', startDate: '2026-12-15' }, '2026-12-08');
    const first = (await ledger.transactions({ status: 'geplant' })).find((t) => t.booking_date === '2026-12-15')!;
    await ledger.deleteTransaction(first.id);
    await ledger.runRecurrences('2026-12-09');
    expect((await ledger.transactions({ status: 'geplant' })).map((t) => t.booking_date)).not.toContain('2026-12-15');
    await ledger.updateRecurrence(id, { accountId: giro, amount: money(-1499), counterparty: 'Streaming', interval: 'monatlich', startDate: '2026-12-15' }, '2026-12-09');
    const after = await ledger.transactions({ status: 'geplant' });
    expect(after.every((t) => t.amount.minor === -1499n)).toBe(true);
    await ledger.deleteRecurrence(id, '2026-12-09');
    expect(await ledger.transactions({ status: 'geplant' })).toHaveLength(0);
  });

  it('automatisch buchen und wiederkehrende Umbuchung (Sparplan)', async () => {
    const { ledger, giro, spar } = await setup();
    await ledger.createRecurrence({ accountId: giro, toAccountId: spar, amount: money(10000), interval: 'monatlich', startDate: '2026-12-10', autoBook: true }, '2026-12-08');
    expect((await ledger.accounts()).find((a) => a.id === spar)!.balance.minor).toBe(0n);
    const r = await ledger.runRecurrences('2026-12-10');
    expect(r.booked).toBe(1);
    const accs = await ledger.accounts();
    expect(accs.find((a) => a.id === spar)!.balance.minor).toBe(10000n);
    expect(accs.find((a) => a.id === giro)!.balance.minor).toBe(90000n);
    expect((await ledger.totals('2026-12-01', '2026-12-31')).expense.minor).toBe(0n);
  });

  it('CSV-Import ersetzt den passenden geplanten Termin', async () => {
    const { ledger, giro } = await setup();
    const rec = await ledger.createRecurrence({ accountId: giro, amount: money(-80000), counterparty: 'Vermieter', interval: 'monatlich', startDate: '2027-01-01' }, '2026-12-08');
    const f = analyzeFile(new TextEncoder().encode('Datum;Empfänger;Betrag\n02.01.2027;Hausverwaltung Muster;-800,00\n'));
    const rows = await classifyRows(giro, mapRows(f, f.mapping), await ledger.existingForImport(giro));
    await ledger.importRows(giro, rows, { fileName: 'jan.csv', profile: null });
    const txs = await ledger.transactions({ from: '2026-12-25', to: '2027-01-10' });
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ status: 'tatsaechlich', recurrence_id: rec, booking_date: '2027-01-02' });
  });

  it('Hinweis bei überfälligen geplanten Buchungen', async () => {
    const { db, ledger, giro } = await setup();
    await ledger.addTransaction({ accountId: giro, date: '2026-12-01', amount: money(-500), status: 'geplant' });
    await evaluateNotices(db, registry, {}, new Date('2026-12-08T10:00:00'));
    const n = await openNotices(db, new Set(registry.enabledIds()));
    expect(n.some((x) => x.title === '1 geplante Buchung ist fällig')).toBe(true);
  });
});
