import type { SqlDatabase, SqlValue } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';
import type { Orders } from '../orders/orders';

/**
 * Wohnungsinventar (Modul 11). Arbeitet auf den Kern-Entitäten `residence`, `room` und `item`;
 * Übernahme aus Bestellungen nur über die Bestell-API, Belege per Kern-`link` (keine Kopie).
 */

export class InventoryError extends Error {}

export type ItemStatus = 'aktiv' | 'verkauft' | 'entsorgt' | 'geplant';
export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = { aktiv: 'vorhanden', verkauft: 'verkauft', entsorgt: 'entsorgt', geplant: 'geplant' };
export const ITEM_CATEGORIES = ['Möbel', 'Küchengerät', 'Haushaltsgerät', 'Elektronik', 'Werkzeug', 'Sport & Freizeit', 'Kleidung & Schmuck', 'Deko', 'Sonstiges'];

export interface Residence { id: string; name: string; address: string | null; move_in: string | null; move_out: string | null; is_current: number; version: number }
export interface Room { id: string; residence_id: string; name: string; area_m2: string | null; floor: string | null; version: number; items: number }
export interface ItemRow {
  id: string; name: string; category: string | null; room_id: string | null; manufacturer: string | null; model: string | null; serial_no: string | null;
  purchase_date: string | null; price_minor: number | null; status: ItemStatus; seller: string | null; quantity: number; received_on: string | null;
  disposed_on: string | null; disposal_note: string | null; notes: string | null; version: number; created_at: string;
}
export interface Item extends ItemRow { price: Money | null; total: Money | null; room_name: string | null; residence_id: string | null }
export interface ItemInput {
  name: string; category?: string | null; roomId?: string | null; manufacturer?: string | null; model?: string | null; serialNo?: string | null;
  purchaseDate?: string | null; receivedOn?: string | null; price?: Money | null; seller?: string | null; quantity?: number; notes?: string | null; status?: 'aktiv' | 'geplant';
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;

export class Inventory {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
    private readonly orders: Orders | null,
    /** Andere Module (z. B. Garantie) reagieren auf Änderungen eines Gegenstands, ohne dass das Inventar ihre Tabellen kennt. */
    private readonly onItemChanged: ((itemId: string) => Promise<void>) | null = null,
  ) {}
  private async changed(id: string) { if (this.onItemChanged) await this.onItemChanged(id); }

  // ---------- Wohnungen und Räume ----------
  async residences(): Promise<Residence[]> {
    return this.db.query<Residence>('SELECT * FROM residence WHERE deleted_at IS NULL ORDER BY is_current DESC, move_in DESC, name');
  }
  async current(): Promise<Residence | null> {
    return (await this.residences()).find((r) => r.is_current) ?? null;
  }
  async createResidence(i: { name: string; address?: string | null; moveIn?: string | null; current?: boolean }): Promise<string> {
    if (!clean(i.name)) throw new InventoryError('Name der Wohnung fehlt');
    if (i.moveIn && !DATE.test(i.moveIn)) throw new InventoryError('Datum ungültig');
    const first = (await this.residences()).length === 0;
    const id = await this.store.create('residence', { name: clean(i.name), address: clean(i.address), move_in: i.moveIn || null, is_current: 0 });
    if (i.current || first) await this.setCurrent(id);
    return id;
  }
  async updateResidence(id: string, i: { name: string; address?: string | null; moveIn?: string | null; moveOut?: string | null }, version?: number) {
    if (!clean(i.name)) throw new InventoryError('Name der Wohnung fehlt');
    for (const d of [i.moveIn, i.moveOut]) if (d && !DATE.test(d)) throw new InventoryError('Datum ungültig');
    await this.store.update('residence', id, { name: clean(i.name), address: clean(i.address), move_in: i.moveIn || null, move_out: i.moveOut || null }, version);
  }
  async setCurrent(id: string) {
    for (const r of await this.residences()) {
      const want = r.id === id ? 1 : 0;
      if (r.is_current !== want) await this.store.update('residence', r.id, { is_current: want });
    }
  }

