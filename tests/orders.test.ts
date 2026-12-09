import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Orders, OrderError, enrichOrder, isDone, returnDeadline } from '../src/modules/orders/orders';
import { parseEuroInput as eur } from '../src/core/money';
import { evaluateNotices, openNotices } from '../src/core/notices';
import { schemaVersions } from '../src/core/db/migrations';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const orders = new Orders(db, store, ledger);
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('500'), openingDate: '2026-01-01' });
  return { db, store, ledger, orders, giro };
}
const schuhe = { merchant: 'Beispiel Shop', description: 'Laufschuhe', orderNo: 'B-1', orderDate: '2026-11-28', total: eur('89,90') };
const deadlines = (db: Awaited<ReturnType<typeof setup>>['db']) =>
  db.query<{ date: string; basis: string; is_manual_override: number }>("SELECT date, basis, is_manual_override FROM deadline WHERE source_module = 'org.orders' AND deleted_at IS NULL");

describe('Rückgabefrist', () => {
  it('14 Tage ab Erhalt, Erhaltstag zählt nicht', () => {
    const d = returnDeadline({ receivedOn: '2026-12-01', isDistance: true })!;
    expect(d.date).toBe('2026-12-15');
    expect(d.source).toBe('gesetz');
    expect(d.steps.join(' ')).toContain('zählt nicht mit');
  });
  it('längere Händlerfrist gewinnt, kürzere nicht', () => {
    expect(returnDeadline({ receivedOn: '2026-12-01', isDistance: true, merchantDays: 30 })).toMatchObject({ date: '2026-12-31', source: 'haendler', days: 30 });
    expect(returnDeadline({ receivedOn: '2026-12-01', isDistance: true, merchantDays: 7 })).toMatchObject({ date: '2026-12-15', source: 'gesetz' });
  });
  it('Ladenkauf ohne Händlerfrist: keine Frist; mit Händlerfrist schon', () => {
    expect(returnDeadline({ receivedOn: '2026-12-01', isDistance: false })).toBeNull();
    expect(returnDeadline({ receivedOn: '2026-12-01', isDistance: false, merchantDays: 30 })?.date).toBe('2026-12-31');
  });
  it('Wochenende: Hinweis auf § 193 BGB, Datum bleibt das frühere', () => {
    const d = returnDeadline({ receivedOn: '2026-12-05', isDistance: true })!;
    expect(d.date).toBe('2026-12-19'); // Samstag
    expect(d.steps.at(-1)).toContain('§ 193');
    expect(returnDeadline({ receivedOn: 'kaputt', isDistance: true })).toBeNull();
  });
});

