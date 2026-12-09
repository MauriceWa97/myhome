import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { DomainEvents } from '../src/core/events';
import { schemaVersions } from '../src/core/db/migrations';
import { Devices } from '../src/modules/devices/devices';
import { Automations, AutomationError, MAX_DEPTH, MAX_PER_MINUTE, compare, inWindow } from '../src/modules/automations/automations';

const NOW = new Date(2026, 11, 9, 7, 0, 0); // Mittwoch 07:00 Ortszeit
async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'simulation');
  const events = new DomainEvents();
  const dev = new Devices(db, store, events);
  const auto = new Automations(db, store, dev);
  events.on((e) => auto.onDeviceState(e).then(() => undefined));
  const id = {
    licht: await dev.create({ kind: 'licht', name: 'Flurlicht' }),
    lampe: await dev.create({ kind: 'steckdose', name: 'Stehlampe' }),
    fenster: await dev.create({ kind: 'fenster', name: 'Fenster Bad' }),
    heizung: await dev.create({ kind: 'thermostat', name: 'Heizung Bad' }),
    tuer: await dev.create({ kind: 'schloss', name: 'Wohnungstür' }),
  };
  return { db, dev, auto, id };
}

describe('Automatisierungen', () => {
  it('Migration und Hilfsfunktionen', async () => {
    const db = await migratedDb();
    expect((await schemaVersions(db))['smarthome.automations']).toBe(1);
    expect(compare(true, '=', true)).toBe(true);
    expect(compare(21.5, '>', 21)).toBe(true);
    expect(compare(null, '<', 5)).toBe(false);
    expect(inWindow('23:30', '22:00', '06:00')).toBe(true);
    expect(inWindow('12:00', '22:00', '06:00')).toBe(false);
  });

  it('Regeln: Prüfung, „hoch“ nie automatisch, inaktiv nach Anlage und Änderung', async () => {
    const { auto, id } = await setup();
    await expect(auto.createRule({ name: 'Tür', trigger: { type: 'manuell' }, actions: [{ deviceId: id.tuer, cmd: { name: 'entriegeln' } }] })).rejects.toThrow(/Sicherheitsklasse „hoch“/);
    await expect(auto.createRule({ name: 'Heizung aus', trigger: { type: 'manuell' }, actions: [{ deviceId: id.heizung, cmd: { name: 'modus', value: 'aus' } }] })).rejects.toThrow(/hoch/);
    await expect(auto.createRule({ name: 'x', trigger: { type: 'zeit', time: '7:00', days: [1] }, actions: [{ deviceId: id.licht, cmd: { name: 'ein' } }] })).rejects.toThrow(/HH:MM/);
    await expect(auto.createRule({ name: 'x', trigger: { type: 'zeit', time: '07:00', days: [] }, actions: [{ deviceId: id.licht, cmd: { name: 'ein' } }] })).rejects.toThrow(/Wochentag/);
    await expect(auto.createRule({ name: 'x', trigger: { type: 'manuell' }, actions: [] })).rejects.toThrow(AutomationError);
    // Szene mit „hoch“ darf von Hand laufen (mit Bestätigung), aber nicht in einer Regel
    const sc = await auto.createScene({ name: 'Gehen', actions: [{ deviceId: id.licht, cmd: { name: 'aus' } }, { deviceId: id.tuer, cmd: { name: 'verriegeln' } }] });
    expect(await auto.sceneNeedsConfirm(sc)).toBe(true);
    await expect(auto.createRule({ name: 'Gehen 8 Uhr', trigger: { type: 'zeit', time: '08:00', days: [1, 2, 3, 4, 5] }, actions: [{ sceneId: sc }] })).rejects.toThrow(/hoch/);
    const ok = await auto.createScene({ name: 'Abend', actions: [{ deviceId: id.lampe, cmd: { name: 'ein' } }] });
    const r = await auto.createRule({ name: 'Abendlicht', trigger: { type: 'zeit', time: '19:00', days: [1, 2, 3, 4, 5, 6, 7] }, actions: [{ sceneId: ok }] });
    expect((await auto.rule(r)).enabled).toBe(0);
    await expect(auto.updateScene(ok, { name: 'Abend', actions: [{ deviceId: id.tuer, cmd: { name: 'verriegeln' } }] })).rejects.toThrow(/Abendlicht/);
    await expect(auto.deleteScene(ok)).rejects.toThrow(/verwendet/);
    expect(await auto.setEnabled(r, true)).toEqual([]);
    const v = (await auto.rule(r)).version;
    await auto.updateRule(r, { name: 'Abendlicht', trigger: { type: 'zeit', time: '19:30', days: [1, 2, 3, 4, 5, 6, 7] }, actions: [{ sceneId: ok }] }, v);
    expect((await auto.rule(r)).enabled).toBe(0);
  });

  it('Szene von Hand: „hoch“ nur mit Bestätigung, Historie', async () => {
    const { auto, dev, id } = await setup();
    const sc = await auto.createScene({ name: 'Gehen', actions: [{ deviceId: id.licht, cmd: { name: 'ein' } }, { deviceId: id.tuer, cmd: { name: 'entriegeln' } }] });
    let run = await auto.runScene(sc, { now: NOW });
    expect(run.result).toBe('teilweise');
    expect(run.details[1]).toMatchObject({ result: 'fehler', security: 'hoch' });
    run = await auto.runScene(sc, { confirmed: true, now: NOW });
    expect(run.result).toBe('ok');
    expect((await dev.device(id.tuer)).state.locked).toBe(false);
    expect((await auto.history({ sceneId: sc })).length).toBe(2);
  });

  it('Zeit- und Zustandsauslöser, Bedingungen, Trockenlauf', async () => {
    const { auto, dev, id } = await setup();
    const morgen = await auto.createRule({ name: 'Morgenlicht', trigger: { type: 'zeit', time: '07:00', days: [3] }, conditions: [{ type: 'zeitfenster', from: '06:00', to: '09:00' }], actions: [{ deviceId: id.licht, cmd: { name: 'ein' } }] });
    await auto.setEnabled(morgen, true);
    // Trockenlauf führt nichts aus
    const dry = await auto.runRule(morgen, { dryRun: true, now: NOW });
    expect(dry).toMatchObject({ mode: 'trockenlauf', result: 'ok', details: [{ device: 'Flurlicht', result: 'geplant' }] });
    expect((await dev.device(id.licht)).state.on).toBe(false);
    // Zeitlauf: nur einmal pro Minute, nicht an anderen Tagen
    expect(await auto.onTime(new Date(2026, 11, 10, 7, 0))).toHaveLength(0); // Donnerstag
    expect((await auto.onTime(NOW))[0]?.result).toBe('ok');
    expect(await auto.onTime(new Date(NOW.getTime() + 20_000))).toHaveLength(0);
    expect((await dev.device(id.licht)).state.on).toBe(true);

    // Fenster auf → Heizung Eco, nur beim Übergang
    const fenster = await auto.createRule({ name: 'Fenster auf, Heizung Eco', trigger: { type: 'zustand', deviceId: id.fenster, key: 'open', op: '=', value: true }, actions: [{ deviceId: id.heizung, cmd: { name: 'modus', value: 'eco' } }] });
    await auto.setEnabled(fenster, true);
    // Fenster ist im Simulator nicht schaltbar: Ereignis direkt aus HA/Simulator nachstellen
    const f = await dev.device(id.fenster);
    const runs = await auto.onDeviceState({ type: 'device.state', deviceId: f.id, prev: f.state, next: { ...f.state, open: true }, actor: 'gerät', depth: 0, at: NOW.toISOString() });
    expect(runs[0]?.result).toBe('ok');
    expect((await dev.device(id.heizung)).state.mode).toBe('eco');
    expect(await auto.onDeviceState({ type: 'device.state', deviceId: f.id, prev: { open: true }, next: { open: true }, actor: 'gerät', depth: 0, at: NOW.toISOString() })).toHaveLength(0);

    // Bedingung nicht erfüllt → übersprungen
    const nacht = await auto.createRule({ name: 'Nacht', trigger: { type: 'manuell' }, conditions: [{ type: 'zeitfenster', from: '22:00', to: '06:00' }], actions: [{ deviceId: id.lampe, cmd: { name: 'aus' } }] });
    expect((await auto.runRule(nacht, { now: NOW })).result).toBe('uebersprungen');
  });

  it('Konflikte und Schleifen: Warnung vor dem Aktivieren, Schleifenschutz zur Laufzeit', async () => {
    const { auto, dev, id } = await setup();
    const a = await auto.createRule({ name: 'Lampe an 7', trigger: { type: 'zeit', time: '07:00', days: [1, 2, 3] }, actions: [{ deviceId: id.lampe, cmd: { name: 'ein' } }] });
    const b = await auto.createRule({ name: 'Lampe aus 7', trigger: { type: 'zeit', time: '07:00', days: [3, 4] }, actions: [{ deviceId: id.lampe, cmd: { name: 'aus' } }] });
    await auto.setEnabled(a, true);
    const w = await auto.setEnabled(b, true);
    expect(w).toEqual([{ kind: 'konflikt', text: expect.stringContaining('Lampe an 7') }]);
    expect((await auto.rule(b)).enabled).toBe(0);
    expect(await auto.setEnabled(b, true, { acceptWarnings: true })).toEqual([]);

    // Schleife: Licht an → Lampe an; Lampe an → Licht aus; Licht aus → … (über Zustände)
    const x = await auto.createRule({ name: 'X', trigger: { type: 'zustand', deviceId: id.licht, key: 'on', op: '=', value: true }, actions: [{ deviceId: id.lampe, cmd: { name: 'ein' } }] });
    const y = await auto.createRule({ name: 'Y', trigger: { type: 'zustand', deviceId: id.lampe, key: 'on', op: '=', value: true }, actions: [{ deviceId: id.licht, cmd: { name: 'aus' } }] });
    const z1 = await auto.createRule({ name: 'Z1', trigger: { type: 'zustand', deviceId: id.licht, key: 'on', op: '=', value: false }, actions: [{ deviceId: id.lampe, cmd: { name: 'aus' } }] });
    const z2 = await auto.createRule({ name: 'Z2', trigger: { type: 'zustand', deviceId: id.lampe, key: 'on', op: '=', value: false }, actions: [{ deviceId: id.licht, cmd: { name: 'ein' } }] });
    await auto.setEnabled(z1, true, { acceptWarnings: true });
    await auto.setEnabled(z2, true, { acceptWarnings: true });
    await auto.setEnabled(x, true, { acceptWarnings: true });
    const wy = await auto.setEnabled(y, true);
    expect(wy.some((v) => v.kind === 'schleife' && v.text.startsWith('Mögliche Schleife: Y → '))).toBe(true);
    await auto.setEnabled(y, true, { acceptWarnings: true });
    // Laufzeit: Kette bricht spätestens bei MAX_DEPTH ab
    await dev.execute(id.licht, { name: 'ein' }, { now: NOW });
    const hist = (await auto.history({ limit: 100 })).filter((h) => h.rule_id !== a && h.rule_id !== b);
    expect(hist.some((h) => h.result === 'abgelehnt' && h.details[0]?.message?.includes('Kette'))).toBe(true);
    expect(hist.filter((h) => h.result === 'ok').length).toBeLessThanOrEqual(MAX_DEPTH);

    // Auslösungen pro Minute
    const m = await auto.createRule({ name: 'Viel', trigger: { type: 'manuell' }, actions: [{ deviceId: id.lampe, cmd: { name: 'umschalten' } }] });
    const res: string[] = [];
    for (let i = 0; i <= MAX_PER_MINUTE; i++) res.push((await auto.runRule(m, { now: new Date(NOW.getTime() + i * 1000) })).result);
    expect(res.at(-1)).toBe('abgelehnt');
    expect(res.slice(0, MAX_PER_MINUTE).every((r) => r === 'ok')).toBe(true);
    expect((await auto.runRule(m, { now: new Date(NOW.getTime() + 120_000) })).result).toBe('ok');
  });
});
