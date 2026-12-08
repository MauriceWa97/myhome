import { describe, expect, it } from 'vitest';
import { memoryDb, migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger, LedgerError } from '../src/modules/finance/ledger';
import { money, parseEuroInput, formatMoney } from '../src/core/money';
import { schemaVersions } from '../src/core/db/migrations';
import { search } from '../src/core/search';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  const giro = await ledger.createAccount({ name: 'Girokonto Test', kind: 'giro', openingBalance: parseEuroInput('1.000,00'), openingDate: '2026-12-01' });
  const spar = await ledger.createAccount({ name: 'Tagesgeld Test', kind: 'spar', openingDate: '2026-12-01' });
  return { db, store, ledger, giro, spar };
}
const bal = async (l: Ledger, id: string) => (await l.accounts()).find((a) => a.id === id)!;

describe('Haushaltsbuch', () => {
  it('Migrationen finance.ledger sind angelegt', async () => {
    const { db } = await setup();
    expect((await schemaVersions(db))['finance.ledger']).toBe(2);
  });

  it('Kontostand = Anfangssaldo + gebuchte Beträge, exakt in Cent', async () => {
    const { ledger, giro } = await setup();
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: parseEuroInput('-0,10'), counterparty: 'Bäckerei' });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: parseEuroInput('-0,20'), counterparty: 'Bäckerei' });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-03', amount: parseEuroInput('2.500,00'), counterparty: 'Arbeitgeber' });
    expect(formatMoney((await bal(ledger, giro)).balance)).toBe('3.499,70 €');
  });

  it('Buchungen vor dem Startdatum zählen nicht zum Kontostand', async () => {
    const { ledger, giro } = await setup();
    await ledger.addTransaction({ accountId: giro, date: '2026-11-30', amount: money(-5000) });
    expect((await bal(ledger, giro)).balance.minor).toBe(100000n);
  });

  it('geplant vs. tatsächlich', async () => {
    const { ledger, giro } = await setup();
    const id = await ledger.addTransaction({ accountId: giro, date: '2026-12-15', amount: money(-80000), counterparty: 'Vermieter', status: 'geplant' });
    let a = await bal(ledger, giro);
    expect(a.balance.minor).toBe(100000n);
    expect(a.plannedBalance.minor).toBe(20000n);
    await ledger.markActual(id);
    a = await bal(ledger, giro);
    expect(a.balance.minor).toBe(20000n);
  });

  it('Umbuchung: zwei Seiten, Summe 0, keine Einnahme/Ausgabe', async () => {
    const { ledger, giro, spar } = await setup();
    await ledger.addTransfer({ fromAccountId: giro, toAccountId: spar, date: '2026-12-05', amount: parseEuroInput('300') });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-05', amount: parseEuroInput('-45,99'), counterparty: 'Supermarkt' });
    expect((await bal(ledger, giro)).balance.minor).toBe(100000n - 30000n - 4599n);
    expect((await bal(ledger, spar)).balance.minor).toBe(30000n);
    const t = await ledger.totals('2026-12-01', '2026-12-31');
    expect(t.income.minor).toBe(0n);
    expect(t.expense.minor).toBe(-4599n);
    const txs = await ledger.transactions({ accountId: spar });
    expect(txs[0]!.counter_account_id).toBe(giro);
  });

  it('Umbuchung ändern ändert beide Seiten; Löschen und Wiederherstellen gemeinsam', async () => {
    const { ledger, store, giro, spar } = await setup();
    const g = await ledger.addTransfer({ fromAccountId: giro, toAccountId: spar, date: '2026-12-05', amount: money(10000) });
    await ledger.updateTransfer(g, { amount: money(25000) });
    expect((await bal(ledger, spar)).balance.minor).toBe(25000n);
    expect((await bal(ledger, giro)).balance.minor).toBe(75000n);
    const leg = (await ledger.transactions({ accountId: giro }))[0]!;
    await expect(ledger.updateTransaction(leg.id, { amount: money(-1) })).rejects.toThrow(LedgerError);
    await ledger.deleteTransaction(leg.id);
    expect((await bal(ledger, spar)).balance.minor).toBe(0n);
    expect((await store.trash()).filter((t) => t.table === 'fin_transaction')).toHaveLength(2);
    await store.restore('fin_transaction', leg.id);
    expect((await bal(ledger, spar)).balance.minor).toBe(25000n);
    expect((await bal(ledger, giro)).balance.minor).toBe(75000n);
  });

  it('lehnt ungültige Eingaben ab', async () => {
    const { ledger, giro } = await setup();
    await expect(ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: money(0) })).rejects.toThrow('nicht 0');
    await expect(ledger.addTransaction({ accountId: giro, date: '02.12.2026', amount: money(1) })).rejects.toThrow('Datum');
    await expect(ledger.addTransaction({ accountId: 'gibt-es-nicht', date: '2026-12-02', amount: money(1) })).rejects.toThrow('Konto');
    await expect(ledger.addTransfer({ fromAccountId: giro, toAccountId: giro, date: '2026-12-02', amount: money(1) })).rejects.toThrow();
    await expect(ledger.createAccount({ name: 'X', kind: 'giro', openingDate: '2026-12-01', ibanLast4: 'DE12' })).rejects.toThrow('IBAN');
  });

  it('Buchungen sind durchsuchbar, Konten archivierbar', async () => {
    const { db, ledger, giro } = await setup();
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: money(-1299), counterparty: 'Streamingdienst', purpose: 'Monatsabo Dezember' });
    const hits = await search(db, 'monatsabo', new Set(['finance.ledger']));
    expect(hits.some((h) => h.entity_type === 'fin_transaction')).toBe(true);
    await ledger.updateAccount(giro, { archived: true });
    expect((await ledger.accounts()).map((a) => a.id)).not.toContain(giro);
    expect((await ledger.accounts({ includeArchived: true })).map((a) => a.id)).toContain(giro);
  });

  it('Simulationsraum schreibt is_simulated = 1', async () => {
    const db = await migratedDb();
    const ledger = new Ledger(db, new EntityStore(db, 'simulation'));
    await ledger.createAccount({ name: 'Sim', kind: 'giro', openingDate: '2026-12-01' });
    expect(await db.query('SELECT is_simulated FROM fin_account')).toEqual([{ is_simulated: 1 }]);
  });
});