  async rooms(residenceId?: string): Promise<Room[]> {
    const res = residenceId ?? (await this.current())?.id;
    if (!res) return [];
    return this.db.query<Room>(`SELECT r.*, (SELECT COUNT(*) FROM item i WHERE i.room_id = r.id AND i.deleted_at IS NULL AND i.status IN ('aktiv', 'geplant')) AS items
      FROM room r WHERE r.residence_id = ? AND r.deleted_at IS NULL ORDER BY r.name`, [res]);
  }
  async createRoom(residenceId: string, i: { name: string; areaM2?: string | null; floor?: string | null }): Promise<string> {
    if (!clean(i.name)) throw new InventoryError('Name des Raums fehlt');
    if (i.areaM2 && !/^\d{1,4}([.,]\d{1,2})?$/.test(i.areaM2.trim())) throw new InventoryError('Fläche bitte als Zahl, z. B. 18,5');
    if (!(await this.residences()).some((r) => r.id === residenceId)) throw new InventoryError('Wohnung nicht gefunden');
    return this.store.create('room', { residence_id: residenceId, name: clean(i.name), area_m2: i.areaM2 ? i.areaM2.trim().replace('.', ',') : null, floor: clean(i.floor) });
  }
  async updateRoom(id: string, i: { name: string; areaM2?: string | null; floor?: string | null }, version?: number) {
    if (!clean(i.name)) throw new InventoryError('Name des Raums fehlt');
    if (i.areaM2 && !/^\d{1,4}([.,]\d{1,2})?$/.test(i.areaM2.trim())) throw new InventoryError('Fläche bitte als Zahl, z. B. 18,5');
    await this.store.update('room', id, { name: clean(i.name), area_m2: i.areaM2 ? i.areaM2.trim().replace('.', ',') : null, floor: clean(i.floor) }, version);
  }
  /** Raum löschen; Gegenstände bleiben erhalten und verlieren nur den Standort. */
  async deleteRoom(id: string) {
    for (const it of await this.db.query<{ id: string }>('SELECT id FROM item WHERE room_id = ? AND deleted_at IS NULL', [id])) await this.store.update('item', it.id, { room_id: null });
    await this.store.softDelete('room', id);
  }

