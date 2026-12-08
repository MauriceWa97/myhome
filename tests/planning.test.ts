import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Planning, PlanningError, budgetStatus, goalProgress, monthsUntil } from '../src/modules/planning/planning';
import { money, parseEuroInput as eur } from '../src/core/money';
import { schemaVersions } from '../src/core/db/migrations';
import { evaluateNotices, openNotices } from '../src/core/notices';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const planning = new Planning(db, store, ledger);
  const cats = await ledger.categories('ausgabe');
  const food = cats.find((c) => c.name === 'Lebensmittel')!.id;
  const fun = cats.find((c) => c.name === 'Freizeit & Hobby')!.id;
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('1.000'), openingDate: '2026-12-01' });
  const spar = await ledger.createAccount({ name: 'Tagesgeld Test', kind: 'spar', openingBalance: eur('500'), openingDate: '2026-12-01' });
  return { db, store, ledger, planning, food, fun, giro, spar };
}

describe('Planung (rein)', () => {
  it('Budgetstatus exakt in Cent mit Warnschwelle', () => {
    expect(budgetStatus(eur('100'), eur('-79,99'), 80).level).toBe('ok');
    expect(budgetStatus(eur('100'), eur('-80'), 80).level).toBe('warnung');
    expect(budgetStatus(eur('100'), eur('-100'), 80).level).toBe('warnung');
    const over = budgetStatus(eur('100'), eur('-100,01'), 80);
    expect(over.level).toBe('ueberschritten');
    expect(over.left.minor).toBe(-1n);
    expect(over.percent).toBe(100);
    expect(budgetStatus(eur('300'), eur('-100'), 80).percent).toBe(33);
  });

  it('Monate bis zum Ziel und Monatsbedarf aufgerundet', () => {
    expect(monthsUntil('2026-12-08', '2026-12-31')).toBe(1);
    expect(monthsUntil('2026-12-08', '2027-06-30')).toBe(7);
    expect(monthsUntil('2026-12-08', '2026-11-30')).toBe(1);
    const p = goalProgress(eur('1.000'), eur('0'), '2027-02-28', null, '2026-12-08');
    expect(p.monthsLeft).toBe(3);
    expect(p.neededMonthly!.minor).toBe(33334n); // 333,333… → 333,34
    expect(p.status).toBe('im-plan');
    expect(goalProgress(eur('1.000'), eur('0'), '2027-02-28', eur('300'), '2026-12-08').status).toBe('hinter-plan');
    expect(goalProgress(eur('1.000'), eur('0'), '2027-02-28', eur('400'), '2026-12-08').status).toBe('im-plan');
    expect(goalProgress(eur('1.000'), eur('1.200'), null, null, '2026-12-08')).toMatchObject({ status: 'erreicht', percent: 100 });
    expect(goalProgress(eur('1.000'), eur('100'), '2026-01-01', null, '2026-12-08').status).toBe('termin-vorbei');
    expect(goalProgress(eur('1.000'), eur('100'), null, eur('200'), '2026-12-08')).toMatchObject({ status: 'ohne-termin', reachMonths: 5 });
  });
});