describe('Bestellungen', () => {
  it('Schema, Anlegen mit Zahlung, Validierung', async () => {
    const { db, orders, ledger, giro } = await setup();
    expect((await schemaVersions(db))['org.orders']).toBe(1);
    const id = await orders.create(schuhe, giro);
    const o = await orders.get(id, TODAY);
    expect(o.total.minor).toBe(8990n);
    const tx = (await ledger.transactions({})).find((t) => t.id === o.payment_tx_id)!;
    expect(tx.amount.minor).toBe(-8990n);
    expect(o.returnBy).toBeNull();
    await expect(orders.create({ ...schuhe, merchant: ' ' })).rejects.toThrow(OrderError);
    await expect(orders.create({ ...schuhe, total: eur('-1') })).rejects.toThrow(OrderError);
    await expect(orders.create({ ...schuhe, merchantReturnDays: 1.5 })).rejects.toThrow(OrderError);
  });

  it('Lieferung erzeugt Kern-Frist mit Herleitung; Korrektur hat Vorrang und braucht Begründung', async () => {
    const { db, orders } = await setup();
    const id = await orders.create(schuhe);
    await expect(orders.setDelivery(id, 'geliefert')).rejects.toThrow(OrderError);
    await orders.setDelivery(id, 'geliefert', '2026-12-01');
    let [d] = await deadlines(db);
    expect(d!.date).toBe('2026-12-15');
    expect(d!.basis).toContain('01.12.2026');
    expect((await orders.get(id, TODAY)).attention).toBe('rueckgabe-bald');
    await expect(orders.setManualDeadline(id, '2027-03-01', '')).rejects.toThrow(OrderError);
    await orders.setManualDeadline(id, '2027-03-01', 'Aktion 100 Tage');
    [d] = await deadlines(db);
    expect(d).toMatchObject({ date: '2027-03-01', is_manual_override: 1 });
    expect(d!.basis).toContain('Aktion 100 Tage');
    const o = await orders.get(id, TODAY);
    expect(o.computed!.date).toBe('2026-12-15'); // Herleitung bleibt erhalten
    await orders.setManualDeadline(id, null, null);
    expect((await deadlines(db))[0]!.date).toBe('2026-12-15');
    // Rückgabe gestartet -> Frist erledigt
    await orders.startReturn(id, '2026-12-08');
    expect(await deadlines(db)).toHaveLength(0);
    await orders.setReturnStatus(id, 'keine', '2026-12-09');
    expect(await deadlines(db)).toHaveLength(1);
    await orders.delete(id);
    expect(await deadlines(db)).toHaveLength(0);
  });

  it('Retoure: Teilerstattungen, Buchung, offene Summe, erledigt', async () => {
    const { orders, ledger, giro } = await setup();
    const id = await orders.create(schuhe);
    await orders.setDelivery(id, 'geliefert', '2026-12-01');
    await orders.startReturn(id, '2026-12-03');
    await orders.setReturnStatus(id, 'versendet', '2026-12-04', 'RET-77');
    let o = await orders.get(id, TODAY);
    expect(o.return_tracking).toBe('RET-77');
    expect(o.refundOpen.minor).toBe(8990n);
    expect(o.refundDue).toBe('2026-12-17');
    expect((await orders.openRefunds(TODAY)).minor).toBe(8990n);
    await orders.recordRefund(id, eur('40'), '2026-12-08', { accountId: giro });
    o = await orders.get(id, TODAY);
    expect(o.return_status).toBe('versendet');
    expect(o.refundOpen.minor).toBe(4990n);
    expect((await ledger.transactions({})).find((t) => t.id === o.refund_tx_id)!.amount.minor).toBe(4000n);
    expect(isDone(o, TODAY)).toBe(false);
    await orders.recordRefund(id, eur('49,90'), '2026-12-09');
    o = await orders.get(id, TODAY);
    expect(o.return_status).toBe('erstattet');
    expect(o.refundOpen.minor).toBe(0n);
    expect(isDone(o, TODAY)).toBe(true);
    expect(await orders.list(TODAY)).toHaveLength(0);
    expect(await orders.list(TODAY, { includeDone: true })).toHaveLength(1);
    await expect(orders.recordRefund(id, eur('0'), TODAY)).rejects.toThrow(OrderError);
  });

  it('Zuordnung: passende Buchungen für Zahlung und Erstattung', async () => {
    const { orders, ledger, giro } = await setup();
    const id = await orders.create(schuhe);
    const pay = await ledger.addTransaction({ accountId: giro, date: '2026-11-30', amount: eur('-89,90'), counterparty: 'Beispiel Shop', purpose: 'B-1' });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-30', amount: eur('-89,90'), counterparty: 'Anderer', purpose: 'zu spät' });
    expect((await orders.matchCandidates(id, 'zahlung')).map((t) => t.id)).toEqual([pay]);
    await orders.linkPayment(id, pay);
    expect(await orders.matchCandidates(id, 'zahlung')).toHaveLength(0);
    await orders.setDelivery(id, 'geliefert', '2026-12-01');
    await orders.startReturn(id, '2026-12-02');
    const back = await ledger.addTransaction({ accountId: giro, date: '2026-12-10', amount: eur('89,90'), counterparty: 'Beispiel Shop', purpose: 'Erstattung' });
    expect((await orders.matchCandidates(id, 'erstattung')).map((t) => t.id)).toEqual([back]);
  });

  it('Aufmerksamkeit: Lieferung überfällig, Retoure absenden, Erstattung überfällig', () => {
    const base = {
      id: 'x', merchant: 'M', description: 'D', order_no: null, order_date: '2026-11-01', total_minor: 1000, payment_tx_id: null, delivery_status: 'versendet' as const,
      carrier: null, tracking_no: null, expected_on: '2026-12-01', received_on: null, is_distance: 1, merchant_return_days: null, manual_return_deadline: null, manual_note: null,
      return_status: 'keine' as const, return_started_on: null, return_sent_on: null, return_tracking: null, refund_expected_minor: null, refund_received_minor: 0, refund_on: null, refund_tx_id: null, notes: null, version: 1,
    };
    expect(enrichOrder(base, TODAY).attention).toBe('lieferung-ueberfaellig');
    const ret = { ...base, delivery_status: 'geliefert' as const, received_on: '2026-11-20', return_status: 'angemeldet' as const, return_started_on: '2026-11-29', refund_expected_minor: 1000 };
    expect(enrichOrder(ret, TODAY).attention).toBe('retoure-absenden');
    expect(enrichOrder({ ...ret, return_started_on: '2026-11-20' }, TODAY).attention).toBe('erstattung-ueberfaellig');
    expect(enrichOrder({ ...ret, return_status: 'versendet', return_started_on: '2026-12-01' }, TODAY).attention).toBeNull();
  });

  it('Hinweise mit Begründung, ohne Schreibzugriff', async () => {
    const { db, orders } = await setup();
    const a = await orders.create(schuhe);
    await orders.setDelivery(a, 'geliefert', '2026-12-01');
    const b = await orders.create({ ...schuhe, description: 'Jacke', expectedOn: '2026-12-02' });
    void b;
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T12:00:00'));
    const n = await openNotices(db, new Set(registry.enabledIds()));
    const ids = n.map((x) => x.rule_id);
    expect(ids).toContain('orders.rueckgabe-bald');
    expect(ids).toContain('orders.lieferung-ueberfaellig');
    expect(n.find((x) => x.rule_id === 'orders.rueckgabe-bald')!.explanation).toContain('zählt nicht mit');
  });
});
