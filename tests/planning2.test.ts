import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Planning, installmentStatus } from '../src/modules/planning/planning';
import { annuity, simulateHousing, simulatePurchase, encodeParams, decodeMoney, SimulationError } from '../src/modules/planning/simulate';
import { money, parseEuroInput as eur } from '../src/core/money';
import { evaluateNotices, openNotices } from '../src/core/notices';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const planning = new Planning(db, store, ledger);
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('2.000'), openingDate: '2026-09-01' });
  return { db, ledger, planning, giro };
}

describe('Finanzierung (rein)', () => {
  it('Annuität ohne Zins: Rate aufgerundet, letzte Rate gleicht aus', () => {
    const p = annuity(eur('1.000'), '0', 3);
    expect(p.rate.minor).toBe(33334n);
    expect(p.lastRate.minor).toBe(33332n);
    expect(p.interest.minor).toBe(0n);
    expect(p.total.minor).toBe(100000n);
  });

  it('Annuität mit Zins (10.000 €, 6 %, 12 Monate): bekannte Rate 860,67 €', () => {
    const p = annuity(eur('10.000'), '6', 12);
    expect(p.rate.minor).toBe(86067n);
    expect(p.count).toBe(12);
    // Summe der Raten = Kredit + Zinsen
    expect(p.rate.minor * 11n + p.lastRate.minor).toBe(p.total.minor);
    expect(p.interest.minor).toBeGreaterThan(32700n);
    expect(p.interest.minor).toBeLessThan(32900n);
    expect(annuity(eur('10.000'), '5,9', 24).rate.minor).toBe(44276n);
    expect(() => annuity(eur('1'), '-1', 12)).toThrow(SimulationError);
    expect(() => annuity(eur('1'), '1', 0)).toThrow('Laufzeit');
  });

  it('Anschaffung: Sparzeit und Finanzierung', () => {
    const r = simulatePurchase({ price: eur('1.200'), savings: eur('500'), monthlySaving: eur('150') });
    expect(r.monthsToSave).toBe(5);
    expect(r.afterPurchase.minor).toBe(-70000n);
    expect(simulatePurchase({ price: eur('100'), savings: eur('500'), monthlySaving: money(0) }).monthsToSave).toBe(0);
    expect(simulatePurchase({ price: eur('1.000'), savings: eur('0'), monthlySaving: money(0) }).monthsToSave).toBeNull();
    const f = simulatePurchase({ price: eur('1.200'), savings: eur('500'), monthlySaving: eur('150'), downPayment: eur('200'), months: 10, annualPercent: '0' });
    expect(f.loan!.rate.minor).toBe(10000n);
    expect(f.loan!.savingsAfter.minor).toBe(30000n);
    expect(f.loan!.rateShare).toBe(66);
  });

  it('Wohnkosten: Summe, Anteil am Einkommen, Einmalkosten, Kaution max. 3 Kaltmieten', () => {
    const p = {
      coldRent: eur('800'), utilities: eur('180'), heating: eur('70'), electricity: eur('45'), internet: eur('35'), other: eur('20'),
      deposit: eur('2.700'), moving: eur('600'), furnishing: eur('1.000'), overlapRent: eur('0'),
    };
    const r = simulateHousing(p, { avgIncome: eur('3.000'), avgNet: eur('500'), currentHousing: eur('-900'), savings: eur('5.000') });
    expect(r.warmRent.minor).toBe(105000n);
    expect(r.monthly.minor).toBe(115000n);
    expect(r.share).toBe(38.3);
    expect(r.oneOff.minor).toBe(430000n);
    expect(r.savingsAfterOneOff.minor).toBe(70000n);
    expect(r.depositTooHigh).toBe(true);
    expect(r.depositMax.minor).toBe(240000n);
  });

  it('Parameter als JSON ohne Gleitkomma', () => {
    const json = encodeParams({ price: eur('1.234,56'), months: 12, rate: '5,9' });
    expect(json).toBe('{"price":"123456","months":12,"rate":"5,9"}');
    expect(decodeMoney(JSON.parse(json), 'price').minor).toBe(123456n);
    expect(decodeMoney({}, 'x').minor).toBe(0n);
  });
});