import { categorize, normalize, type CategoryRule } from '../src/modules/finance/categorize';
import { migrate } from '../src/core/db/migrations';
import { LEDGER_MIGRATIONS } from '../src/modules/finance/schema';
import { CORE_MIGRATIONS } from '../src/core/db/coreSchema';

describe('Kategorisierung (rein)', () => {
  const names = new Map([['lm', 'Lebensmittel'], ['abo', 'Abos & Streaming'], ['geh', 'Gehalt']]);
  const rule = (id: string, p: Partial<CategoryRule>): CategoryRule => ({ id, field: 'gegenpartei', op: 'enthaelt', value: '', direction: 'alle', categoryId: 'lm', priority: 100, enabled: true, ...p });

  it('normalisiert Umlaute, ß, Groß-/Kleinschreibung', () => {
    expect(normalize('  Straßen   CAFÉ ')).toBe('strassen cafe');
  });
  it('findet Regel mit Begründung', () => {
    const m = categorize({ counterparty: 'REWE Markt GmbH', purpose: null, amountMinor: -1000 }, [rule('r1', { value: 'rewe' })], names);
    expect(m?.categoryId).toBe('lm');
    expect(m?.reason).toContain('Empfänger/Auftraggeber enthält „rewe“ → Lebensmittel');
  });
  it('beachtet Richtung, Priorität und Spezifität', () => {
    const rules = [rule('a', { value: 'net', categoryId: 'abo' }), rule('b', { value: 'netflix', categoryId: 'abo' }), rule('c', { value: 'netflix', categoryId: 'geh', direction: 'einnahme' })];
    expect(categorize({ counterparty: 'Netflix', purpose: null, amountMinor: -1299 }, rules, names)?.ruleId).toBe('b');
    expect(categorize({ counterparty: 'Netflix', purpose: null, amountMinor: 500 }, rules, names)?.ruleId).toBe('c');
    const prio = [...rules, rule('d', { value: 'net', categoryId: 'lm', priority: 1 })];
    expect(categorize({ counterparty: 'Netflix', purpose: null, amountMinor: -1299 }, prio, names)?.ruleId).toBe('d');
  });
  it('ignoriert deaktivierte Regeln und gelöschte Kategorien', () => {
    expect(categorize({ counterparty: 'REWE', purpose: null, amountMinor: -1 }, [rule('x', { value: 'rewe', enabled: false })], names)).toBeNull();
    expect(categorize({ counterparty: 'REWE', purpose: null, amountMinor: -1 }, [rule('x', { value: 'rewe', categoryId: 'weg' })], names)).toBeNull();
  });
});

