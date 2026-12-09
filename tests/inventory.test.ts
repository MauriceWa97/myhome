import { describe, expect, it } from 'vitest';
import { memoryDb, migratedDb, registry } from './helpers';
import { migrate, schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Orders } from '../src/modules/orders/orders';
import { Inventory, InventoryError } from '../src/modules/inventory/inventory';
import { parseEuroInput as eur } from '../src/core/money';

const TODAY = '2026-12-09';

async function setup(withOrders = true) {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  const orders = new Orders(db, store, ledger);
  const inv = new Inventory(db, store, withOrders ? orders : null);
  return { db, store, orders, inv };
}

describe('Kernschema Version 2 (Inventar)', () => {
  it('migriert bestehende Gegenstände ohne Datenverlust, Menge = 1', async () => {
    const db = await memoryDb();
    const sets = registry.migrationSets();
    const v1 = sets.map((s) => (s.module === 'core' ? { ...s, migrations: s.migrations.filter((m) => m.version === 1) } : s));
    await migrate(db, v1);
    expect((await schemaVersions(db)).core).toBe(1);
    const store = new EntityStore(db, 'produktiv');
    const id = await store.create('item', { name: 'Altes Regal', price_minor: 4999, purchase_date: '2025-03-01' });
    await migrate(db, sets);
    expect((await schemaVersions(db)).core).toBe(3);
    const [row] = await db.query<{ name: string; price_minor: number; quantity: number; seller: string | null; notes: string | null }>('SELECT * FROM item WHERE id = ?', [id]);
    expect(row).toMatchObject({ name: 'Altes Regal', price_minor: 4999, quantity: 1, seller: null, notes: null });
  });
});

describe('Wohnungsinventar', () => {
  it('Wohnung, Räume, Gegenstände, Summen je Raum, Menge', async () => {
    const { inv } = await setup();
    expect(await inv.current()).toBeNull();
    const w = await inv.createResidence({ name: 'Testwohnung', moveIn: '2026-10-01' });
    expect((await inv.current())!.id).toBe(w);
    const kueche = await inv.createRoom(w, { name: 'Küche', areaM2: '9.5' });
    const bad = await inv.createRoom(w, { name: 'Bad' });
    await expect(inv.createRoom(w, { name: 'Flur', areaM2: 'groß' })).rejects.toThrow(InventoryError);
    await inv.createItem({ name: 'Waschmaschine', roomId: bad, price: eur('499,00'), manufacturer: 'Beispiel', serialNo: 'SN-123' });
    await inv.createItem({ name: 'Stuhl', roomId: kueche, price: eur('35'), quantity: 4 });
    await inv.createItem({ name: 'Bild' });
    const rooms = await inv.rooms();
    expect(rooms.map((r) => [r.name, r.items])).toEqual([['Bad', 1], ['Küche', 1]]);
    expect(rooms[1]!.area_m2).toBe('9,5');
    const s = await inv.summary();
    expect(s.count).toBe(6);
    expect(s.total.minor).toBe(49900n + 14000n);
    expect(s.unpriced).toBe(1);
    expect(s.byRoom.find((b) => b.roomId === kueche)!.total.minor).toBe(14000n);
    expect((await inv.items({ roomId: 'ohne' })).map((i) => i.name)).toEqual(['Bild']);
    expect((await inv.items({ text: 'sn-1' })).map((i) => i.name)).toEqual(['Waschmaschine']);
    await expect(inv.createItem({ name: 'X', quantity: 0 })).rejects.toThrow(InventoryError);
    await expect(inv.createItem({ name: ' ' })).rejects.toThrow(InventoryError);
  });

  it('Umziehen, verkaufen, wiederherstellen; Raum löschen behält Gegenstände', async () => {
    const { inv } = await setup();
    const w = await inv.createResidence({ name: 'Testwohnung' });
    const a = await inv.createRoom(w, { name: 'Wohnzimmer' });
    const b = await inv.createRoom(w, { name: 'Schlafzimmer' });
    const sofa = await inv.createItem({ name: 'Sofa', roomId: a, price: eur('800') });
    await inv.moveItem(sofa, b);
    expect((await inv.item(sofa)).room_name).toBe('Schlafzimmer');
    await inv.dispose(sofa, 'verkauft', '2026-12-01', 'Kleinanzeige');
    expect((await inv.items()).length).toBe(0);
    const gone = await inv.items({ status: 'weg' });
    expect(gone[0]).toMatchObject({ status: 'verkauft', disposed_on: '2026-12-01', disposal_note: 'Kleinanzeige' });
    expect((await inv.summary()).total.minor).toBe(0n);
    // Bearbeiten ändert den Verbleib nicht
    await inv.updateItem(sofa, { name: 'Sofa grau', roomId: b, price: eur('800') });
    expect((await inv.item(sofa)).status).toBe('verkauft');
    await inv.restore(sofa);
    expect((await inv.item(sofa)).status).toBe('aktiv');
    await inv.deleteRoom(b);
    const it = await inv.item(sofa);
    expect(it.room_id).toBeNull();
    expect((await inv.rooms()).map((r) => r.name)).toEqual(['Wohnzimmer']);
  });

  it('zweite Wohnung als aktuelle; Räume je Wohnung', async () => {
    const { inv } = await setup();
    const alt = await inv.createResidence({ name: 'Alt' });
    await inv.createRoom(alt, { name: 'Keller' });
    const neu = await inv.createResidence({ name: 'Neu', current: true });
    expect((await inv.current())!.id).toBe(neu);
    expect(await inv.rooms()).toEqual([]);
    expect((await inv.rooms(alt)).length).toBe(1);
  });

  it('Übernahme aus Bestellung: Daten, Verknüpfung, Beleg ohne Kopie', async () => {
    const { inv, orders, store, db } = await setup();
    const oid = await orders.create({ merchant: 'Beispiel Elektro', description: 'Waschmaschine WM 1', orderNo: 'B-42', orderDate: '2026-11-20', total: eur('549,00'), isDistance: true });
    await store.link('ord_order', oid, 'document', 'doc-test-1', 'rechnung');
    await expect(inv.fromOrder(oid, {}, TODAY)).rejects.toThrow('geliefert');
    await orders.setDelivery(oid, 'geliefert', '2026-11-24');
    const w = await inv.createResidence({ name: 'Testwohnung' });
    const bad = await inv.createRoom(w, { name: 'Bad' });
    const id = await inv.fromOrder(oid, { roomId: bad, category: 'Haushaltsgerät' }, TODAY);
    const it = await inv.item(id);
    expect(it).toMatchObject({ name: 'Waschmaschine WM 1', purchase_date: '2026-11-20', received_on: '2026-11-24', seller: 'Beispiel Elektro', room_name: 'Bad', notes: 'Bestellnummer B-42' });
    expect(it.price!.minor).toBe(54900n);
    expect(await inv.orderOf(id)).toBe(oid);
    expect(await inv.itemsOfOrder(oid)).toEqual([id]);
    const docLinks = await db.query<{ to_id: string; relation: string }>("SELECT to_id, relation FROM link WHERE from_type = 'item' AND from_id = ? AND to_type = 'document'", [id]);
    expect(docLinks).toEqual([{ to_id: 'doc-test-1', relation: 'beleg' }]);
    const { inv: noOrders } = await setup(false);
    await expect(noOrders.fromOrder(oid, {}, TODAY)).rejects.toThrow('ausgeschaltet');
  });
});