describe('Ratenpläne', () => {
  it('Status: Gesamtbetrag, bezahlte und offene Raten, abweichende letzte Rate', () => {
    const s = installmentStatus({ rate_minor: 5000, rate_count: 4, last_rate_minor: 2000, interval: 'monatlich', first_date: '2026-11-30' }, '2026-12-31');
    expect(s.dates).toEqual(['2026-11-30', '2026-12-30', '2027-01-30', '2027-02-28']);
    expect(s.total.minor).toBe(17000n);
    expect(s.paidCount).toBe(2);
    expect(s.remaining.minor).toBe(7000n);
    expect(s.next).toBe('2027-01-30');
  });

  it('plant Raten im Haushaltsbuch ein, zählt Restschuld zum Vermögen, Löschen entfernt künftige Raten', async () => {
    const { db, ledger, planning, giro } = await setup();
    const id = await planning.createInstallment({ name: 'Waschmaschine', rate: eur('50'), count: 4, lastRate: eur('20'), firstDate: '2026-12-15', accountId: giro }, '2026-12-08');
    // Serientermine werden rund 62 Tage im Voraus angelegt; die abweichende letzte Rate sofort
    const planned = await ledger.transactions({ status: 'geplant', text: 'Waschmaschine' });
    expect(planned.map((t) => [t.booking_date, t.amount.minor])).toEqual([['2027-03-15', -2000n], ['2027-01-15', -5000n], ['2026-12-15', -5000n]]);
    const [inst] = await planning.installments('2026-12-08');
    expect(inst!.status.total.minor).toBe(17000n);
    expect(inst!.account_name).toBe('Giro Test');
    await db.run("UPDATE plan_installment SET created_at = '2026-12-01T10:00:00.000Z'");
    expect((await planning.netWorth('2026-11-30')).installments.minor).toBe(0n);
    const nw = await planning.netWorth('2026-12-08');
    expect(nw.installments.minor).toBe(17000n);
    expect(nw.net.minor).toBe(200000n - 17000n);
    // Liquiditätsprognose sieht alle Raten genau einmal
    const l = await planning.liquidity('2026-12-08', 120);
    expect(l.flows.filter((f) => f.label === 'Waschmaschine')).toHaveLength(4);
    await planning.deleteInstallment(id, '2026-12-08');
    expect(await ledger.transactions({ status: 'geplant', text: 'Waschmaschine' })).toHaveLength(0);
    expect((await planning.netWorth('2026-12-08')).installments.minor).toBe(0n);
  });

  it('lehnt ungültige Ratenpläne ab', async () => {
    const { planning } = await setup();
    await expect(planning.createInstallment({ name: '', rate: eur('1'), count: 1, firstDate: '2026-12-01' }, '2026-12-08')).rejects.toThrow('Name');
    await expect(planning.createInstallment({ name: 'x', rate: eur('1'), count: 0, firstDate: '2026-12-01' }, '2026-12-08')).rejects.toThrow('Anzahl');
    await expect(planning.createInstallment({ name: 'x', rate: money(0), count: 1, firstDate: '2026-12-01' }, '2026-12-08')).rejects.toThrow('Rate');
  });
});

describe('Forderungen und Auslagen', () => {
  it('Teilzahlung, Buchung im Haushaltsbuch, erledigt, Vermögen, Hinweis bei Fälligkeit', async () => {
    const { db, ledger, planning, giro } = await setup();
    const f = await planning.createReceivable({ direction: 'forderung', counterparty: 'Anna Muster', amount: eur('120'), reason: 'Konzertkarten', entryDate: '2026-12-01', dueDate: '2026-12-05' });
    await planning.createReceivable({ direction: 'schuld', counterparty: 'Ben Beispiel', amount: eur('30'), entryDate: '2026-12-02' });
    let nw = await planning.netWorth('2026-12-08');
    expect(nw.receivables.minor).toBe(12000n);
    expect(nw.privateDebts.minor).toBe(3000n);
    expect(nw.net.minor).toBe(200000n + 12000n - 3000n);
    await evaluateNotices(db, registry, {}, new Date('2026-12-08T12:00:00'));
    const n = (await openNotices(db, new Set(registry.enabledIds()))).filter((x) => x.rule_id === 'finance.forderung-faellig');
    expect(n.map((x) => x.title)).toEqual(['Anna Muster schuldet dir 120,00 €']);
    await expect(planning.payReceivable(f, eur('121'), '2026-12-08')).rejects.toThrow('offene Betrag');
    let r = await planning.payReceivable(f, eur('50'), '2026-12-08', giro);
    expect(r.settled).toBe(false);
    expect((await planning.receivables('2026-12-08')).find((x) => x.id === f)!.open.minor).toBe(7000n);
    const tx = (await ledger.transactions({ text: 'Konzertkarten' }))[0]!;
    expect(tx.amount.minor).toBe(5000n);
    expect(tx.purpose).toBe('Erstattung: Konzertkarten');
    r = await planning.payReceivable(f, eur('70'), '2026-12-09');
    expect(r.settled).toBe(true);
    expect((await planning.receivables('2026-12-09')).map((x) => x.counterparty)).toEqual(['Ben Beispiel']);
    expect((await planning.receivables('2026-12-09', { includeSettled: true }))).toHaveLength(2);
    nw = await planning.netWorth('2026-12-09');
    expect(nw.receivables.minor).toBe(0n);
    // Teilzahlungen sind nicht datiert: der bezahlte Betrag gilt für jeden Stichtag
    expect((await planning.netWorth('2026-12-08')).receivables.minor).toBe(0n);
    await expect(planning.payReceivable(f, eur('1'), '2026-12-09')).rejects.toThrow('erledigt');
  });
});

