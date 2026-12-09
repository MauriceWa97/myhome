import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { ModuleRegistry } from '../src/core/modules/registry';
import { MODULES } from '../src/modules/catalog';
import { Pantry } from '../src/modules/pantry/pantry';
import { lastFullMonth } from '../src/modules/pantry/notices';
import { Recipes } from '../src/modules/recipes/recipes';
import { Ledger } from '../src/modules/finance/ledger';
import { Contracts } from '../src/modules/contracts/contracts';
import { Insurance } from '../src/modules/insurance/insurance';
import { Inventory } from '../src/modules/inventory/inventory';
import { Devices } from '../src/modules/devices/devices';
import { Tasks } from '../src/core/tasks';
import { Meters } from '../src/core/meters';
import { addDays, weeklyReview } from '../src/core/weeklyReview';
import { parseEuroInput as eur } from '../src/core/money';
import { evaluateNotices, openNotices } from '../src/core/notices';

type Db = Awaited<ReturnType<typeof migratedDb>>;
const notices = async (db: Db, now: Date, reg = registry) => {
  await evaluateNotices(db, reg, { lastBackupAt: now.toISOString(), persistentStorage: true }, now);
  return openNotices(db, new Set(reg.enabledIds()), now);
};
const NOW = new Date('2026-12-09T12:00:00');