  // ---------- Gegenstände ----------
  private check(i: ItemInput) {
    if (!clean(i.name)) throw new InventoryError('Bezeichnung fehlt');
    for (const d of [i.purchaseDate, i.receivedOn]) if (d && !DATE.test(d)) throw new InventoryError('Datum ungültig');
    if (i.price && i.price.minor < 0n) throw new InventoryError('Preis darf nicht negativ sein');
    if (i.quantity !== undefined && (!Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 9999)) throw new InventoryError('Menge 1 bis 9999');
  }
  private cols(i: ItemInput): Record<string, SqlValue> {
    return {
      name: clean(i.name), category: clean(i.category), room_id: i.roomId || null, manufacturer: clean(i.manufacturer), model: clean(i.model), serial_no: clean(i.serialNo),
      purchase_date: i.purchaseDate || null, received_on: i.receivedOn || null, price_minor: i.price ? toDb(i.price) : null, seller: clean(i.seller),
      quantity: i.quantity ?? 1, notes: clean(i.notes), status: i.status ?? 'aktiv',
    };
  }
  async createItem(i: ItemInput): Promise<string> {
    this.check(i);
    if (i.roomId) await this.requireRoom(i.roomId);
    return this.store.create('item', this.cols(i));
  }
  async updateItem(id: string, i: ItemInput, version?: number) {
    this.check(i);
    if (i.roomId) await this.requireRoom(i.roomId);
    const cur = await this.row(id);
    const cols = this.cols(i);
    if (cur.status === 'verkauft' || cur.status === 'entsorgt') cols.status = cur.status;
    await this.store.update('item', id, cols, version);
    await this.changed(id);
  }
  async deleteItem(id: string) {
    await this.store.softDelete('item', id);
    await this.changed(id);
  }
  private async requireRoom(id: string) {
    const [r] = await this.db.query<{ id: string }>('SELECT id FROM room WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new InventoryError('Raum nicht gefunden');
  }
  private async row(id: string): Promise<ItemRow> {
    const [r] = await this.db.query<ItemRow>('SELECT * FROM item WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new InventoryError('Gegenstand nicht gefunden');
    return r;
  }

  async items(opts: { roomId?: string | 'ohne'; status?: 'vorhanden' | 'weg' | 'alle'; text?: string; category?: string } = {}): Promise<Item[]> {
    const where = ['i.deleted_at IS NULL'];
    const params: SqlValue[] = [];
    const st = opts.status ?? 'vorhanden';
    if (st === 'vorhanden') where.push("i.status IN ('aktiv', 'geplant')");
    if (st === 'weg') where.push("i.status IN ('verkauft', 'entsorgt')");
    if (opts.roomId === 'ohne') where.push('i.room_id IS NULL');
    else if (opts.roomId) { where.push('i.room_id = ?'); params.push(opts.roomId); }
    if (opts.category) { where.push('i.category = ?'); params.push(opts.category); }
    if (opts.text?.trim()) {
      where.push("(lower(i.name) LIKE ? OR lower(coalesce(i.manufacturer,'')) LIKE ? OR lower(coalesce(i.model,'')) LIKE ? OR lower(coalesce(i.serial_no,'')) LIKE ?)");
      const t = `%${opts.text.trim().toLowerCase()}%`;
      params.push(t, t, t, t);
    }
    const rows = await this.db.query<ItemRow & { room_name: string | null; residence_id: string | null }>(
      `SELECT i.*, r.name AS room_name, r.residence_id FROM item i LEFT JOIN room r ON r.id = i.room_id AND r.deleted_at IS NULL WHERE ${where.join(' AND ')} ORDER BY r.name IS NULL, r.name, i.name`, params);
    return rows.map((r) => {
      const price = r.price_minor === null ? null : money(r.price_minor);
      return { ...r, price, total: price ? money(price.minor * BigInt(r.quantity)) : null };
    });
  }
  async item(id: string): Promise<Item> {
    const it = (await this.items({ status: 'alle' })).find((x) => x.id === id);
    if (!it) throw new InventoryError('Gegenstand nicht gefunden');
    return it;
  }

  async moveItem(id: string, roomId: string | null) {
    if (roomId) await this.requireRoom(roomId);
    await this.store.update('item', id, { room_id: roomId });
  }

  /** Verkauft oder entsorgt (bleibt als Historie erhalten). */
  async dispose(id: string, status: 'verkauft' | 'entsorgt', date: string, note?: string | null) {
    if (!DATE.test(date)) throw new InventoryError('Datum ungültig');
    await this.row(id);
    await this.store.update('item', id, { status, disposed_on: date, disposal_note: clean(note) });
    await this.changed(id);
  }
  async restore(id: string) {
    await this.store.update('item', id, { status: 'aktiv', disposed_on: null, disposal_note: null });
    await this.changed(id);
  }

  /** Summe der Kaufpreise vorhandener Gegenstände (ohne Wertverlust), gesamt und je Raum. */
  async summary(): Promise<{ count: number; total: Money; unpriced: number; byRoom: { roomId: string | null; name: string; total: Money; count: number }[] }> {
    const list = await this.items();
    const by = new Map<string, { roomId: string | null; name: string; total: bigint; count: number }>();
    let total = 0n, unpriced = 0;
    for (const it of list) {
      const key = it.room_id ?? '';
      const g = by.get(key) ?? { roomId: it.room_id, name: it.room_name ?? 'Ohne Raum', total: 0n, count: 0 };
      g.count += it.quantity;
      if (it.total) { g.total += it.total.minor; total += it.total.minor; } else unpriced++;
      by.set(key, g);
    }
    return { count: list.reduce((s, i) => s + i.quantity, 0), total: money(total), unpriced, byRoom: [...by.values()].map((g) => ({ ...g, total: money(g.total) })) };
  }

  /** Bestellung, aus der ein Gegenstand stammt (Link `ord_order → item`). */
  async orderOf(itemId: string): Promise<string | null> {
    const [l] = await this.db.query<{ from_id: string }>("SELECT from_id FROM link WHERE from_type = 'ord_order' AND to_type = 'item' AND to_id = ? AND relation = 'inventar'", [itemId]);
    return l?.from_id ?? null;
  }
  async itemsOfOrder(orderId: string): Promise<string[]> {
    const ids = (await this.db.query<{ to_id: string }>("SELECT to_id FROM link WHERE from_type = 'ord_order' AND from_id = ? AND to_type = 'item' AND relation = 'inventar'", [orderId])).map((r) => r.to_id);
    if (!ids.length) return [];
    return (await this.db.query<{ id: string }>(`SELECT id FROM item WHERE deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`, ids)).map((r) => r.id);
  }

  /**
   * „Ins Inventar übernehmen“: Gegenstand mit Kaufdatum, Preis, Händler und Übergabedatum aus der Bestellung;
   * die Belege der Bestellung werden zusätzlich mit dem Gegenstand verknüpft (dasselbe Dokument, keine Kopie).
   */
  async fromOrder(orderId: string, extra: { name?: string; roomId?: string | null; category?: string | null; manufacturer?: string | null; model?: string | null; serialNo?: string | null } = {}, today = '0000-01-01'): Promise<string> {
    if (!this.orders) throw new InventoryError('Modul „Bestellungen“ ist ausgeschaltet');
    const o = await this.orders.get(orderId, today);
    if (o.delivery_status !== 'geliefert') throw new InventoryError('Erst übernehmen, wenn die Ware geliefert ist');
    const id = await this.createItem({
      name: extra.name?.trim() || o.description, category: extra.category, roomId: extra.roomId, manufacturer: extra.manufacturer, model: extra.model, serialNo: extra.serialNo,
      purchaseDate: o.order_date, receivedOn: o.received_on, price: o.total, seller: o.merchant, notes: o.order_no ? `Bestellnummer ${o.order_no}` : null,
    });
    await this.store.link('ord_order', orderId, 'item', id, 'inventar');
    const docs = await this.db.query<{ to_id: string; relation: string }>("SELECT to_id, relation FROM link WHERE from_type = 'ord_order' AND from_id = ? AND to_type = 'document'", [orderId]);
    for (const d of docs) await this.store.link('item', id, 'document', d.to_id, 'beleg');
    return id;
  }
}