describe('Simulationen und Jahresbericht', () => {
  it('Ausgangswerte aus den letzten 3 abgeschlossenen Monaten', async () => {
    const { ledger, planning, giro } = await setup();
    const miete = (await ledger.categories('ausgabe')).find((c) => c.name === 'Miete & Nebenkosten')!.id;
    for (const m of ['09', '10', '11']) {
      await ledger.addTransaction({ accountId: giro, date: `2026-${m}-01`, amount: eur('3.000'), counterparty: 'Gehalt' });
      await ledger.addTransaction({ accountId: giro, date: `2026-${m}-03`, amount: eur('-900'), counterparty: 'Vermieter', categoryId: miete });
    }
    await ledger.addTransaction({ accountId: giro, date: '2026-11-20', amount: eur('-100'), counterparty: 'Sonstiges' });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: eur('-5.000'), counterparty: 'Dieser Monat zählt nicht' });
    const b = await planning.baseline('2026-12-08');
    expect(b.from).toBe('2026-09-01');
    expect(b.to).toBe('2026-11-30');
    expect(b.avgIncome.minor).toBe(300000n);
    expect(b.avgExpense.minor).toBe(-93333n);
    expect(b.currentHousing.minor).toBe(90000n);
    expect(b.avgNet.minor).toBe(206667n);
    const id = await planning.saveScenario('wohnkosten', 'Wohnung Mitte', encodeParams({ coldRent: eur('800') }));
    const [sc] = await planning.scenarios('wohnkosten');
    expect(sc!.id).toBe(id);
    expect(decodeMoney(sc!.params, 'coldRent').minor).toBe(80000n);
  });

  it('Jahresbericht: Summen, Sparquote, Nettovermögen, Budgets, Sparziele', async () => {
    const { ledger, planning, giro } = await setup();
    const food = (await ledger.categories('ausgabe')).find((c) => c.name === 'Lebensmittel')!.id;
    await planning.createBudget({ categoryId: food, amount: eur('100') });
    await ledger.addTransaction({ accountId: giro, date: '2026-10-01', amount: eur('1.000'), counterparty: 'Gehalt' });
    await ledger.addTransaction({ accountId: giro, date: '2026-10-05', amount: eur('-150'), categoryId: food });
    await ledger.addTransaction({ accountId: giro, date: '2026-11-05', amount: eur('-90'), categoryId: food });
    const g = await planning.createGoal({ name: 'Urlaub', kind: 'sparziel', target: eur('500') });
    await planning.addGoalEntry(g, '2026-11-01', eur('200'));
    const r = await planning.yearReport(2026, '2026-12-08');
    expect(r.totals.income.minor).toBe(100000n);
    expect(r.totals.expense.minor).toBe(-24000n);
    expect(r.savingsRate).toBe(76);
    expect(r.netWorthStart.net.minor).toBe(0n);
    expect(r.netWorthEnd.net.minor).toBe(200000n + 100000n - 24000n);
    expect(r.budgets).toEqual([{ name: 'Lebensmittel', over: 1, warn: 1, months: 12 }]);
    expect(r.goals).toEqual([{ name: 'Urlaub', kind: 'sparziel', deposits: eur('200'), withdrawals: money(0) }]);
    expect(r.topExpenses[0]!.name).toBe('Lebensmittel');
  });
});
