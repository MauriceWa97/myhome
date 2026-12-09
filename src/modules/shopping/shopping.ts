import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, type Money } from '../../core/money';
import { addQty, parseQty, toMilli } from '../../core/quantity';
import type { Ledger } from '../finance/ledger';
import type { Pantry } from '../pantry/pantry';

/**
 * Einkaufsliste (Modul 17). Einträge frei oder mit Bezug auf ein Vorräte-Produkt. Vorschläge aus Mindestbeständen
 * (Vorräte-API). Abschluss: abgehakte Produkte in die Vorräte, Preise übernehmen, Gesamtbetrag als Ausgabe ins Haushaltsbuch.
 */

export class ShoppingError extends Error {}
export type Source = 'manuell' | 'mindestbestand' | 'rezept';

export interface List { id: string; name: string; shop: string | null; status: 'offen' | 'erledigt'; done_on: string | null; total_minor: number | null; tx_id: string | null; notes: string | null; version: number; open: number; checked: number }
export interface Item {
  id: string; list_id: string; product_id: string | null; name: string; quantity: string | null; unit: string | null; category: string | null; checked: number;
  price_minor: number | null; source: Source; note: string | null; sort: number; version: number; price: Money | null;
}
export interface ItemInput { name: string; productId?: string | null; quantity?: string | null; unit?: string | null; category?: string | null; note?: string | null; source?: Source }

const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Kategorien in Laufreihenfolge eines typischen Supermarkts. */
export const AISLE_ORDER = ['Obst & Gemüse', 'Brot & Backwaren', 'Milchprodukte', 'Fleisch & Fisch', 'Tiefkühl', 'Konserven', 'Trockenwaren', 'Gewürze & Öle', 'Süßes & Snacks', 'Getränke', 'Drogerie', 'Reinigungsmittel', 'Waschmittel', 'Sonstiges'];

