import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, type Money } from '../../core/money';
import { addQty, cmpQty, parseQty, subQty, sumQty, toMilli } from '../../core/quantity';

/**
 * Lebensmittel & Vorräte (Modul 16). Produkte mit Mindestbestand, Bestände je Lagerort mit MHD und Verbrauchsdatum,
 * Verbrauchsprotokoll (verbraucht/weggeworfen). Einkaufsliste und Kochbuch lesen über diese API.
 */

export class PantryError extends Error {}
export type Location = 'kuehlschrank' | 'gefrierschrank' | 'vorrat' | 'sonstiges';
export const LOCATION_LABEL: Record<Location, string> = { kuehlschrank: 'Kühlschrank', gefrierschrank: 'Gefrierschrank', vorrat: 'Vorratsschrank', sonstiges: 'Sonstiges' };
export const UNITS = ['Stück', 'g', 'kg', 'ml', 'l', 'Packung', 'Dose', 'Glas', 'Flasche', 'Becher', 'Bund'] as const;
export const CATEGORIES = ['Obst & Gemüse', 'Milchprodukte', 'Fleisch & Fisch', 'Brot & Backwaren', 'Tiefkühl', 'Konserven', 'Trockenwaren', 'Gewürze & Öle', 'Getränke', 'Süßes & Snacks', 'Drogerie', 'Reinigungsmittel', 'Waschmittel', 'Sonstiges'];

/**
 * Ampel je Bestand. Das Verbrauchsdatum (leicht verderblich, z. B. Hackfleisch) ist eine harte Grenze: danach nicht mehr essen.
 * Das MHD ist eine Mindestgarantie: danach prüfen (ansehen, riechen, probieren), oft noch gut.
 */
export type StockState = 'ok' | 'bald' | 'mhd-abgelaufen' | 'verbrauchen' | 'nicht-essen';
export const STATE_LABEL: Record<StockState, string> = {
  ok: 'in Ordnung', bald: 'bald verbrauchen', 'mhd-abgelaufen': 'MHD abgelaufen – prüfen', verbrauchen: 'heute verbrauchen', 'nicht-essen': 'Verbrauchsdatum überschritten – nicht mehr essen',
};

export interface Product {
  id: string; name: string; barcode: string | null; category: string | null; unit: string; location: Location; min_qty: string | null; opened_days: number | null;
  price_minor: number | null; price_qty: string | null; price_on: string | null; notes: string | null; version: number;
}
export interface ProductView extends Product { total: string; stocks: number; belowMin: boolean; missing: string | null; price: Money | null }
export interface Stock {
  id: string; product_id: string; location: Location; quantity: string; best_before: string | null; use_by: string | null; opened_on: string | null; frozen_on: string | null; added_on: string; note: string | null; version: number;
}
export interface StockView extends Stock { productName: string; unit: string; openedUntil: string | null; due: string | null; state: StockState; reason: string }
export interface ProductInput {
  name: string; barcode?: string | null; category?: string | null; unit?: string; location?: Location; minQty?: string | null; openedDays?: number | null; price?: Money | null; priceQty?: string | null; notes?: string | null;
}
export interface StockInput { productId: string; quantity: string; location?: Location; bestBefore?: string | null; useBy?: string | null; openedOn?: string | null; frozenOn?: string | null; addedOn: string; note?: string | null }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const addDays = (d: string, n: number) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)).toISOString().slice(0, 10);
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const de = (d: string) => d.split('-').reverse().join('.');

/** Bewertet einen Bestand. Eingefrorenes zählt nach MHD nur als Hinweis (Tiefkühlware hält meist länger). */
export function stockState(s: Pick<Stock, 'best_before' | 'use_by' | 'opened_on' | 'location'>, openedDays: number | null, today: string, soonDays = 3): { state: StockState; due: string | null; openedUntil: string | null; reason: string } {
  const openedUntil = s.opened_on && openedDays != null ? addDays(s.opened_on, openedDays) : null;
  if (s.use_by && s.location !== 'gefrierschrank') {
    if (s.use_by < today) return { state: 'nicht-essen', due: s.use_by, openedUntil, reason: `Verbrauchsdatum ${de(s.use_by)} überschritten. Lebensmittel mit Verbrauchsdatum nach Ablauf nicht mehr essen.` };
    if (s.use_by === today) return { state: 'verbrauchen', due: s.use_by, openedUntil, reason: 'Verbrauchsdatum ist heute.' };
  }
  if (openedUntil && openedUntil <= today) return { state: openedUntil < today ? 'mhd-abgelaufen' : 'verbrauchen', due: openedUntil, openedUntil, reason: `Geöffnet am ${de(s.opened_on!)}; nach dem Öffnen etwa ${openedDays} ${openedDays === 1 ? 'Tag' : 'Tage'} haltbar. Vor dem Essen prüfen.` };
  if (s.best_before && s.best_before < today && s.location !== 'gefrierschrank') return { state: 'mhd-abgelaufen', due: s.best_before, openedUntil, reason: `MHD ${de(s.best_before)} abgelaufen. Das MHD ist kein Wegwerfdatum: ansehen, riechen, probieren.` };
  const next = [s.location !== 'gefrierschrank' ? s.use_by : null, openedUntil, s.location !== 'gefrierschrank' ? s.best_before : null].filter((x): x is string => !!x).sort()[0] ?? null;
  if (next && days(today, next) <= soonDays) return { state: 'bald', due: next, openedUntil, reason: `${next === s.use_by ? 'Verbrauchsdatum' : next === openedUntil ? 'Nach dem Öffnen haltbar bis' : 'MHD'} ${de(next)}.` };
  return { state: 'ok', due: next, openedUntil, reason: next ? `Haltbar bis ${de(next)}.` : 'Kein Datum eingetragen.' };
}

