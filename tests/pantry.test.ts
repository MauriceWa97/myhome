import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Pantry, PantryError, stockState } from '../src/modules/pantry/pantry';
import { addQty, cmpQty, parseQty, QuantityError, subQty, sumQty } from '../src/core/quantity';
import { evaluateNotices, openNotices } from '../src/core/notices';
import { parseEuroInput as eur } from '../src/core/money';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  return { db, store, pan: new Pantry(db, store) };
}

describe('Mengen', () => {
  it('rechnet als Dezimaltext ohne Gleitkomma', () => {
    expect(parseQty('1,5')).toBe('1.5');
    expect(parseQty('0,100')).toBe('0.1');
    expect(parseQty(' ')).toBeNull();
    expect(() => parseQty('1,2345')).toThrow(QuantityError);
    expect(() => parseQty('-1')).toThrow(QuantityError);
    expect(addQty('0.1', '0.2')).toBe('0.3');
    expect(subQty('1', '0.75')).toBe('0.25');
    expect(sumQty(['0.1', '0.2', '0.3'])).toBe('0.6');
    expect(cmpQty('2', '10')).toBe(-1);
  });
});

describe('Vorräte', () => {
  it('trennt MHD und Verbrauchsdatum in der Bewertung', () => {
    const base = { opened_on: null, location: 'kuehlschrank' as const };
    expect(stockState({ ...base, best_before: '2026-12-01', use_by: null }, null, TODAY).state).toBe('mhd-abgelaufen');
    expect(stockState({ ...base, best_before: null, use_by: '2026-12-08' }, null, TODAY).state).toBe('nicht-essen');
    expect(stockState({ ...base, best_before: null, use_by: TODAY }, null, TODAY).state).toBe('verbrauchen');
    expect(stockState({ ...base, best_before: '2026-12-11', use_by: null }, null, TODAY).state).toBe('bald');
    expect(stockState({ ...base, best_before: '2027-01-30', use_by: null }, null, TODAY).state).toBe('ok');
    // geöffnete Milch: 3 Tage nach Öffnen
    const milk = stockState({ ...base, opened_on: '2026-12-05', best_before: '2026-12-20', use_by: null }, 3, TODAY);
    expect(milk).toMatchObject({ state: 'mhd-abgelaufen', openedUntil: '2026-12-08' });
    // eingefroren: Daten nur noch informativ
    expect(stockState({ opened_on: null, location: 'gefrierschrank', best_before: '2026-11-01', use_by: '2026-11-01' }, null, TODAY).state).toBe('ok');
  });

  it('Produkte mit Mindestbestand, Bestände, Teilverbrauch, Weggeworfenes', async () => {
    const { db, pan } = await setup();
    expect((await schemaVersions(db))['household.pantry']).toBe(1);
    const milch = await pan.createProduct({ name: 'Milch', unit: 'l', location: 'kuehlschrank', minQty: '2', openedDays: 3, barcode: '4000000000001', price: eur('1,19'), priceQty: '1' }, TODAY);
    await expect(pan.createProduct({ name: 'Andere Milch', barcode: '4000000000001' })).rejects.toThrow(/gehört schon/);
    await expect(pan.createProduct({ name: 'X', barcode: '12ab' })).rejects.toThrow(PantryError);
    expect((await pan.byBarcode('4000 0000 00001'))?.id).toBe(milch);
    const a = await pan.addStock({ productId: milch, quantity: '1', bestBefore: '2026-12-20', addedOn: TODAY });
    expect((await pan.products())[0]).toMatchObject({ total: '1', belowMin: true, missing: '1' });
    expect((await pan.belowMinimum()).map((p) => p.name)).toEqual(['Milch']);
    const b = await pan.addStock({ productId: milch, quantity: '1,5', bestBefore: '2026-12-11', addedOn: TODAY });
    expect((await pan.products())[0]).toMatchObject({ total: '2.5', belowMin: false });
    // Teilverbrauch und Überverbrauch
    expect(await pan.consume(b, { quantity: '0,5', date: TODAY })).toBe('1');
    await expect(pan.consume(b, { quantity: '2', date: TODAY })).rejects.toThrow(/nur 1/);
    // Rezept-Verbrauch nimmt zuerst, was früher abläuft (b: MHD 11.12.)
    expect(await pan.consumeProduct(milch, '1,25', TODAY)).toBeNull();
    const left = await pan.stocks({ productId: milch, today: TODAY });
    expect(left.map((s) => [s.id, s.quantity])).toEqual([[a, '0.75']]);
    expect(await pan.consumeProduct(milch, '2', TODAY)).toBe('1.25');
    expect(await pan.stocks({ productId: milch, today: TODAY })).toEqual([]);
    const hack = await pan.createProduct({ name: 'Hackfleisch', unit: 'g', location: 'kuehlschrank' });
    const h = await pan.addStock({ productId: hack, quantity: '500', useBy: '2026-12-08', addedOn: '2026-12-06' });
    await pan.consume(h, { date: TODAY, kind: 'weggeworfen', reason: 'Verbrauchsdatum überschritten' });
    const use = await pan.usage('2026-12-01', TODAY);
    expect(use).toEqual([
      { productId: hack, name: 'Hackfleisch', unit: 'g', used: '0', wasted: '500' },
      { productId: milch, name: 'Milch', unit: 'l', used: '2.5', wasted: '0' },
    ]);
  });

  it('Einfrieren setzt Datum, Öffnen verkürzt Haltbarkeit, Hinweise', async () => {
    const { db, pan } = await setup();
    const milch = await pan.createProduct({ name: 'Milch', unit: 'l', location: 'kuehlschrank', openedDays: 3, minQty: '1' });
    const s = await pan.addStock({ productId: milch, quantity: '1', bestBefore: '2026-12-30', addedOn: TODAY });
    await pan.open(s, '2026-12-08');
    expect((await pan.expiring(TODAY))[0]).toMatchObject({ state: 'bald', openedUntil: '2026-12-11' });
    const hack = await pan.createProduct({ name: 'Hackfleisch', unit: 'g', location: 'kuehlschrank' });
    const h = await pan.addStock({ productId: hack, quantity: '400', useBy: '2026-12-08', addedOn: '2026-12-06' });
    const brot = await pan.createProduct({ name: 'Brot', location: 'vorrat' });
    const b = await pan.addStock({ productId: brot, quantity: '1', bestBefore: '2026-12-10', addedOn: TODAY });
    await pan.move(b, 'gefrierschrank', TODAY);
    expect((await pan.stock(b)).frozen_on).toBe(TODAY);
    expect((await pan.stocks({ today: TODAY })).find((x) => x.id === b)!.state).toBe('ok');
    await evaluateNotices(db, registry, {}, new Date(`${TODAY}T10:00:00`));
    const n = await openNotices(db, new Set(registry.enabledIds()));
    const byRule = (r: string) => n.filter((x) => x.rule_id === r);
    expect(byRule('pantry.verbrauchsdatum')).toHaveLength(1);
    expect(byRule('pantry.verbrauchsdatum')[0]).toMatchObject({ severity: 'kritisch', title: 'Hackfleisch: Verbrauchsdatum überschritten – nicht mehr essen' });
    void h;
    expect(byRule('pantry.bald')[0]!.title).toBe('Milch bald verbrauchen');
    expect(byRule('pantry.mindestbestand')).toHaveLength(0);
    await pan.consume(s, { date: TODAY });
    await evaluateNotices(db, registry, {}, new Date(`${TODAY}T11:00:00`));
    expect((await openNotices(db, new Set(registry.enabledIds()))).filter((x) => x.rule_id === 'pantry.mindestbestand')[0]!.title).toBe('Milch unter Mindestbestand');
  });
});

describe('Barcode', () => {
  it('prüft GS1-Prüfziffern', async () => {
    const { validGtin } = await import('../src/platform/barcode');
    expect(validGtin('4000000123453')).toBe(true);
    expect(validGtin('4000000123454')).toBe(false);
    expect(validGtin('96385074')).toBe(true);
    expect(validGtin('12345')).toBe(false);
  });
});