describe('Assistent: Haushalt, Wohnung, Energie', () => {
  it('Monatsgrenzen für den Rückblick', () => {
    expect(lastFullMonth('2026-12-09')).toEqual({ from: '2026-11-01', to: '2026-11-30', label: 'November 2026' });
    expect(lastFullMonth('2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31', label: 'Dezember 2025' });
    expect(lastFullMonth('2028-03-01').to).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('Weggeworfenes mit geschätztem Wert; Resteverwertung schlägt Rezept vor', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const pantry = new Pantry(db, store);
    const milch = await pantry.createProduct({ name: 'Milch', unit: 'ml', price: eur('1,20'), priceQty: '1000' });
    const brot = await pantry.createProduct({ name: 'Brot', unit: 'Stück' });
    const kaese = await pantry.createProduct({ name: 'Käse', unit: 'g', price: eur('2,50'), priceQty: '250' });
    for (const [p, q] of [[milch, '2000'], [brot, '1'], [kaese, '500']] as const) {
      const s = await pantry.addStock({ productId: p, quantity: q, addedOn: '2026-11-01' });
      await pantry.consume(s, { quantity: q === '2000' ? '1500' : q, date: '2026-11-20', kind: 'weggeworfen' });
    }
    const w = await pantry.wasted('2026-11-01', '2026-11-30');
    expect(w.totalMinor).toBe(680n); // 1,5 l Milch = 1,80 € + 500 g Käse = 5,00 €
    expect(w.unpriced).toBe(1);
    expect(w.list[0]!.name).toBe('Käse');

    const sahne = await pantry.createProduct({ name: 'Sahne', unit: 'ml' });
    await pantry.addStock({ productId: sahne, quantity: '200', bestBefore: '2026-12-11', addedOn: '2026-12-01' });
    await new Recipes(db, store, pantry, null).create({ title: 'Sahnesoße', servings: 2, ingredients: [{ name: 'Sahne', quantity: '200', unit: 'ml' }] });

    const list = await notices(db, NOW);
    const weg = list.find((n) => n.rule_id === 'pantry.weggeworfen');
    expect(weg?.title).toBe('November 2026: 3 Lebensmittel weggeworfen (etwa 6,80 €)');
    expect(weg?.facts.at(-1)).toEqual({ label: 'Geschätzt gesamt', value: '6,80 €' });
    const rest = list.find((n) => n.rule_id === 'household.resteverwertung');
    expect(rest).toMatchObject({ title: 'Resteverwertung: Sahnesoße', next_step: '„Sahnesoße“ in den Wochenplan legen.' });
    expect(rest?.facts[0]?.value).toMatch(/nutzt Sahne · 1 von 1/);

    // Ohne Vorräte-Modul fällt die modulübergreifende Regel weg
    const reg = new ModuleRegistry(MODULES);
    for (const id of registry.enabledIds()) reg.setEnabled(id, true);
    reg.setEnabled('household.pantry', false);
    expect(reg.activeNoticeRules().some((r) => r.id === 'household.resteverwertung')).toBe(false);
  });

  it('Unterversicherung: Inventarwert gegen Hausrat-Summe', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const ledger = new Ledger(db, store);
    const ins = new Insurance(db, store, new Contracts(db, store, ledger), ledger);
    const base = { startDate: '2025-01-01', minTermMonths: 12, renewal: 'verlaengerung' as const, renewalMonths: 12, noticeValue: 1, noticeUnit: 'monate' as const, costInterval: 'jaehrlich' as const, cost: eur('96') };
    await ins.createPolicy({ ...base, name: 'Hausrat' }, { kind: 'hausrat', insuredSum: eur('10.000') }, '2026-12-09');
    const inv = new Inventory(db, store, null);
    await inv.createItem({ name: 'Sofa', price: eur('2.000') });
    expect((await notices(db, NOW)).some((n) => n.rule_id === 'home.unterversichert')).toBe(false);
    await inv.createItem({ name: 'Fernseher', price: eur('3.500'), quantity: 2 });
    await inv.createItem({ name: 'Bild' });
    const n = (await notices(db, NOW)).find((x) => x.rule_id === 'home.unterversichert');
    expect(n).toMatchObject({ severity: 'info', title: 'Inventar erreicht 90 % der Hausrat-Summe' });
    expect(n?.explanation).toMatch(/§ 75 VVG/);
    expect(n?.facts).toContainEqual({ label: 'Anteil', value: '90 %' });
    await inv.createItem({ name: 'Laptop', price: eur('1.500') });
    expect((await notices(db, NOW)).find((x) => x.rule_id === 'home.unterversichert')).toMatchObject({ severity: 'warnung', title: 'Hausrat womöglich unterversichert' });
    expect(n?.facts).toContainEqual({ label: 'Ohne Preis', value: '1 Gegenstände' });
  });

  it('Fenster offen bei laufender Heizung; schwache Batterie', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'simulation');
    const inv = new Inventory(db, store, null);
    const res = await inv.createResidence({ name: 'Wohnung', current: true });
    const wohn = await inv.createRoom(res, { name: 'Wohnzimmer' });
    const dev = new Devices(db, store);
    const fenster = await dev.create({ kind: 'fenster', name: 'Fenster Wohnzimmer', roomId: wohn });
    await dev.create({ kind: 'thermostat', name: 'Heizung Wohnzimmer', roomId: wohn });
    expect((await notices(db, NOW)).some((n) => n.rule_id === 'smarthome.fenster-heizung')).toBe(false);
    await store.update('sh_device', fenster, { state: JSON.stringify({ open: true, battery: 12 }) });
    const list = await notices(db, NOW);
    expect(list.find((n) => n.rule_id === 'smarthome.fenster-heizung')).toMatchObject({ title: 'Wohnzimmer: Fenster offen, Heizung läuft' });
    expect(list.find((n) => n.rule_id === 'smarthome.batterie')?.title).toBe('Batterie schwach: Fenster Wohnzimmer');
    await store.update('sh_device', fenster, { state: JSON.stringify({ open: false, battery: 12 }) });
    expect((await notices(db, NOW)).some((n) => n.rule_id === 'smarthome.fenster-heizung')).toBe(false);
  });

  it('Wochenrückblick fasst die letzten 7 Tage zusammen', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const ledger = new Ledger(db, store);
    await ledger.ensureDefaultCategories();
    const food = (await ledger.categories('ausgabe')).find((c) => c.name === 'Lebensmittel')!.id;
    const giro = await ledger.createAccount({ name: 'Giro', kind: 'giro', openingBalance: eur('1.000'), openingDate: '2026-01-01' });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-05', amount: eur('-60'), counterparty: 'Markt', categoryId: food });
    await ledger.addTransaction({ accountId: giro, date: '2026-11-30', amount: eur('-40'), counterparty: 'Markt', categoryId: food });
    const tasks = new Tasks(db, store);
    const t = await tasks.create({ title: 'Müll rausbringen', dueDate: '2026-12-08' });
    await tasks.complete(t, '2026-12-08', new Date('2026-12-08T10:00:00'));
    await tasks.create({ title: 'Steuer', dueDate: '2026-12-01' });
    const meters = new Meters(db, store);
    const m = await meters.createMeter({ kind: 'strom', label: 'Strom' });
    for (const [d, v] of [['2026-11-25', '1000'], ['2026-12-02', '1035'], ['2026-12-09', '1056']]) await meters.addReading(m, { date: d!, value: v!, today: '2026-12-09' });
    const pantry = new Pantry(db, store);
    const r = await weeklyReview({ db, activeModules: new Set(registry.enabledIds()), ledger, tasks, pantry, meters }, '2026-12-09');
    expect(r.from).toBe('2026-12-03');
    const sec = (id: string) => r.sections.find((s) => s.id === id)!;
    expect(sec('finanzen').lines[0]).toEqual({ label: 'Ausgaben', value: '60,00 €', hint: 'Vorwoche 40,00 € (+20,00 €)' });
    expect(sec('finanzen').lines[2]).toEqual({ label: 'Lebensmittel', value: '60,00 €' });
    expect(sec('aufgaben').lines).toContainEqual({ label: 'Erledigt', value: '1', hint: 'Müll rausbringen' });
    expect(sec('aufgaben').lines).toContainEqual({ label: 'Überfällig', value: '1', hint: 'Steuer' });
    expect(sec('verbrauch').lines[0]).toEqual({ label: 'Strom', value: '21 kWh', hint: 'Vorwoche 35 kWh' });
    expect(sec('fristen').lines).toEqual([]);
    expect(sec('vorraete').lines[0]!.value).toBe('nichts');
    // ohne Module keine Abschnitte, Fristen und Hinweise bleiben
    const bare = await weeklyReview({ db, activeModules: new Set() }, '2026-12-09');
    expect(bare.sections.map((s) => s.id)).toEqual(['fristen', 'hinweise']);
  });
});
