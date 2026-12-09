import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger, type Transaction } from '../src/modules/finance/ledger';
import { Planning } from '../src/modules/planning/planning';
import { Contracts, CONTRACT_CATEGORY_LABEL } from '../src/modules/contracts/contracts';
const CAT = Object.keys(CONTRACT_CATEGORY_LABEL).find((k) => /strom|energie/i.test(k + CONTRACT_CATEGORY_LABEL[k]))!;
import { Insurance } from '../src/modules/insurance/insurance';
import { money, parseEuroInput as eur } from '../src/core/money';
import { categoryRises, matchesContract, median, outliers, prevMonth, recurringWithoutSeries } from '../src/modules/finance/insights';
import { evaluateNotices, openNotices } from '../src/core/notices';

const tx = (date: string, cents: number, o: Partial<Transaction> = {}): Transaction => ({
  id: `${date}:${cents}:${o.counterparty ?? ''}`, account_id: 'a', booking_date: date, value_date: null, amount_minor: cents, counterparty: 'Laden', purpose: null,
  category_id: 'food', category_name: 'Lebensmittel', status: 'tatsaechlich', transfer_group_id: null, recurrence_id: null, is_tax_relevant: 0, notes: null,
  category_source: null, category_reason: null, amount: money(cents), ...o,
} as Transaction);

describe('Finanz-Auswertungen (rein)', () => {
  it('Median und Vormonat', () => {
    expect(median([5n, 1n, 3n])).toBe(3n);
    expect(median([1n, 2n, 3n, 4n])).toBe(2n);
    expect(prevMonth('2026-01')).toBe('2025-12');
    expect(prevMonth('2026-03', 3)).toBe('2025-12');
  });

  it('Auffällige Einzelausgabe nur mit genug Vergleichswerten', () => {
    const base = ['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-11-01'].map((d) => tx(d, -4000));
    const big = tx('2026-12-05', -25000, { counterparty: 'Feinkost' });
    expect(outliers([...base, big], '2026-11-26', 3, 5000n)).toMatchObject([{ medianMinor: 4000n, factor: 6.2, samples: 5 }]);
    expect(outliers([...base.slice(1), big], '2026-11-26', 3, 5000n)).toEqual([]); // nur 4 Vergleichswerte
    expect(outliers([...base, big], '2026-11-26', 7, 5000n)).toEqual([]);
    expect(outliers([...base, big], '2026-11-26', 3, 30000n)).toEqual([]);
    // Umbuchungen und geplante zählen nicht
    expect(outliers([...base, { ...big, status: 'geplant' }], '2026-11-26', 3, 5000n)).toEqual([]);
  });

  it('Anstieg einer Kategorie gegenüber drei Vormonaten', () => {
    const list = [tx('2026-08-10', -10000), tx('2026-09-10', -12000), tx('2026-10-10', -11000), tx('2026-11-10', -20000)];
    expect(categoryRises(list, '2026-11', 50, 3000n)).toMatchObject([{ name: 'Lebensmittel', totalMinor: 20000n, avgMinor: 11000n, percent: 81 }]);
    expect(categoryRises(list, '2026-11', 100, 3000n)).toEqual([]);
    expect(categoryRises([tx('2026-10-10', -100), tx('2026-11-10', -20000)], '2026-11', 50, 3000n)).toEqual([]); // nur ein Vormonat
  });

  it('Regelmäßige Zahlungen ohne Serie; Supermarkt ist kein Abo', () => {
    const abo = ['2026-08-03', '2026-09-03', '2026-10-04', '2026-11-03'].map((d) => tx(d, -1299, { counterparty: 'StreamFlix GmbH', category_id: 'fun' }));
    const shop = ['2026-08-03', '2026-08-10', '2026-09-03', '2026-09-12', '2026-10-04', '2026-11-03'].map((d) => tx(d, -2500, { counterparty: 'Supermarkt' }));
    const r = recurringWithoutSeries([...abo, ...shop], '2026-12');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ payee: 'StreamFlix GmbH', key: 'streamflix', typicalMinor: 1299n, yearlyMinor: 15588n });
    expect(matchesContract('streamflix', [{ name: 'Streaming', provider: 'StreamFlix' }])).toBe(true);
    expect(matchesContract('streamflix', [{ name: 'Handy', provider: 'Funk AG' }])).toBe(false);
    // schwankender Betrag (> 10 %) → kein Abo
    expect(recurringWithoutSeries([...abo.slice(0, 3), tx('2026-11-03', -2000, { counterparty: 'StreamFlix GmbH' })], '2026-12')).toHaveLength(1);
    expect(recurringWithoutSeries([tx('2026-09-03', -1000, { counterparty: 'X' }), tx('2026-10-03', -1500, { counterparty: 'X' }), tx('2026-11-03', -1000, { counterparty: 'X' })], '2026-12')).toEqual([]);
  });
});

