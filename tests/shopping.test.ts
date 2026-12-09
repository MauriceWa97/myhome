import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Pantry } from '../src/modules/pantry/pantry';
import { Shopping, ShoppingError } from '../src/modules/shopping/shopping';
import { formatMoney, parseEuroInput as eur } from '../src/core/money';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const pantry = new Pantry(db, store);
  const shop = new Shopping(db, store, pantry, ledger);
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('500'), openingDate: '2026-01-01' });
  return { db, store, ledger, pantry, shop, giro };
}

describe('Einkaufsliste', () => {
  it('fasst Einträge zusammen, verknüpft Produkte und sortiert nach Gang', async () => {
    const { db, pantry, shop } = await setup();
    expect((await schemaVersions(db))['household.shopping']).toBe(1);
    const milch = await pantry.createProduct({ name: 'Milch', unit: 'l', category: 'Milchprodukte' });
    const list = await shop.defaultList();
    expect(await shop.defaultList()).toBe(list);
    const a = await shop.addItem(list, { name: 'milch', quantity: '1' });
    const b = await shop.addItem(list, { name: 'Milch', quantity: '1,5' });
    expect(b).toBe(a);
    await shop.addItem(list, { name: 'Äpfel', category: 'Obst & Gemüse', quantity: '6' });
    await shop.addItem(list, { name: 'Spülmittel' });
    const items = await shop.items(list);
    expect(items.map((i) => [i.name, i.quantity, i.unit, i.product_id])).toEqual([
      ['Äpfel', '6', null, null], ['milch', '2.5', 'l', milch], ['Spülmittel', null, null, null],
    ]);
    await expect(shop.addItem(list, { name: ' ' })).rejects.toThrow(ShoppingError);
  });

  it('schlägt Produkte unter Mindestbestand vor', async () => {
    const { pantry, shop } = await setup();
    const reis = await pantry.createProduct({ name: 'Reis', unit: 'kg', minQty: '2' });
    await pantry.addStock({ productId: reis, quantity: '0,5', addedOn: TODAY });
    await pantry.createProduct({ name: 'Salz', unit: 'Packung', minQty: '1' });
    const list = await shop.defaultList();
    expect((await shop.suggestions(list)).map((s) => [s.name, s.quantity])).toEqual([['Reis', '1.5'], ['Salz', '1']]);
    expect(await shop.addSuggestions(list, [reis])).toBe(1);
    expect((await shop.suggestions(list)).map((s) => s.name)).toEqual(['Salz']);
    expect((await shop.items(list))[0]).toMatchObject({ name: 'Reis', source: 'mindestbestand', quantity: '1.5' });
  });

  it('Abschluss: Vorräte auffüllen, Preise übernehmen, Ausgabe buchen, Offenes übertragen', async () => {
    const { db, ledger, pantry, shop, giro } = await setup();
    const milch = await pantry.createProduct({ name: 'Milch', unit: 'l', location: 'kuehlschrank' });
    const list = await shop.createList({ name: 'Wocheneinkauf', shop: 'Beispielmarkt' });
    const m = await shop.addItem(list, { name: 'Milch', quantity: '2' });
    const brot = await shop.addItem(list, { name: 'Brot' });
    await shop.addItem(list, { name: 'Kaffee' });
    await expect(shop.finish(list, { date: TODAY })).rejects.toThrow(/Noch nichts/);
    await shop.check(m, true, eur('2,38'));
    await shop.check(brot, true, eur('3,49'));
    expect(formatMoney(await shop.checkedTotal(list))).toBe('5,87 €');
    const r = await shop.finish(list, { date: TODAY, accountId: giro, total: eur('6,10') });
    expect(r).toMatchObject({ stocked: 1, carried: 1 });
    // Vorrat und Preis
    const st = await pantry.stocks({ productId: milch, today: TODAY });
    expect(st.map((s) => [s.quantity, s.location])).toEqual([['2', 'kuehlschrank']]);
    expect(await pantry.product(milch)).toMatchObject({ price_minor: 238, price_qty: '2', price_on: TODAY });
    // Buchung mit Kategorie Lebensmittel
    const [tx] = await db.query<{ amount_minor: number; counterparty: string; category_id: string }>('SELECT amount_minor, counterparty, category_id FROM fin_transaction WHERE id = ?', [r.txId!]);
    expect(tx).toMatchObject({ amount_minor: -610, counterparty: 'Beispielmarkt' });
    expect((await ledger.categories('ausgabe')).find((c) => c.id === tx!.category_id)?.name).toBe('Lebensmittel');
    // Liste erledigt, Kaffee auf neuer Liste
    expect((await shop.lists('erledigt'))[0]).toMatchObject({ id: list, total_minor: 610, done_on: TODAY });
    const open = await shop.lists('offen');
    expect(open).toHaveLength(1);
    expect((await shop.items(open[0]!.id)).map((i) => i.name)).toEqual(['Kaffee']);
    expect(formatMoney(await shop.spent('2026-12-01', '2026-12-31'))).toBe('6,10 €');
    await expect(shop.addItem(list, { name: 'X' })).rejects.toThrow(/abgeschlossen/);
  });

  it('funktioniert ohne Vorräte und Haushaltsbuch', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const shop = new Shopping(db, store, null, null);
    const list = await shop.defaultList();
    const a = await shop.addItem(list, { name: 'Batterien', quantity: '4', unit: 'Stück' });
    expect(await shop.suggestions(list)).toEqual([]);
    await shop.check(a, true);
    await expect(shop.finish(list, { date: TODAY, accountId: 'x' })).rejects.toThrow(/Haushaltsbuch/);
    expect((await shop.finish(list, { date: TODAY })).stocked).toBe(0);
  });
});
