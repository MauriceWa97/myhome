import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, type Money } from '../../core/money';
import { cmpQty, parseQty, scaleQty, subQty, toMilli, toText } from '../../core/quantity';
import type { Pantry } from '../pantry/pantry';
import type { Shopping } from '../shopping/shopping';

/**
 * Kochbuch & Essensplanung (Modul 18). Rezepte mit Portionen und Zutaten, Wochenplan, Vorratsabgleich,
 * Kosten pro Portion (aus Vorräte-Preisen), Resteverwertung. Vorräte und Einkaufsliste sind optional und nur über ihre APIs angebunden.
 */

export class RecipeError extends Error {}
export type Meal = 'fruehstueck' | 'mittag' | 'abend' | 'snack';
export const MEAL_LABEL: Record<Meal, string> = { fruehstueck: 'Frühstück', mittag: 'Mittag', abend: 'Abend', snack: 'Snack' };
export const RECIPE_CATEGORIES = ['Frühstück', 'Hauptgericht', 'Suppe', 'Salat', 'Beilage', 'Dessert', 'Backen', 'Snack', 'Getränk'];

export interface Recipe { id: string; title: string; servings: number; minutes: number | null; category: string | null; tags: string | null; instructions: string | null; source: string | null; favorite: number; notes: string | null; version: number }
export interface Ingredient { id: string; recipe_id: string; product_id: string | null; name: string; quantity: string | null; unit: string | null; note: string | null; optional: number; sort: number }
export interface IngredientInput { name: string; productId?: string | null; quantity?: string | null; unit?: string | null; note?: string | null; optional?: boolean }
export interface RecipeInput { title: string; servings: number; minutes?: number | null; category?: string | null; tags?: string | null; instructions?: string | null; source?: string | null; notes?: string | null; ingredients: IngredientInput[] }
export interface Need { ingredientId: string; name: string; productId: string | null; quantity: string | null; unit: string | null; optional: boolean; have: string | null; missing: string | null; status: 'vorhanden' | 'teilweise' | 'fehlt' | 'unbekannt' }
export interface PlanEntry { id: string; date: string; meal: Meal; recipe_id: string | null; title: string | null; servings: number; cooked_on: string | null; note: string | null; version: number; recipeTitle: string | null }

const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MEALS: Meal[] = ['fruehstueck', 'mittag', 'abend', 'snack'];

