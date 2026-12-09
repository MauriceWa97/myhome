import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Pantry } from '../src/modules/pantry/pantry';
import { Shopping } from '../src/modules/shopping/shopping';
import { Recipes, RecipeError } from '../src/modules/recipes/recipes';
import { scaleQty } from '../src/core/quantity';
import { formatMoney, parseEuroInput as eur } from '../src/core/money';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const pantry = new Pantry(db, store);
  const shopping = new Shopping(db, store, pantry, null);
  const rec = new Recipes(db, store, pantry, shopping);
  const nudeln = await pantry.createProduct({ name: 'Nudeln', unit: 'g', price: eur('1,29'), priceQty: '500' });
  const sahne = await pantry.createProduct({ name: 'Sahne', unit: 'ml', location: 'kuehlschrank', price: eur('0,99'), priceQty: '200' });
  const lachs = await pantry.createProduct({ name: 'Lachs', unit: 'g', location: 'kuehlschrank' });
  await pantry.addStock({ productId: nudeln, quantity: '1000', addedOn: TODAY });
  await pantry.addStock({ productId: sahne, quantity: '200', bestBefore: '2026-12-10', addedOn: TODAY });
  const id = await rec.create({
    title: 'Lachs-Sahne-Nudeln', servings: 2, minutes: 25, category: 'Hauptgericht', instructions: 'Nudeln kochen, Lachs anbraten, Sahne dazu.',
    ingredients: [
      { name: 'Nudeln', quantity: '250' }, { name: 'Sahne', quantity: '200', unit: 'ml' }, { name: 'Lachs', quantity: '250', unit: 'g' },
      { name: 'Dill', note: 'frisch', optional: true }, { name: 'Salz' },
    ],
  });
  return { db, pantry, shopping, rec, id, nudeln, sahne, lachs };
}

describe('Kochbuch', () => {
  it('skaliert Mengen ohne Gleitkomma', () => {
    expect(scaleQty('250', 3n, 2n)).toBe('375');
    expect(scaleQty('1', 1n, 3n)).toBe('0.333');
    expect(scaleQty('2', 1n, 3n)).toBe('0.667');
  });

  it('verknüpft Zutaten mit Vorräten nur bei passender Einheit und gleicht ab', async () => {
    const { db, rec, id, nudeln, lachs } = await setup();
    expect((await schemaVersions(db))['household.recipes']).toBe(1);
    const ings = await rec.ingredients(id);
    expect(ings.map((g) => [g.name, g.product_id !== null, g.unit])).toEqual([['Nudeln', true, 'g'], ['Sahne', true, 'ml'], ['Lachs', true, 'g'], ['Dill', false, null], ['Salz', false, null]]);
    const n4 = await rec.needs(id, 4);
    expect(n4.map((g) => [g.name, g.quantity, g.status, g.missing])).toEqual([
      ['Nudeln', '500', 'vorhanden', null], ['Sahne', '400', 'teilweise', '200'], ['Lachs', '500', 'fehlt', '500'], ['Dill', null, 'unbekannt', null], ['Salz', null, 'unbekannt', null],
    ]);
    void nudeln; void lachs;
    // andere Einheit → nicht verknüpft
    const x = await rec.create({ title: 'Test', servings: 1, ingredients: [{ name: 'Nudeln', quantity: '1', unit: 'kg' }] });
    expect((await rec.ingredients(x))[0]!.product_id).toBeNull();
    await expect(rec.create({ title: ' ', servings: 2, ingredients: [] })).rejects.toThrow(RecipeError);
    await expect(rec.create({ title: 'X', servings: 0, ingredients: [] })).rejects.toThrow(RecipeError);
  });

  it('berechnet Kosten pro Portion und nennt Zutaten ohne Preis', async () => {
    const { rec, id } = await setup();
    const c = await rec.cost(id);
    // Nudeln 250 g von 1,29 €/500 g = 0,645 → 0,65; Sahne 200 ml = 0,99
    expect(formatMoney(c.total)).toBe('1,64 €');
    expect(formatMoney(c.perServing)).toBe('0,82 €');
    expect(c.withoutPrice).toEqual(['Lachs', 'Salz']);
  });

  it('Kochen bucht Vorräte ab, fehlende Zutaten auf die Einkaufsliste', async () => {
    const { rec, id, pantry, shopping, nudeln, sahne } = await setup();
    expect(await rec.toShopping(id, 2)).toBe(2); // Lachs (fehlt), Salz (unbekannt); Dill optional
    const list = await shopping.defaultList();
    expect((await shopping.items(list)).map((i) => [i.name, i.quantity, i.source])).toEqual([['Lachs', '250', 'rezept'], ['Salz', null, 'rezept']]);
    const short = await rec.cook(id, { date: TODAY });
    expect(short).toEqual([{ name: 'Lachs', missing: '250', unit: 'g' }]);
    expect((await pantry.products()).find((p) => p.id === nudeln)!.total).toBe('750');
    expect((await pantry.products()).find((p) => p.id === sahne)!.total).toBe('0');
  });

  it('Wochenplan summiert Bedarf und zieht den Vorrat einmal ab; Resteverwertung', async () => {
    const { rec, id, shopping } = await setup();
    await rec.addPlan({ date: '2026-12-10', meal: 'abend', recipeId: id });
    await rec.addPlan({ date: '2026-12-12', meal: 'mittag', recipeId: id, servings: 4 });
    await rec.addPlan({ date: '2026-12-11', meal: 'abend', title: 'Essen bei Freunden' });
    await expect(rec.addPlan({ date: '2026-12-11', meal: 'abend' })).rejects.toThrow(RecipeError);
    const plan = await rec.plan('2026-12-07', '2026-12-13');
    expect(plan.map((p) => [p.date, p.meal, p.recipeTitle ?? p.title, p.servings])).toEqual([
      ['2026-12-10', 'abend', 'Lachs-Sahne-Nudeln', 2], ['2026-12-11', 'abend', 'Essen bei Freunden', 2], ['2026-12-12', 'mittag', 'Lachs-Sahne-Nudeln', 4],
    ]);
    // Bedarf: Nudeln 750 (Vorrat 1000 → nichts), Sahne 600 − 200 = 400, Lachs 750, Salz
    const needs = await rec.weekNeeds('2026-12-07', '2026-12-13');
    expect(needs.map((n) => [n.name, n.quantity])).toEqual([['Lachs', '750'], ['Sahne', '400'], ['Salz', null]]);
    expect(await rec.weekToShopping('2026-12-07', '2026-12-13')).toBe(3);
    expect((await shopping.items(await shopping.defaultList()))[0]!.note).toBe('Lachs-Sahne-Nudeln');
    // gekocht → zählt nicht mehr
    await rec.markCooked(plan[0]!.id, '2026-12-10');
    expect((await rec.weekNeeds('2026-12-07', '2026-12-13')).find((n) => n.name === 'Sahne')!.quantity).toBe('200');
    // Sahne läuft morgen ab → Rezept wird zur Resteverwertung vorgeschlagen
    const lo = await rec.leftovers(TODAY);
    expect(lo.map((l) => [l.recipe.title, l.uses, l.available, l.total])).toEqual([['Lachs-Sahne-Nudeln', ['Sahne'], 2, 4]]);
  });
});