describe('Kategorien und Regeln im Haushaltsbuch', () => {
  it('Migration v1 → v2 übernimmt bestehende Kategorien als manuell', async () => {
    const db = await memoryDb();
    await migrate(db, [CORE_MIGRATIONS, { ...LEDGER_MIGRATIONS, migrations: LEDGER_MIGRATIONS.migrations.slice(0, 1) }]);
    await db.run("INSERT INTO fin_category (id, created_at, updated_at, name, kind) VALUES ('c1', 'x', 'x', 'Test', 'ausgabe')");
    await db.run("INSERT INTO fin_account (id, created_at, updated_at, name, kind, opening_date) VALUES ('a1', 'x', 'x', 'K', 'giro', '2026-01-01')");
    await db.run("INSERT INTO fin_transaction (id, created_at, updated_at, account_id, booking_date, amount_minor, category_id) VALUES ('t1', 'x', 'x', 'a1', '2026-01-02', -100, 'c1'), ('t2', 'x', 'x', 'a1', '2026-01-02', -100, NULL)");
    const r = await migrate(db, registry.migrationSets());
    expect(r.applied.map((a) => `${a.module}@${a.version}`)).toContain('finance.ledger@2');
    expect(await db.query('SELECT id, category_source FROM fin_transaction ORDER BY id')).toEqual([{ id: 't1', category_source: 'manuell' }, { id: 't2', category_source: null }]);
  });

  it('Standardkategorien einmalig; Regel ordnet zu, manuell bleibt erhalten', async () => {
    const { ledger, giro } = await setup();
    expect(await ledger.ensureDefaultCategories()).toBe(true);
    expect(await ledger.ensureDefaultCategories()).toBe(false);
    const cats = await ledger.categories();
    const lm = cats.find((c) => c.name === 'Lebensmittel')!;
    const dm = cats.find((c) => c.name === 'Drogerie & Haushalt')!;
    await ledger.createRule({ field: 'gegenpartei', op: 'enthaelt', value: 'rewe', direction: 'ausgabe', categoryId: lm.id, priority: 100 });
    const auto = await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: money(-2345), counterparty: 'REWE Sagt Danke' });
    const manual = await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: money(-500), counterparty: 'REWE', categoryId: dm.id });
    const none = await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: money(-700), counterparty: 'Kiosk' });
    const get = async (id: string) => (await ledger.transactions()).find((t) => t.id === id)!;
    expect((await get(auto)).category_name).toBe('Lebensmittel');
    expect((await get(auto)).category_reason).toContain('rewe');
    expect((await get(manual)).category_source).toBe('manuell');
    expect((await get(none)).category_id).toBeNull();

    // neue Regel nachträglich anwenden: Kiosk → Lebensmittel; manuelle Zuordnung unverändert
    await ledger.createRule({ field: 'gegenpartei', op: 'gleich', value: 'kiosk', direction: 'alle', categoryId: lm.id, priority: 100 });
    await ledger.createRule({ field: 'beide', op: 'enthaelt', value: 'rewe', direction: 'alle', categoryId: lm.id, priority: 1 });
    expect(await ledger.applyRules()).toBeGreaterThanOrEqual(1);
    expect((await get(none)).category_name).toBe('Lebensmittel');
    expect((await get(manual)).category_id).toBe(dm.id);

    const by = await ledger.totalsByCategory('2026-12-01', '2026-12-31');
    expect(by.find((b) => b.name === 'Lebensmittel')?.total.minor).toBe(-3045n);
    expect(by.find((b) => b.name === 'Drogerie & Haushalt')?.total.minor).toBe(-500n);
  });

  it('Umbuchungen erhalten keine Kategorie, auch nicht durch Regeln', async () => {
    const { ledger, giro, spar } = await setup();
    await ledger.ensureDefaultCategories();
    const lm = (await ledger.categories()).find((c) => c.name === 'Lebensmittel')!;
    await ledger.createRule({ field: 'beide', op: 'enthaelt', value: 'umbuchung', direction: 'alle', categoryId: lm.id, priority: 1 });
    await ledger.addTransfer({ fromAccountId: giro, toAccountId: spar, date: '2026-12-03', amount: money(100) });
    await ledger.applyRules();
    expect((await ledger.transactions()).every((t) => t.category_id === null)).toBe(true);
  });

  it('lehnt ungültige Regeln und doppelte Kategorien ab', async () => {
    const { ledger } = await setup();
    await ledger.ensureDefaultCategories();
    const lm = (await ledger.categories()).find((c) => c.name === 'Lebensmittel')!;
    await expect(ledger.createRule({ field: 'gegenpartei', op: 'enthaelt', value: ' ', direction: 'alle', categoryId: lm.id, priority: 1 })).rejects.toThrow('Suchtext');
    await expect(ledger.createRule({ field: 'gegenpartei', op: 'enthaelt', value: 'abc', direction: 'alle', categoryId: 'nix', priority: 1 })).rejects.toThrow('Kategorie');
    await expect(ledger.createCategory({ name: 'lebensmittel', kind: 'ausgabe' })).rejects.toThrow('bereits');
  });
});