export class Shopping {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore, private readonly pantry: Pantry | null, private readonly ledger: Ledger | null) {}

  // ---------- Listen ----------
  async lists(status: 'offen' | 'erledigt' = 'offen'): Promise<List[]> {
    return this.db.query<List>(`SELECT l.*, (SELECT COUNT(*) FROM shop_item i WHERE i.list_id = l.id AND i.deleted_at IS NULL AND i.checked = 0) AS open,
      (SELECT COUNT(*) FROM shop_item i WHERE i.list_id = l.id AND i.deleted_at IS NULL AND i.checked = 1) AS checked
      FROM shop_list l WHERE l.deleted_at IS NULL AND l.status = ? ORDER BY ${status === 'offen' ? 'l.created_at' : 'l.done_on DESC, l.updated_at DESC'}`, [status]);
  }
  async list(id: string): Promise<List> {
    const [l] = await this.db.query<List>(`SELECT l.*, 0 AS open, 0 AS checked FROM shop_list l WHERE l.id = ? AND l.deleted_at IS NULL`, [id]);
    if (!l) throw new ShoppingError('Liste nicht gefunden');
    return l;
  }
  /** Die erste offene Liste; legt „Einkaufsliste“ an, wenn keine existiert. */
  async defaultList(): Promise<string> {
    const [l] = await this.lists('offen');
    return l ? l.id : this.createList({ name: 'Einkaufsliste' });
  }
  async createList(i: { name: string; shop?: string | null; notes?: string | null }): Promise<string> {
    if (!clean(i.name)) throw new ShoppingError('Name der Liste fehlt');
    return this.store.create('shop_list', { name: clean(i.name), shop: clean(i.shop), notes: clean(i.notes) });
  }
  async updateList(id: string, i: { name: string; shop?: string | null; notes?: string | null }, version?: number) {
    if (!clean(i.name)) throw new ShoppingError('Name der Liste fehlt');
    await this.store.update('shop_list', id, { name: clean(i.name), shop: clean(i.shop), notes: clean(i.notes) }, version);
  }
  async deleteList(id: string) {
    for (const it of await this.items(id)) await this.store.softDelete('shop_item', it.id);
    await this.store.softDelete('shop_list', id);
  }

  // ---------- Einträge ----------
  async items(listId: string): Promise<Item[]> {
    const rows = await this.db.query<Omit<Item, 'price'>>('SELECT * FROM shop_item WHERE list_id = ? AND deleted_at IS NULL', [listId]);
    const aisle = (c: string | null) => { const i = AISLE_ORDER.indexOf(c ?? 'Sonstiges'); return i < 0 ? AISLE_ORDER.length : i; };
    return rows.map((r) => ({ ...r, price: r.price_minor != null ? money(BigInt(r.price_minor)) : null }))
      .sort((a, b) => a.checked - b.checked || aisle(a.category) - aisle(b.category) || a.sort - b.sort || a.name.localeCompare(b.name, 'de'));
  }
  private async item(id: string): Promise<Omit<Item, 'price'>> {
    const [r] = await this.db.query<Omit<Item, 'price'>>('SELECT * FROM shop_item WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new ShoppingError('Eintrag nicht gefunden');
    return r;
  }
  /**
   * Fügt einen Eintrag hinzu. Steht dasselbe Produkt (oder derselbe Name) schon offen auf der Liste, wird die Menge erhöht
   * statt einer Dublette. Unbekannte Namen werden mit einem Vorräte-Produkt gleichen Namens verknüpft.
   */
  async addItem(listId: string, i: ItemInput): Promise<string> {
    const l = await this.list(listId);
    if (l.status !== 'offen') throw new ShoppingError('Liste ist schon abgeschlossen');
    const name = clean(i.name);
    if (!name) throw new ShoppingError('Was soll auf die Liste?');
    const quantity = parseQty(i.quantity);
    let productId = i.productId ?? null, unit = clean(i.unit), category = clean(i.category);
    if (this.pantry) {
      const p = productId ? await this.pantry.product(productId) : (await this.pantry.products({ text: name })).find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? null;
      if (p) { productId = p.id; unit = unit ?? p.unit; category = category ?? p.category; }
    }
    const open = (await this.items(listId)).find((x) => !x.checked && (productId ? x.product_id === productId : x.name.toLowerCase() === name.toLowerCase()));
    if (open) {
      if (quantity && (open.unit ?? '') === (unit ?? '')) {
        await this.store.update('shop_item', open.id, { quantity: open.quantity ? addQty(open.quantity, quantity) : quantity });
      }
      return open.id;
    }
    const [m] = await this.db.query<{ s: number | null }>('SELECT MAX(sort) AS s FROM shop_item WHERE list_id = ?', [listId]);
    return this.store.create('shop_item', { list_id: listId, product_id: productId, name, quantity, unit, category, source: i.source ?? 'manuell', note: clean(i.note), sort: (m?.s ?? 0) + 10 });
  }
  async updateItem(id: string, i: ItemInput & { price?: Money | null }, version?: number) {
    const name = clean(i.name);
    if (!name) throw new ShoppingError('Bezeichnung fehlt');
    if (i.price && i.price.minor < 0n) throw new ShoppingError('Preis darf nicht negativ sein');
    await this.store.update('shop_item', id, { name, quantity: parseQty(i.quantity), unit: clean(i.unit), category: clean(i.category), note: clean(i.note), price_minor: i.price ? Number(i.price.minor) : null }, version);
  }
  async check(id: string, checked: boolean, price?: Money | null) {
    await this.item(id);
    if (price && price.minor < 0n) throw new ShoppingError('Preis darf nicht negativ sein');
    await this.store.update('shop_item', id, { checked: checked ? 1 : 0, ...(price !== undefined ? { price_minor: price ? Number(price.minor) : null } : {}) });
  }
  async deleteItem(id: string) { await this.store.softDelete('shop_item', id); }
  async clearChecked(listId: string) { for (const it of await this.items(listId)) if (it.checked) await this.store.softDelete('shop_item', it.id); }

  // ---------- Vorschläge ----------
  /** Produkte unter Mindestbestand, die noch nicht offen auf der Liste stehen. */
  async suggestions(listId: string): Promise<{ productId: string; name: string; quantity: string; unit: string; category: string | null }[]> {
    if (!this.pantry) return [];
    const onList = new Set((await this.items(listId)).filter((x) => !x.checked && x.product_id).map((x) => x.product_id));
    return (await this.pantry.belowMinimum()).filter((p) => !onList.has(p.id)).map((p) => ({ productId: p.id, name: p.name, quantity: p.missing!, unit: p.unit, category: p.category }));
  }
  async addSuggestions(listId: string, productIds?: string[]): Promise<number> {
    let n = 0;
    for (const s of await this.suggestions(listId)) {
      if (productIds && !productIds.includes(s.productId)) continue;
      await this.addItem(listId, { name: s.name, productId: s.productId, quantity: s.quantity, unit: s.unit, category: s.category, source: 'mindestbestand' });
      n++;
    }
    return n;
  }

  // ---------- Abschluss ----------
  /** Summe der eingetragenen Einzelpreise abgehakter Einträge. */
  async checkedTotal(listId: string): Promise<Money> {
    return money((await this.items(listId)).filter((x) => x.checked && x.price).reduce((s, x) => s + x.price!.minor, 0n));
  }
  /**
   * Schließt den Einkauf ab: abgehakte Produkte mit Menge → Vorräte (und Preis je Menge), Gesamtbetrag optional als Ausgabe.
   * Nicht abgehakte Einträge wandern auf die nächste offene Liste.
   */
  async finish(listId: string, o: { date: string; total?: Money | null; accountId?: string | null; intoPantry?: boolean; shop?: string | null }): Promise<{ stocked: number; carried: number; txId: string | null }> {
    const l = await this.list(listId);
    if (l.status !== 'offen') throw new ShoppingError('Liste ist schon abgeschlossen');
    if (!DATE.test(o.date)) throw new ShoppingError('Datum ungültig');
    const items = await this.items(listId);
    const done = items.filter((x) => x.checked);
    if (done.length === 0) throw new ShoppingError('Noch nichts abgehakt');
    const total = o.total ?? (await this.checkedTotal(listId));
    if (total.minor < 0n) throw new ShoppingError('Betrag darf nicht negativ sein');
    let txId: string | null = null;
    if (o.accountId) {
      if (!this.ledger) throw new ShoppingError('Modul „Haushaltsbuch“ ist ausgeschaltet');
      if (total.minor === 0n) throw new ShoppingError('Für die Buchung fehlt der Betrag');
      const cat = (await this.ledger.categories('ausgabe')).find((c) => c.name === 'Lebensmittel');
      const shop = clean(o.shop) ?? l.shop;
      txId = await this.ledger.addTransaction({ accountId: o.accountId, date: o.date, amount: money(-total.minor), counterparty: shop ?? 'Einkauf', purpose: `Einkauf: ${done.map((x) => x.name).slice(0, 8).join(', ')}${done.length > 8 ? ' …' : ''}`, categoryId: cat?.id ?? null });
    }
    let stocked = 0;
    if (this.pantry && o.intoPantry !== false) {
      for (const it of done) {
        if (!it.product_id || !it.quantity || toMilli(it.quantity) === 0n) continue;
        await this.pantry.addStock({ productId: it.product_id, quantity: it.quantity, addedOn: o.date });
        if (it.price) await this.pantry.setPrice(it.product_id, it.price, it.quantity, o.date);
        stocked++;
      }
    }
    const rest = items.filter((x) => !x.checked);
    if (rest.length) {
      const others = (await this.lists('offen')).filter((x) => x.id !== listId);
      const target = others[0]?.id ?? (await this.createList({ name: l.name, shop: l.shop }));
      for (const it of rest) await this.store.update('shop_item', it.id, { list_id: target });
    }
    await this.store.update('shop_list', listId, { status: 'erledigt', done_on: o.date, total_minor: total.minor ? Number(total.minor) : null, tx_id: txId, shop: clean(o.shop) ?? l.shop });
    return { stocked, carried: rest.length, txId };
  }
  /** Ausgaben für Einkäufe im Zeitraum (abgeschlossene Listen). */
  async spent(from: string, to: string): Promise<Money> {
    const [r] = await this.db.query<{ s: number | null }>(`SELECT SUM(total_minor) AS s FROM shop_list WHERE deleted_at IS NULL AND status = 'erledigt' AND done_on BETWEEN ? AND ?`, [from, to]);
    return money(BigInt(r?.s ?? 0));
  }
}