describe('Finanzplanung', () => {
  it('Migration finance.planning v1', async () => {
    const { db } = await setup();
    expect((await schemaVersions(db))['finance.planning']).toBe(1);
  });

  it('Budget je Kategorie und Gesamtbudget aus dem Haushaltsbuch; geplante Ausgaben als Prognose', async () => {
    const { ledger, planning, food, fun, giro } = await setup();
    await planning.createBudget({ categoryId: food, amount: eur('300') });
    await planning.createBudget({ categoryId: null, amount: eur('1.000'), warnPercent: 90 });
    await planning.createBudget({ categoryId: fun, amount: eur('50') });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: eur('-200'), counterparty: 'Supermarkt', categoryId: food });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-03', amount: eur('-60'), counterparty: 'Kino', categoryId: fun });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-20', amount: eur('-50'), counterparty: 'Supermarkt', categoryId: food, status: 'geplant' });
    await ledger.addTransaction({ accountId: giro, date: '2026-11-30', amount: eur('-999'), counterparty: 'Vormonat', categoryId: food });
    const b = await planning.budgets('2026-12');
    const f = b.find((x) => x.category_id === food)!;
    expect(f.used.minor).toBe(20000n);
    expect(f.left.minor).toBe(10000n);
    expect(f.level).toBe('ok');
    expect(f.planned.minor).toBe(-5000n);
    expect(f.forecastLevel).toBe('warnung'); // 250 von 300 ≥ 80 %
    expect(b.find((x) => x.category_id === fun)!.level).toBe('ueberschritten');
    const total = b.find((x) => x.category_id === null)!;
    expect(total.name).toBe('Gesamtbudget (alle Ausgaben)');
    expect(total.used.minor).toBe(26000n);
    expect(b[0]!.category_id).toBeNull();
  });

  it('lehnt doppelte, ungültige und Einnahme-Budgets ab', async () => {
    const { ledger, planning, food } = await setup();
    await planning.createBudget({ categoryId: food, amount: eur('300') });
    await expect(planning.createBudget({ categoryId: food, amount: eur('100') })).rejects.toThrow(PlanningError);
    await expect(planning.createBudget({ categoryId: null, amount: money(0) })).rejects.toThrow('größer als 0');
    await expect(planning.createBudget({ categoryId: null, amount: eur('1'), warnPercent: 0 })).rejects.toThrow('Warnschwelle');
    const salary = (await ledger.categories('einnahme'))[0]!.id;
    await expect(planning.createBudget({ categoryId: salary, amount: eur('1') })).rejects.toThrow('Ausgabenkategorien');
  });

  it('Hinweise bei Warnschwelle und Überschreitung; erledigt sich im Folgemonat', async () => {
    const { db, ledger, planning, food, fun, giro } = await setup();
    await planning.createBudget({ categoryId: food, amount: eur('100') });
    await planning.createBudget({ categoryId: fun, amount: eur('100') });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: eur('-85'), categoryId: food });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: eur('-120'), categoryId: fun });
    const active = new Set(registry.enabledIds());
    await evaluateNotices(db, registry, {}, new Date('2026-12-08T12:00:00'));
    let n = (await openNotices(db, active)).filter((x) => x.rule_id === 'finance.budget');
    expect(n.map((x) => x.title).sort()).toEqual(['Budget „Freizeit & Hobby“ überschritten', 'Budget „Lebensmittel“ zu 85 % verbraucht']);
    expect(n.find((x) => x.title.includes('überschritten'))!.severity).toBe('warnung');
    expect(n.find((x) => x.title.includes('überschritten'))!.explanation).toContain('20,00 € darüber');
    await evaluateNotices(db, registry, {}, new Date('2027-01-03T12:00:00'));
    n = (await openNotices(db, active)).filter((x) => x.rule_id === 'finance.budget');
    expect(n).toHaveLength(0);
  });

  it('Sparziele und Rücklagen: Einzahlungen, Entnahmen, Deckung durch verknüpftes Konto', async () => {
    const { db, planning, spar } = await setup();
    const urlaub = await planning.createGoal({ name: 'Urlaub', kind: 'sparziel', target: eur('1.200'), targetDate: '2027-05-31', monthly: eur('150'), accountId: spar });
    const kfz = await planning.createGoal({ name: 'Kfz-Versicherung', kind: 'ruecklage', target: eur('480'), targetDate: '2027-01-15', accountId: spar });
    await planning.addGoalEntry(urlaub, '2026-12-01', eur('300'));
    await planning.addGoalEntry(kfz, '2026-12-01', eur('400'));
    await expect(planning.addGoalEntry(urlaub, '2026-12-05', eur('-301'))).rejects.toThrow('größer als der Stand');
    const out = await planning.addGoalEntry(urlaub, '2026-12-05', eur('-50'), 'Anzahlung');
    const goals = await planning.goals('2026-12-08');
    const u = goals.find((g) => g.id === urlaub)!;
    expect(u.saved.minor).toBe(25000n);
    expect(u.progress.neededMonthly!.minor).toBe(15834n); // 950 € auf 6 Monate
    expect(u.progress.status).toBe('hinter-plan');
    expect(u.account_name).toBe('Tagesgeld Test');
    const k = goals.find((g) => g.id === kfz)!;
    expect(k.progress.neededMonthly!.minor).toBe(4000n); // 80 € auf 2 Monate
    let alloc = await planning.allocation('2026-12-08');
    expect(alloc[0]).toMatchObject({ name: 'Tagesgeld Test' });
    expect(alloc[0]!.allocated.minor).toBe(65000n);
    expect(alloc[0]!.free.minor).toBe(-15000n);
    await evaluateNotices(db, registry, {}, new Date('2026-12-08T12:00:00'));
    expect((await openNotices(db, new Set(registry.enabledIds()))).some((n) => n.rule_id === 'finance.toepfe-ungedeckt')).toBe(true);
    // Entnahme löschen ok; Einzahlung löschen, die eine spätere Entnahme ungedeckt ließe, nicht
    await planning.addGoalEntry(urlaub, '2026-12-06', eur('-250'));
    const entries = await planning.goalEntries(urlaub);
    const deposit = entries.find((e) => e.amount.minor === 30000n)!;
    await expect(planning.deleteGoalEntry(deposit.id)).rejects.toThrow('Entnahmen');
    await planning.deleteGoalEntry(out);
    alloc = await planning.allocation('2026-12-08');
    expect(alloc[0]!.allocated.minor).toBe(45000n);
  });

  it('Simulationsraum: Planungsdaten mit is_simulated = 1', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'simulation');
    const ledger = new Ledger(db, store);
    await ledger.ensureDefaultCategories();
    const p = new Planning(db, store, ledger);
    const id = await p.createGoal({ name: 'Sim', kind: 'sparziel', target: eur('10') });
    await p.addGoalEntry(id, '2026-12-01', eur('5'));
    const rows = await db.query<{ s: number }>('SELECT MIN(is_simulated) AS s FROM plan_goal_entry');
    expect(rows[0]!.s).toBe(1);
  });
});
