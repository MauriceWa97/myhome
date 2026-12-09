import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Orders } from '../src/modules/orders/orders';
import { Inventory } from '../src/modules/inventory/inventory';
import { Warranty, WarrantyError, addMonthsBgb, enrichStatutory } from '../src/modules/warranty/warranty';
import { Manuals, ManualError, safeLink } from '../src/modules/manuals/manuals';
import { upcomingDeadlines } from '../src/core/deadlines';
import { evaluateNotices, openNotices } from '../src/core/notices';
import { parseEuroInput as eur } from '../src/core/money';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  const orders = new Orders(db, store, ledger);
  const war = new Warranty(db, store);
  const inv = new Inventory(db, store, orders, (id) => war.itemChanged(id));
  const man = new Manuals(db, store);
  const w = await inv.createResidence({ name: 'Testwohnung' });
  const bad = await inv.createRoom(w, { name: 'Bad' });
  return { db, store, orders, war, inv, man, bad };
}
const ACTIVE = new Set(['home.inventory', 'home.warranty']);

describe('Fristberechnung nach Monaten', () => {
  it('gleicher Kalendertag, Monatsletzter bei kürzerem Monat, Jahreswechsel', () => {
    expect(addMonthsBgb('2026-11-24', 24)).toBe('2028-11-24');
    expect(addMonthsBgb('2024-02-29', 24)).toBe('2026-02-28');
    expect(addMonthsBgb('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsBgb('2027-08-31', 6)).toBe('2028-02-29');
    expect(addMonthsBgb('2026-12-15', 12)).toBe('2027-12-15');
  });
  it('Gewährleistung: 2 Jahre, Beweislastumkehr 1 Jahr, Zustände', () => {
    const base = { id: 'x', item_id: 'i', label: 'L', seller: 'Händler', months: 24, is_used: 0, manual_end: null, manual_note: null, notes: null, version: 1 };
    const s = enrichStatutory({ ...base, handover_date: '2026-11-24' }, TODAY);
    expect(s.end).toBe('2028-11-24');
    expect(s.reversalEnd).toBe('2027-11-24');
    expect(s.reversalActive).toBe(true);
    expect(s.state).toBe('laeuft');
    expect(s.steps.join(' ')).toContain('§ 438');
    expect(enrichStatutory({ ...base, handover_date: '2025-01-01' }, TODAY).state).toBe('endet-bald');
    expect(enrichStatutory({ ...base, handover_date: '2024-12-01' }, TODAY).state).toBe('abgelaufen');
    const m = enrichStatutory({ ...base, handover_date: '2026-11-24', manual_end: '2029-01-31', manual_note: 'Kulanz laut Händler' }, TODAY);
    expect(m.end).toBe('2029-01-31');
    expect(m.computedEnd).toBe('2028-11-24');
    expect(m.steps.at(-1)).toContain('Kulanz laut Händler');
  });
});

describe('Garantie & Gewährleistung', () => {
  it('Schema, getrennte Einträge, Kern-Fristen mit Herleitung und Korrektur', async () => {
    const { db, war, inv, bad } = await setup();
    expect((await schemaVersions(db))['home.warranty']).toBe(1);
    expect((await schemaVersions(db))['home.manuals']).toBe(1);
    const wm = await inv.createItem({ name: 'Waschmaschine', roomId: bad, manufacturer: 'Beispiel', purchaseDate: '2026-11-20', receivedOn: '2026-11-24', seller: 'Beispiel Elektro', price: eur('549') });
    const sid = await war.statutoryFromItem(wm);
    expect(sid).not.toBeNull();
    expect(await war.statutoryFromItem(wm)).toBeNull(); // nicht doppelt
    const gid = await war.createGuarantee(wm, { provider: 'Beispiel', startDate: '2026-11-20', months: 60, registrationRequired: true });
    const { guarantees, statutory } = await war.forItem(wm, TODAY);
    expect(statutory[0]).toMatchObject({ seller: 'Beispiel Elektro', handover_date: '2026-11-24', end: '2028-11-24' });
    expect(guarantees[0]!.end).toBe('2031-11-20');
    let dl = await upcomingDeadlines(db, ACTIVE, TODAY);
    expect(dl.map((d) => [d.kind, d.date, d.title])).toEqual([['gewaehrleistung', '2028-11-24', 'Waschmaschine'], ['garantie', '2031-11-20', 'Waschmaschine']]);
    expect(dl[0]!.basis).toContain('Übergabe der Ware am 24.11.2026');
    // Korrektur braucht eine Quelle und bleibt gekennzeichnet
    await expect(war.updateGuarantee(gid, { startDate: '2026-11-20', months: 60, manualEnd: '2032-01-31' })).rejects.toThrow(WarrantyError);
    await war.updateGuarantee(gid, { startDate: '2026-11-20', months: 60, manualEnd: '2032-01-31', manualNote: 'Zertifikat' });
    dl = await upcomingDeadlines(db, ACTIVE, TODAY);
    expect(dl[1]).toMatchObject({ date: '2032-01-31', is_manual_override: 1 });
    expect(dl[1]!.basis).toContain('Manuell korrigiert auf 31.01.2032 – Zertifikat');
    // Verkürzung nur bei gebrauchter Ware
    await expect(war.updateStatutory(sid!, { handoverDate: '2026-11-24', months: 12 })).rejects.toThrow('gebrauchter');
    await expect(war.createGuarantee(wm, { startDate: '2026-11-20', months: 0 })).rejects.toThrow(WarrantyError);
    // Löschen entfernt die Frist
    await war.deleteGuarantee(gid);
    expect((await upcomingDeadlines(db, ACTIVE, TODAY)).map((d) => d.kind)).toEqual(['gewaehrleistung']);
  });

  it('Gegenstand umbenannt, verkauft, wiederhergestellt: Bezeichnung und Fristen folgen', async () => {
    const { db, war, inv } = await setup();
    const tv = await inv.createItem({ name: 'Fernseher', purchaseDate: '2026-10-01', seller: 'Beispiel Markt' });
    await war.statutoryFromItem(tv);
    await inv.updateItem(tv, { name: 'Fernseher Wohnzimmer', purchaseDate: '2026-10-01', seller: 'Beispiel Markt' });
    expect((await upcomingDeadlines(db, ACTIVE, TODAY))[0]!.title).toBe('Fernseher Wohnzimmer');
    await inv.dispose(tv, 'verkauft', TODAY);
    expect(await upcomingDeadlines(db, ACTIVE, TODAY)).toEqual([]);
    expect(await war.list(TODAY)).toEqual([]);
    expect((await war.forItem(tv, TODAY)).statutory.length).toBe(1); // Eintrag bleibt als Historie
    await inv.restore(tv);
    expect((await upcomingDeadlines(db, ACTIVE, TODAY)).length).toBe(1);
    await inv.deleteItem(tv);
    expect(await upcomingDeadlines(db, ACTIVE, TODAY)).toEqual([]);
  });

  it('Übernahme aus Bestellung mit Gewährleistung ab Lieferung', async () => {
    const { orders, inv, war } = await setup();
    const oid = await orders.create({ merchant: 'Beispiel Elektro', description: 'Trockner', orderDate: '2026-11-01', total: eur('399'), isDistance: true });
    await orders.setDelivery(oid, 'geliefert', '2026-11-05');
    const id = await inv.fromOrder(oid, {}, TODAY);
    await war.statutoryFromItem(id);
    const s = (await war.forItem(id, TODAY)).statutory[0]!;
    expect(s).toMatchObject({ handover_date: '2026-11-05', seller: 'Beispiel Elektro', end: '2028-11-05', reversalEnd: '2027-11-05' });
  });

  it('Hinweise: endet bald, Beweislastumkehr, Registrierung', async () => {
    const { db, war, inv } = await setup();
    const a = await inv.createItem({ name: 'Mixer', purchaseDate: '2024-12-20', seller: 'Laden' });
    await war.statutoryFromItem(a); // Ende 20.12.2026 → in 11 Tagen
    const b = await inv.createItem({ name: 'Kaffeemaschine', purchaseDate: '2025-12-30', seller: 'Laden' });
    await war.statutoryFromItem(b); // Beweislastumkehr bis 30.12.2026
    const c = await inv.createItem({ name: 'Akkuschrauber' });
    await war.createGuarantee(c, { startDate: '2026-12-01', months: 36, registrationRequired: true });
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T12:00:00'));
    const titles = (await openNotices(db, new Set(registry.enabledIds()))).map((n) => n.title);
    expect(titles).toContain('Gewährleistung für Mixer endet am 20.12.2026');
    expect(titles).toContain('Kaffeemaschine: Mängel bis 30.12.2026 am einfachsten melden');
    expect(titles).toContain('Garantie für Akkuschrauber registrieren');
    expect(titles.some((t) => t.startsWith('Mixer: Mängel'))).toBe(false);
  });
});

describe('Bedienungsanleitungen & Pflege', () => {
  it('Pflegehinweise speichern, leeren entfernt, Liste mit Anleitungen, sichere Links', async () => {
    const { man, inv, store } = await setup();
    const wm = await inv.createItem({ name: 'Waschmaschine', manufacturer: 'Beispiel', model: 'WM 1' });
    await inv.createItem({ name: 'Regal' });
    expect(await man.list()).toEqual([]);
    expect((await man.list({ all: true })).length).toBe(2);
    await man.saveCare(wm, { care: 'Flusensieb monatlich reinigen', supportPhone: '+49 30 1234567', supportUrl: 'https://example.org/support' });
    const l = await man.list();
    expect(l.map((e) => e.itemName)).toEqual(['Waschmaschine']);
    expect((await man.list({ text: 'flusen' })).length).toBe(1);
    await expect(man.saveCare(wm, { manualUrl: 'javascript:alert(1)' })).rejects.toThrow(ManualError);
    await expect(man.saveCare(wm, { supportPhone: 'ruf an' })).rejects.toThrow(ManualError);
    expect(safeLink(' ')).toBeNull();
    await man.saveCare(wm, {});
    expect(await man.care(wm)).toBeNull();
    await store.link('item', wm, 'document', 'doc-anleitung', 'anleitung');
    // Dokument existiert nicht → zählt nicht
    expect(await man.list()).toEqual([]);
  });
});