export class Pantry {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore) {}

  // ---------- Produkte ----------
  private validateProduct(i: ProductInput) {
    const name = clean(i.name);
    if (!name) throw new PantryError('Bezeichnung fehlt');
    const barcode = clean(i.barcode)?.replace(/\s/g, '') ?? null;
    if (barcode && !/^\d{6,14}$/.test(barcode)) throw new PantryError('Barcode bitte als 6 bis 14 Ziffern (EAN/GTIN)');
    const minQty = parseQty(i.minQty);
    const priceQty = parseQty(i.priceQty);
    if (i.openedDays != null && (!Number.isInteger(i.openedDays) || i.openedDays < 0 || i.openedDays > 3650)) throw new PantryError('Haltbarkeit nach dem Öffnen bitte in ganzen Tagen');
    if (i.price && i.price.minor < 0n) throw new PantryError('Preis darf nicht negativ sein');
    return {
      name, barcode, category: clean(i.category), unit: clean(i.unit) ?? 'Stück', location: i.location ?? 'vorrat', min_qty: minQty, opened_days: i.openedDays ?? null,
      price_minor: i.price ? Number(i.price.minor) : null, price_qty: i.price ? (priceQty ?? '1') : null,
    };
  }
  async createProduct(i: ProductInput, today?: string): Promise<string> {
    const v = this.validateProduct(i);
    if (v.barcode) { const [dup] = await this.db.query<{ name: string }>('SELECT name FROM pan_product WHERE barcode = ? AND deleted_at IS NULL', [v.barcode]); if (dup) throw new PantryError(`Barcode gehört schon zu „${dup.name}“`); }
    return this.store.create('pan_product', { ...v, price_on: v.price_minor != null ? (today ?? null) : null, notes: clean(i.notes) });
  }
  async updateProduct(id: string, i: ProductInput, version?: number, today?: string) {
    const v = this.validateProduct(i);
    const old = await this.product(id);
    if (v.barcode) { const [dup] = await this.db.query<{ name: string }>('SELECT name FROM pan_product WHERE barcode = ? AND id <> ? AND deleted_at IS NULL', [v.barcode, id]); if (dup) throw new PantryError(`Barcode gehört schon zu „${dup.name}“`); }
    const priceChanged = v.price_minor !== old.price_minor || v.price_qty !== old.price_qty;
    await this.store.update('pan_product', id, { ...v, price_on: v.price_minor == null ? null : priceChanged ? (today ?? old.price_on) : old.price_on, notes: clean(i.notes) }, version);
  }
  /** Preis aus dem Einkauf übernehmen (Einkaufsliste). */
  async setPrice(id: string, price: Money, priceQty: string, date: string) {
    const q = parseQty(priceQty);
    if (!q || toMilli(q) === 0n) throw new PantryError('Menge zum Preis fehlt');
    await this.store.update('pan_product', id, { price_minor: Number(price.minor), price_qty: q, price_on: date });
  }
  async deleteProduct(id: string) {
    for (const s of await this.stocksOf(id)) await this.store.softDelete('pan_stock', s.id);
    await this.store.softDelete('pan_product', id);
  }
  async product(id: string): Promise<Product> {
    const [p] = await this.db.query<Product>('SELECT * FROM pan_product WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!p) throw new PantryError('Produkt nicht gefunden');
    return p;
  }
  async byBarcode(code: string): Promise<Product | null> {
    const [p] = await this.db.query<Product>('SELECT * FROM pan_product WHERE barcode = ? AND deleted_at IS NULL', [code.replace(/\s/g, '')]);
    return p ?? null;
  }
  /** Alle Produkte mit Gesamtbestand und Mindestbestands-Prüfung. */
  async products(f: { text?: string; location?: Location | null; onlyBelowMin?: boolean } = {}): Promise<ProductView[]> {
    const rows = await this.db.query<Product & { qtys: string | null; n: number }>(`SELECT p.*, GROUP_CONCAT(s.quantity, '|') AS qtys, COUNT(s.id) AS n FROM pan_product p
      LEFT JOIN pan_stock s ON s.product_id = p.id AND s.deleted_at IS NULL WHERE p.deleted_at IS NULL GROUP BY p.id ORDER BY p.name COLLATE NOCASE`);
    const t = (f.text ?? '').trim().toLowerCase();
    return rows.map(({ qtys, n, ...p }) => {
      const total = sumQty(qtys ? qtys.split('|') : []);
      const belowMin = p.min_qty != null && cmpQty(total, p.min_qty) < 0;
      return { ...p, total, stocks: n, belowMin, missing: belowMin ? subQty(p.min_qty!, total) : null, price: p.price_minor != null ? money(BigInt(p.price_minor)) : null };
    }).filter((p) => (!t || p.name.toLowerCase().includes(t) || (p.barcode ?? '').includes(t) || (p.category ?? '').toLowerCase().includes(t))
      && (!f.location || p.location === f.location) && (!f.onlyBelowMin || p.belowMin));
  }
  /** Für die Einkaufsliste: Produkte unter Mindestbestand mit Fehlmenge. */
  async belowMinimum(): Promise<ProductView[]> { return this.products({ onlyBelowMin: true }); }

  // ---------- Bestände ----------
  private validateStock(i: Omit<StockInput, 'productId' | 'addedOn'> & { addedOn?: string }) {
    const quantity = parseQty(i.quantity);
    if (!quantity || toMilli(quantity) === 0n) throw new PantryError('Menge fehlt');
    for (const d of [i.bestBefore, i.useBy, i.openedOn, i.frozenOn, i.addedOn]) if (d && !DATE.test(d)) throw new PantryError('Datum ungültig');
    return { quantity, best_before: i.bestBefore || null, use_by: i.useBy || null, opened_on: i.openedOn || null, frozen_on: i.frozenOn || null, note: clean(i.note) };
  }
  async addStock(i: StockInput): Promise<string> {
    const p = await this.product(i.productId);
    if (!DATE.test(i.addedOn)) throw new PantryError('Datum ungültig');
    const v = this.validateStock(i);
    const location = i.location ?? p.location;
    return this.store.create('pan_stock', { product_id: p.id, location, ...v, frozen_on: v.frozen_on ?? (location === 'gefrierschrank' ? i.addedOn : null), added_on: i.addedOn });
  }
  async updateStock(id: string, i: Omit<StockInput, 'productId' | 'addedOn'>, version?: number) {
    const s = await this.stock(id);
    const v = this.validateStock(i);
    await this.store.update('pan_stock', id, { location: i.location ?? s.location, ...v }, version);
  }
  async open(id: string, date: string) { await this.stock(id); await this.store.update('pan_stock', id, { opened_on: date }); }
  async move(id: string, location: Location, date: string) {
    const s = await this.stock(id);
    await this.store.update('pan_stock', id, { location, frozen_on: location === 'gefrierschrank' ? (s.frozen_on ?? date) : null });
  }
  /**
   * Verbraucht oder entsorgt eine Menge (Standard: alles). Leere Bestände werden entfernt.
   * Gibt die verbleibende Menge zurück.
   */
  async consume(id: string, i: { quantity?: string | null; date: string; kind?: 'verbraucht' | 'weggeworfen'; reason?: string | null }): Promise<string> {
    const s = await this.stock(id);
    const q = parseQty(i.quantity) ?? s.quantity;
    if (toMilli(q) === 0n) throw new PantryError('Menge fehlt');
    if (cmpQty(q, s.quantity) > 0) throw new PantryError(`Es sind nur ${s.quantity.replace('.', ',')} vorhanden`);
    if (!DATE.test(i.date)) throw new PantryError('Datum ungültig');
    await this.store.create('pan_usage', { product_id: s.product_id, date: i.date, quantity: q, kind: i.kind ?? 'verbraucht', reason: clean(i.reason) });
    const rest = subQty(s.quantity, q);
    if (toMilli(rest) === 0n) await this.store.softDelete('pan_stock', id);
    else await this.store.update('pan_stock', id, { quantity: rest });
    return rest;
  }
  /**
   * Verbraucht eine Menge eines Produkts über alle Bestände, zuerst was am frühesten abläuft (Kochbuch).
   * Gibt zurück, was fehlte (null = alles da).
   */
  async consumeProduct(productId: string, quantity: string, date: string): Promise<string | null> {
    let need = parseQty(quantity);
    if (!need) return null;
    await this.product(productId);
    const list = (await this.stocks({ productId })).sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.added_on.localeCompare(b.added_on));
    for (const s of list) {
      if (toMilli(need) <= 0n) break;
      const take = cmpQty(s.quantity, need) <= 0 ? s.quantity : need;
      await this.consume(s.id, { quantity: take, date });
      need = subQty(need, take);
    }
    return toMilli(need) > 0n ? need : null;
  }
  async deleteStock(id: string) { await this.store.softDelete('pan_stock', id); }
  async stock(id: string): Promise<Stock> {
    const [s] = await this.db.query<Stock>('SELECT * FROM pan_stock WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!s) throw new PantryError('Bestand nicht gefunden');
    return s;
  }
  private async stocksOf(productId: string) { return this.db.query<{ id: string }>('SELECT id FROM pan_stock WHERE product_id = ? AND deleted_at IS NULL', [productId]); }
  async stocks(f: { productId?: string; location?: Location | null; today?: string; soonDays?: number } = {}): Promise<StockView[]> {
    const today = f.today ?? new Date().toISOString().slice(0, 10);
    const rows = await this.db.query<Stock & { product_name: string; unit: string; opened_days: number | null }>(`SELECT s.*, p.name AS product_name, p.unit, p.opened_days FROM pan_stock s
      JOIN pan_product p ON p.id = s.product_id AND p.deleted_at IS NULL WHERE s.deleted_at IS NULL ${f.productId ? 'AND s.product_id = ?' : ''} ${f.location ? 'AND s.location = ?' : ''}`,
      [...(f.productId ? [f.productId] : []), ...(f.location ? [f.location] : [])]);
    const rank: Record<StockState, number> = { 'nicht-essen': 0, verbrauchen: 1, 'mhd-abgelaufen': 2, bald: 3, ok: 4 };
    return rows.map(({ product_name, unit, opened_days, ...s }) => ({ ...s, productName: product_name, unit, ...stockState(s, opened_days, today, f.soonDays) }))
      .sort((a, b) => rank[a.state] - rank[b.state] || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.productName.localeCompare(b.productName, 'de'));
  }
  /** Bestände, die bald ablaufen oder abgelaufen sind (Kachel, Hinweise, Resteverwertung). */
  async expiring(today: string, soonDays = 3): Promise<StockView[]> {
    return (await this.stocks({ today, soonDays })).filter((s) => s.state !== 'ok');
  }

  /** Verbrauch und Weggeworfenes im Zeitraum, je Produkt (Grundlage für Auswertungen und Assistent). */
  async usage(from: string, to: string): Promise<{ productId: string; name: string; unit: string; used: string; wasted: string }[]> {
    const rows = await this.db.query<{ product_id: string; name: string; unit: string; kind: string; quantity: string }>(`SELECT u.product_id, p.name, p.unit, u.kind, u.quantity FROM pan_usage u
      JOIN pan_product p ON p.id = u.product_id WHERE u.deleted_at IS NULL AND u.date BETWEEN ? AND ?`, [from, to]);
    const map = new Map<string, { productId: string; name: string; unit: string; used: string; wasted: string }>();
    for (const r of rows) {
      const e = map.get(r.product_id) ?? { productId: r.product_id, name: r.name, unit: r.unit, used: '0', wasted: '0' };
      if (r.kind === 'weggeworfen') e.wasted = addQty(e.wasted, r.quantity); else e.used = addQty(e.used, r.quantity);
      map.set(r.product_id, e);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }
  /**
   * Weggeworfenes im Zeitraum mit geschätztem Wert (letzter bekannter Preis × Menge, auf Cent abgerundet).
   * Produkte ohne Preis haben valueMinor = null.
   */
  async wasted(from: string, to: string): Promise<{ list: { productId: string; name: string; unit: string; wasted: string; valueMinor: bigint | null }[]; totalMinor: bigint; unpriced: number }> {
    const usage = (await this.usage(from, to)).filter((u) => toMilli(u.wasted) > 0n);
    const prices = new Map((await this.products()).map((p) => [p.id, p]));
    let totalMinor = 0n, unpriced = 0;
    const list = usage.map((u) => {
      const p = prices.get(u.productId);
      const den = p?.price_qty ? toMilli(p.price_qty) : 0n;
      const valueMinor = p?.price_minor != null && den > 0n ? (BigInt(p.price_minor) * toMilli(u.wasted)) / den : null;
      if (valueMinor === null) unpriced++; else totalMinor += valueMinor;
      return { productId: u.productId, name: u.name, unit: u.unit, wasted: u.wasted, valueMinor };
    });
    return { list: list.sort((a, b) => Number((b.valueMinor ?? -1n) - (a.valueMinor ?? -1n)) || a.name.localeCompare(b.name, 'de')), totalMinor, unpriced };
  }
}