export class Recipes {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore, private readonly pantry: Pantry | null, private readonly shopping: Shopping | null) {}

  // ---------- Rezepte ----------
  private async validate(i: RecipeInput) {
    const title = clean(i.title);
    if (!title) throw new RecipeError('Titel fehlt');
    if (!Number.isInteger(i.servings) || i.servings < 1 || i.servings > 100) throw new RecipeError('Portionen bitte als ganze Zahl von 1 bis 100');
    if (i.minutes != null && (!Number.isInteger(i.minutes) || i.minutes < 0 || i.minutes > 10000)) throw new RecipeError('Zeit bitte in ganzen Minuten');
    const ings = [];
    for (const g of i.ingredients) {
      const name = clean(g.name);
      if (!name) continue;
      let unit = clean(g.unit), productId = g.productId ?? null;
      if (this.pantry) {
        const p = productId ? await this.pantry.product(productId) : (await this.pantry.products({ text: name })).find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? null;
        // Verknüpfen nur bei gleicher Einheit, sonst wäre der Vorratsabgleich falsch.
        if (p && (!unit || unit === p.unit)) { productId = p.id; unit = p.unit; } else productId = null;
      }
      ings.push({ product_id: productId, name, quantity: parseQty(g.quantity), unit, note: clean(g.note), optional: g.optional ? 1 : 0 });
    }
    return { title, rec: { title, servings: i.servings, minutes: i.minutes ?? null, category: clean(i.category), tags: clean(i.tags), instructions: clean(i.instructions), source: clean(i.source), notes: clean(i.notes) }, ings };
  }
  async create(i: RecipeInput): Promise<string> {
    const v = await this.validate(i);
    const id = await this.store.create('rec_recipe', v.rec);
    let sort = 0;
    for (const g of v.ings) await this.store.create('rec_ingredient', { recipe_id: id, ...g, sort: (sort += 10) });
    return id;
  }
  async update(id: string, i: RecipeInput, version?: number) {
    await this.recipe(id);
    const v = await this.validate(i);
    await this.store.update('rec_recipe', id, v.rec, version);
    for (const g of await this.ingredients(id)) await this.store.softDelete('rec_ingredient', g.id);
    let sort = 0;
    for (const g of v.ings) await this.store.create('rec_ingredient', { recipe_id: id, ...g, sort: (sort += 10) });
  }
  async setFavorite(id: string, fav: boolean) { await this.store.update('rec_recipe', id, { favorite: fav ? 1 : 0 }); }
  async delete(id: string) {
    for (const g of await this.ingredients(id)) await this.store.softDelete('rec_ingredient', g.id);
    await this.store.softDelete('rec_recipe', id);
  }
  async recipe(id: string): Promise<Recipe> {
    const [r] = await this.db.query<Recipe>('SELECT * FROM rec_recipe WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new RecipeError('Rezept nicht gefunden');
    return r;
  }
  async ingredients(recipeId: string): Promise<Ingredient[]> {
    return this.db.query<Ingredient>('SELECT * FROM rec_ingredient WHERE recipe_id = ? AND deleted_at IS NULL ORDER BY sort', [recipeId]);
  }
  async list(f: { text?: string; category?: string | null; favorites?: boolean } = {}): Promise<(Recipe & { ingredientNames: string })[]> {
    const rows = await this.db.query<Recipe & { ingredientNames: string | null }>(`SELECT r.*, (SELECT GROUP_CONCAT(name, ', ') FROM rec_ingredient i WHERE i.recipe_id = r.id AND i.deleted_at IS NULL) AS ingredientNames
      FROM rec_recipe r WHERE r.deleted_at IS NULL ORDER BY r.favorite DESC, r.title COLLATE NOCASE`);
    const t = (f.text ?? '').trim().toLowerCase();
    return rows.map((r) => ({ ...r, ingredientNames: r.ingredientNames ?? '' }))
      .filter((r) => (!t || r.title.toLowerCase().includes(t) || r.ingredientNames.toLowerCase().includes(t) || (r.tags ?? '').toLowerCase().includes(t))
        && (!f.category || r.category === f.category) && (!f.favorites || r.favorite));
  }

  // ---------- Portionen, Vorrat, Kosten ----------
  /** Zutaten für eine Portionenzahl, mit Vorratsabgleich (nur verknüpfte Zutaten mit Menge). */
  async needs(recipeId: string, servings?: number, haveOverride?: Map<string, string>): Promise<Need[]> {
    const r = await this.recipe(recipeId);
    const n = servings ?? r.servings;
    const totals = haveOverride ?? (this.pantry ? new Map((await this.pantry.products()).map((p) => [p.id, p.total])) : new Map<string, string>());
    return (await this.ingredients(recipeId)).map((g) => {
      const quantity = g.quantity ? scaleQty(g.quantity, BigInt(n), BigInt(r.servings)) : null;
      if (!g.product_id || !quantity || !this.pantry) return { ingredientId: g.id, name: g.name, productId: g.product_id, quantity, unit: g.unit, optional: !!g.optional, have: g.product_id ? totals.get(g.product_id) ?? '0' : null, missing: null, status: 'unbekannt' as const };
      const have = totals.get(g.product_id) ?? '0';
      const missing = cmpQty(have, quantity) >= 0 ? null : subQty(quantity, have);
      return { ingredientId: g.id, name: g.name, productId: g.product_id, quantity, unit: g.unit, optional: !!g.optional, have, missing, status: !missing ? 'vorhanden' as const : toMilli(have) > 0n ? 'teilweise' as const : 'fehlt' as const };
    });
  }
  /** Kosten aus den zuletzt bezahlten Preisen der Vorräte-Produkte; Zutaten ohne Preis werden genannt. */
  async cost(recipeId: string, servings?: number): Promise<{ total: Money; perServing: Money; withoutPrice: string[] }> {
    const r = await this.recipe(recipeId);
    const n = servings ?? r.servings;
    const prices = this.pantry ? new Map((await this.pantry.products()).map((p) => [p.id, p])) : new Map();
    let cents = 0n;
    const withoutPrice: string[] = [];
    for (const g of await this.needs(recipeId, n)) {
      if (g.optional) continue;
      const p = g.productId ? prices.get(g.productId) : null;
      if (!p || p.price_minor == null || !p.price_qty || !g.quantity) { withoutPrice.push(g.name); continue; }
      const den = toMilli(p.price_qty);
      if (den === 0n) { withoutPrice.push(g.name); continue; }
      const num = BigInt(p.price_minor) * toMilli(g.quantity);
      cents += (num * 2n + den) / (2n * den);
    }
    return { total: money(cents), perServing: money((cents * 2n + BigInt(n)) / (2n * BigInt(n))), withoutPrice };
  }
  /** Fehlende Zutaten auf die Einkaufsliste. */
  async toShopping(recipeId: string, servings?: number): Promise<number> {
    if (!this.shopping) throw new RecipeError('Modul „Einkaufsliste“ ist ausgeschaltet');
    const list = await this.shopping.defaultList();
    let n = 0;
    for (const g of await this.needs(recipeId, servings)) {
      if (g.optional) continue;
      if (g.status === 'vorhanden') continue;
      await this.shopping.addItem(list, { name: g.name, productId: g.productId, quantity: g.missing ?? g.quantity, unit: g.unit, source: 'rezept' });
      n++;
    }
    return n;
  }
  /** Kochen: verknüpfte Zutaten aus dem Vorrat abbuchen (zuerst, was früher abläuft). Gibt Fehlmengen zurück. */
  async cook(recipeId: string, o: { servings?: number; date: string; planId?: string }): Promise<{ name: string; missing: string; unit: string | null }[]> {
    if (!DATE.test(o.date)) throw new RecipeError('Datum ungültig');
    const short: { name: string; missing: string; unit: string | null }[] = [];
    if (this.pantry) {
      for (const g of await this.needs(recipeId, o.servings)) {
        if (!g.productId || !g.quantity) continue;
        const miss = await this.pantry.consumeProduct(g.productId, g.quantity, o.date);
        if (miss && !g.optional) short.push({ name: g.name, missing: miss, unit: g.unit });
      }
    }
    if (o.planId) await this.store.update('rec_plan', o.planId, { cooked_on: o.date });
    return short;
  }
  /**
   * Resteverwertung: Rezepte, die bald ablaufende Vorräte verwenden, sortiert nach Anzahl solcher Zutaten
   * und danach, wie viel schon da ist.
   */
  async leftovers(today: string, days = 3): Promise<{ recipe: Recipe; uses: string[]; available: number; total: number }[]> {
    if (!this.pantry) return [];
    const exp = await this.pantry.expiring(today, days);
    const expiring = new Set(exp.filter((s) => s.state !== 'nicht-essen').map((s) => s.product_id));
    if (expiring.size === 0) return [];
    const out = [];
    for (const r of await this.list()) {
      const needs = await this.needs(r.id);
      const uses = needs.filter((g) => g.productId && expiring.has(g.productId)).map((g) => g.name);
      if (!uses.length) continue;
      const req = needs.filter((g) => !g.optional);
      out.push({ recipe: r, uses, available: req.filter((g) => g.status === 'vorhanden').length, total: req.length });
    }
    return out.sort((a, b) => b.uses.length - a.uses.length || (b.available / b.total) - (a.available / a.total) || a.recipe.title.localeCompare(b.recipe.title, 'de'));
  }

  // ---------- Wochenplan ----------
  async plan(from: string, to: string): Promise<PlanEntry[]> {
    const rows = await this.db.query<Omit<PlanEntry, 'recipeTitle'> & { recipe_title: string | null }>(`SELECT p.*, r.title AS recipe_title FROM rec_plan p LEFT JOIN rec_recipe r ON r.id = p.recipe_id AND r.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND p.date BETWEEN ? AND ?`, [from, to]);
    return rows.map(({ recipe_title, ...p }) => ({ ...p, recipeTitle: recipe_title }))
      .sort((a, b) => a.date.localeCompare(b.date) || MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
  }
  async addPlan(i: { date: string; meal: Meal; recipeId?: string | null; title?: string | null; servings?: number; note?: string | null }): Promise<string> {
    if (!DATE.test(i.date)) throw new RecipeError('Datum ungültig');
    if (!MEALS.includes(i.meal)) throw new RecipeError('Mahlzeit ungültig');
    let servings = i.servings;
    if (i.recipeId) servings ??= (await this.recipe(i.recipeId)).servings;
    else if (!clean(i.title)) throw new RecipeError('Rezept oder Gericht fehlt');
    servings ??= 2;
    if (!Number.isInteger(servings) || servings < 1 || servings > 100) throw new RecipeError('Portionen bitte als ganze Zahl von 1 bis 100');
    return this.store.create('rec_plan', { date: i.date, meal: i.meal, recipe_id: i.recipeId || null, title: clean(i.title), servings, note: clean(i.note) });
  }
  async updatePlan(id: string, i: { date: string; meal: Meal; servings: number; note?: string | null }, version?: number) {
    if (!DATE.test(i.date)) throw new RecipeError('Datum ungültig');
    if (!Number.isInteger(i.servings) || i.servings < 1 || i.servings > 100) throw new RecipeError('Portionen bitte als ganze Zahl von 1 bis 100');
    await this.store.update('rec_plan', id, { date: i.date, meal: i.meal, servings: i.servings, note: clean(i.note) }, version);
  }
  async deletePlan(id: string) { await this.store.softDelete('rec_plan', id); }
  async markCooked(id: string, date: string | null) { await this.store.update('rec_plan', id, { cooked_on: date }); }

  /**
   * Einkaufsbedarf für alle noch nicht gekochten Rezepte im Zeitraum: Mengen je Produkt summiert,
   * Vorrat einmal abgezogen (nicht je Rezept).
   */
  async weekNeeds(from: string, to: string): Promise<{ name: string; productId: string | null; quantity: string | null; unit: string | null; recipes: string[] }[]> {
    const map = new Map<string, { name: string; productId: string | null; quantity: string | null; unit: string | null; recipes: string[] }>();
    for (const p of await this.plan(from, to)) {
      if (!p.recipe_id || p.cooked_on || !p.recipeTitle) continue;
      // Rohbedarf ohne Vorratsabzug: leere Bestände übergeben
      for (const g of await this.needs(p.recipe_id, p.servings, new Map())) {
        if (g.optional) continue;
        const key = g.productId ?? `name:${g.name.toLowerCase()}|${g.unit ?? ''}`;
        const e = map.get(key) ?? { name: g.name, productId: g.productId, quantity: null, unit: g.unit, recipes: [] };
        if (g.quantity) e.quantity = e.quantity ? toText(toMilli(e.quantity) + toMilli(g.quantity)) : g.quantity;
        if (!e.recipes.includes(p.recipeTitle)) e.recipes.push(p.recipeTitle);
        map.set(key, e);
      }
    }
    const totals = this.pantry ? new Map((await this.pantry.products()).map((p) => [p.id, p.total])) : new Map<string, string>();
    const out = [];
    for (const e of map.values()) {
      if (e.productId && e.quantity) {
        const have = totals.get(e.productId) ?? '0';
        if (cmpQty(have, e.quantity) >= 0) continue;
        out.push({ ...e, quantity: subQty(e.quantity, have) });
      } else out.push(e);
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }
  async weekToShopping(from: string, to: string): Promise<number> {
    if (!this.shopping) throw new RecipeError('Modul „Einkaufsliste“ ist ausgeschaltet');
    const list = await this.shopping.defaultList();
    const needs = await this.weekNeeds(from, to);
    for (const e of needs) await this.shopping.addItem(list, { name: e.name, productId: e.productId, quantity: e.quantity, unit: e.unit, source: 'rezept', note: e.recipes.join(', ') });
    return needs.length;
  }
}