describe('Finanzregeln im Assistenten', () => {
  async function setup() {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const ledger = new Ledger(db, store);
    await ledger.ensureDefaultCategories();
    const cats = await ledger.categories('ausgabe');
    const food = cats.find((c) => c.name === 'Lebensmittel')!.id;
    const giro = await ledger.createAccount({ name: 'Giro', kind: 'giro', openingBalance: eur('5.000'), openingDate: '2026-01-01' });
    return { db, store, ledger, food, giro, contracts: new Contracts(db, store, ledger) };
  }
  const notices = async (db: Awaited<ReturnType<typeof migratedDb>>, now: Date) => {
    await evaluateNotices(db, registry, { lastBackupAt: now.toISOString(), persistentStorage: true }, now);
    return openNotices(db, new Set(registry.enabledIds()), now);
  };

  it('Budget-Prognose, auffällige Ausgabe, Anstieg, Abo ohne Vertrag', async () => {
    const { db, store, ledger, food, giro } = await setup();
    for (const [d, a] of [['2026-08-05', '-40'], ['2026-08-20', '-40'], ['2026-09-05', '-40'], ['2026-09-20', '-40'], ['2026-10-05', '-40'], ['2026-10-20', '-40'], ['2026-11-05', '-120'], ['2026-11-20', '-120']] as const)
      await ledger.addTransaction({ accountId: giro, date: d, amount: eur(a), counterparty: 'Markt', categoryId: food });
    for (const d of ['2026-08-02', '2026-09-02', '2026-10-02', '2026-11-02']) await ledger.addTransaction({ accountId: giro, date: d, amount: eur('-9,99'), counterparty: 'MusikAbo' });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-03', amount: eur('-300'), counterparty: 'Delikatessen', categoryId: food });
    await new Planning(db, store, ledger).createBudget({ categoryId: food, amount: eur('1.000') });
    const now = new Date('2026-12-09T12:00:00');
    const list = await notices(db, now);
    const by = (id: string) => list.filter((n) => n.rule_id === id);
    expect(by('finance.ausgabe-auffaellig')[0]).toMatchObject({ title: expect.stringContaining('300,00 €'), next_step: expect.any(String) });
    expect(by('finance.kategorie-anstieg')[0]?.title).toMatch(/Lebensmittel: im November 2026 \d+ % mehr/);
    expect(by('contracts.abo-ohne-vertrag')[0]?.title).toMatch(/MusikAbo/);
    // 300 € nach 9 von 31 Tagen → hochgerechnet 1.033 € > 1.000 €
    expect(by('finance.budget-prognose')[0]?.title).toMatch(/hochgerechnet 1\.033,33 € von 1\.000,00 €/);
    expect(by('finance.budget-prognose')[0]?.facts.length).toBe(3);
  });

  it('Preiserhöhung mit Sonderkündigungs-Hinweis; doppelte Versicherung', async () => {
    const { db, store, ledger, contracts } = await setup();
    const base = { startDate: '2025-01-01', minTermMonths: 12, renewal: 'verlaengerung' as const, renewalMonths: 12, noticeValue: 1, noticeUnit: 'monate' as const, costInterval: 'monatlich' as const };
    const strom = await contracts.create({ ...base, name: 'Strom Wohnung', category: CAT, provider: 'Stadtwerke', cost: eur('80') }, '2026-12-09');
    await contracts.changePrice(strom, eur('92'), '2026-12-01', '2026-12-09');
    const ins = new Insurance(db, store, contracts, ledger);
    const hr = { ...base, costInterval: 'jaehrlich' as const, cost: eur('96') };
    await ins.createPolicy({ ...hr, name: 'Hausrat A' }, { kind: 'hausrat' }, '2026-12-09');
    await ins.createPolicy({ ...hr, name: 'Hausrat B' }, { kind: 'hausrat' }, '2026-12-09');
    const list = await notices(db, new Date('2026-12-09T12:00:00'));
    const p = list.find((n) => n.rule_id === 'contracts.preiserhoehung');
    expect(p?.title).toBe('Strom Wohnung: Preis steigt um 15 %');
    expect(p?.explanation).toMatch(/§ 41 Abs\. 5 EnWG/);
    expect(list.find((n) => n.rule_id === 'insurance.doppelt')?.title).toBe('2× Hausrat: doppelt versichert?');
  });
});
