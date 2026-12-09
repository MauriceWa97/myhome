import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Planning } from '../src/modules/planning/planning';
import { Orders } from '../src/modules/orders/orders';
import { Wishlist, WishError, safeUrl } from '../src/modules/wishlist/wishlist';
import { parseEuroInput as eur } from '../src/core/money';
import { evaluateNotices, openNotices } from '../src/core/notices';
import { schemaVersions } from '../src/core/db/migrations';

const TODAY = '2026-12-09';

async function setup(withOrders = true) {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const planning = new Planning(db, store, ledger);
  const orders = new Orders(db, store, ledger);
  const wl = new Wishlist(db, store, planning, withOrders ? orders : null);
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('500'), openingDate: '2026-01-01' });
  return { db, store, ledger, planning, orders, wl, giro };
}

describe('Wunschliste', () => {
  it('Schema, Anlegen mit erstem Preis, Sortierung nach Priorität, Summen', async () => {
    const { db, wl } = await setup();
    expect((await schemaVersions(db))['org.wishlist']).toBe(1);
    await wl.create({ name: 'Lampe', priority: 'niedrig', targetPrice: eur('40') });
    await wl.create({ name: 'Kaffeemaschine', priority: 'hoch', targetPrice: eur('300'), shop: 'Beispiel Shop' }, { price: eur('349'), date: '2026-12-01' });
    await wl.create({ name: 'Regal', priority: 'mittel' });
    const list = await wl.list(TODAY);
    expect(list.map((w) => w.name)).toEqual(['Kaffeemaschine', 'Regal', 'Lampe']);
    expect(list[0]!.latest!.price.minor).toBe(34900n);
    expect(list[0]!.latest!.origin).toBe('manuell');
    const t = await wl.totals(TODAY);
    expect(t.total.minor).toBe(38900n);
    expect(t.hoch.minor).toBe(34900n);
    expect(t.unpriced).toBe(1);
    await expect(wl.create({ name: ' ' })).rejects.toThrow(WishError);
    await expect(wl.create({ name: 'X', url: 'javascript:alert(1)' })).rejects.toThrow(WishError);
  });

  it('Links nur http(s)', () => {
    expect(safeUrl('beispiel.de/produkt')).toBe('https://beispiel.de/produkt');
    expect(safeUrl('http://beispiel.de')).toBe('http://beispiel.de/');
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('')).toBeNull();
  });

  it('Preisbeobachtung: Verlauf, Tiefstpreis, Zielpreis erreicht, Löschen', async () => {
    const { wl } = await setup();
    const id = await wl.create({ name: 'Kopfhörer', targetPrice: eur('200') }, { price: eur('249'), date: '2026-11-01' });
    await wl.addPrice(id, '2026-11-20', eur('219'), 'Shop A');
    let w = await wl.get(id, TODAY);
    expect(w.atTarget).toBe(false);
    expect(w.change!.minor).toBe(-3000n);
    const low = await wl.addPrice(id, '2026-12-05', eur('199'), 'Shop B');
    w = await wl.get(id, TODAY);
    expect(w.atTarget).toBe(true);
    expect(w.lowest!.price.minor).toBe(19900n);
    expect(w.expected!.minor).toBe(19900n);
    await wl.deletePrice(low);
    expect((await wl.get(id, TODAY)).atTarget).toBe(false);
    await expect(wl.addPrice(id, 'gestern', eur('1'))).rejects.toThrow(WishError);
    await expect(wl.addPrice(id, TODAY, eur('-1'))).rejects.toThrow(WishError);
  });

  it('Sparziel über die Planungs-API; Kauf als Bestellung archiviert das Ziel', async () => {
    const { wl, planning, orders, ledger, giro } = await setup();
    const id = await wl.create({ name: 'Fahrrad', priority: 'hoch', wantedBy: '2027-06-01' }, { price: eur('900'), date: TODAY });
    const goalId = await wl.createGoal(id, { monthly: eur('150') }, TODAY);
    await expect(wl.createGoal(id, {}, TODAY)).rejects.toThrow(WishError);
    const g = (await planning.goals(TODAY)).find((x) => x.id === goalId)!;
    expect(g.target.minor).toBe(90000n);
    expect(g.target_date).toBe('2027-06-01');
    await planning.addGoalEntry(goalId, TODAY, eur('300'));
    expect((await wl.get(id, TODAY)).goal!.saved.minor).toBe(30000n);
    const orderId = await wl.markBought(id, { price: eur('879'), date: TODAY, shop: 'Radladen', asOrder: true, payFromAccountId: giro }, TODAY);
    const w = await wl.get(id, TODAY);
    expect(w.status).toBe('gekauft');
    expect(w.order_id).toBe(orderId);
    const o = await orders.get(orderId!, TODAY);
    expect(o.merchant).toBe('Radladen');
    expect((await ledger.transactions({})).find((t) => t.id === o.payment_tx_id)!.amount.minor).toBe(-87900n);
    expect((await planning.goals(TODAY)).some((x) => x.id === goalId)).toBe(false);
    expect((await planning.goals(TODAY, { includeArchived: true })).find((x) => x.id === goalId)!.saved.minor).toBe(30000n);
    expect(await wl.list(TODAY)).toHaveLength(0);
    await expect(wl.markBought(id, { price: eur('1'), date: TODAY }, TODAY)).rejects.toThrow(WishError);
  });

  it('Ohne Bestellmodul: Kauf nur festhalten; Verwerfen und wieder öffnen', async () => {
    const { wl } = await setup(false);
    const id = await wl.create({ name: 'Mixer' });
    await expect(wl.markBought(id, { price: eur('50'), date: TODAY, asOrder: true }, TODAY)).rejects.toThrow(WishError);
    expect(await wl.markBought(id, { price: eur('50'), date: TODAY }, TODAY)).toBeNull();
    await wl.reopen(id);
    await wl.dismiss(id, 'doch nicht nötig');
    const w = await wl.get(id, TODAY);
    expect(w.status).toBe('verworfen');
    expect(w.closed_note).toBe('doch nicht nötig');
    expect((await wl.list(TODAY, { status: 'verworfen' }))).toHaveLength(1);
  });

  it('Hinweise: Zielpreis erreicht, angespart', async () => {
    const { db, wl, planning } = await setup();
    await wl.create({ name: 'Kopfhörer', targetPrice: eur('200') }, { price: eur('189'), date: '2026-12-08' });
    const b = await wl.create({ name: 'Sofa' }, { price: eur('100'), date: TODAY });
    const gid = await wl.createGoal(b, {}, TODAY);
    await planning.addGoalEntry(gid, TODAY, eur('100'));
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T12:00:00'));
    const n = await openNotices(db, new Set(registry.enabledIds()));
    expect(n.map((x) => x.rule_id)).toEqual(expect.arrayContaining(['wishlist.zielpreis', 'wishlist.angespart']));
    expect(n.find((x) => x.rule_id === 'wishlist.zielpreis')!.explanation).toContain('MyHome ruft keine Shops ab');
  });
});
