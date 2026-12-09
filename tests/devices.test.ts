import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Inventory } from '../src/modules/inventory/inventory';
import { Devices, DeviceError, securityOf, simulateCommand, simulateTime, stateText, KINDS } from '../src/modules/devices/devices';

const NOW = new Date('2026-12-09T12:00:00Z');
async function setup(ds: 'produktiv' | 'simulation' = 'simulation') {
  const db = await migratedDb();
  const store = new EntityStore(db, ds);
  const inv = new Inventory(db, store, null);
  const res = await inv.createResidence({ name: 'Sim' });
  const wohn = await inv.createRoom(res, { name: 'Wohnzimmer' });
  await inv.createRoom(res, { name: 'Bad' });
  return { db, dev: new Devices(db, store), wohn };
}
const fixed = () => 0.5;

describe('Gerätemodell', () => {
  it('Sicherheitsklassen', () => {
    expect(securityOf('licht', { name: 'ein' })).toBe('niedrig');
    expect(securityOf('steckdose', { name: 'ein' })).toBe('mittel');
    expect(securityOf('thermostat', { name: 'modus', value: 'eco' })).toBe('mittel');
    expect(securityOf('thermostat', { name: 'modus', value: 'aus' })).toBe('hoch');
    expect(securityOf('schloss', { name: 'entriegeln' })).toBe('hoch');
    expect(securityOf('ventil', { name: 'ventil-zu' })).toBe('hoch');
    expect(securityOf('licht', { name: 'unbekannt' })).toBe('hoch');
  });

  it('Simulator: Befehle und Zeit', () => {
    let s = simulateCommand('steckdose', KINDS.steckdose.initial, { name: 'ein' });
    expect(s).toMatchObject({ on: true, power: 60 });
    expect(() => simulateCommand('licht', KINDS.licht.initial, { name: 'helligkeit', value: 0 })).toThrow('Helligkeit');
    expect(() => simulateCommand('licht', KINDS.licht.initial, { name: 'saugen' })).toThrow('kann das nicht');
    // Thermostat nähert sich dem Soll
    s = simulateCommand('thermostat', KINDS.thermostat.initial, { name: 'sollwert', value: 22 });
    const t = simulateTime('thermostat', s, 180, fixed).state;
    expect(Number(t.current)).toBeGreaterThan(21.5);
    expect(stateText('thermostat', t)).toMatch(/^heizt · Ist 2\d(,\d)? °C · Soll 22 °C$/);
    // Waschmaschine meldet „fertig“
    let w = simulateCommand('waschmaschine', KINDS.waschmaschine.initial, { name: 'programm-start', value: 'Kurz 30 °C|30' });
    let r = simulateTime('waschmaschine', w, 20, fixed);
    expect(r.state).toMatchObject({ status: 'laeuft', remaining: 10, power: 180 });
    r = simulateTime('waschmaschine', r.state, 15, fixed);
    expect(r.state).toMatchObject({ status: 'fertig', remaining: 0, power: 0 });
    expect(r.events).toEqual(['Kurz 30 °C fertig']);
    // Saugroboter: saugt, fertig, dockt an, lädt
    let v = simulateCommand('saugroboter', KINDS.saugroboter.initial, { name: 'saugen' });
    r = simulateTime('saugroboter', v, 60, fixed);
    expect(r.state).toMatchObject({ status: 'kehrt-zurueck', progress: 100, battery: 28 });
    expect(r.events).toEqual(['Reinigung abgeschlossen']);
    r = simulateTime('saugroboter', r.state, 5, fixed);
    expect(r.state.status).toBe('angedockt');
    expect(simulateTime('saugroboter', r.state, 10, fixed).state.battery).toBe(43);
    expect(() => simulateCommand('saugroboter', { ...r.state, battery: 10 }, { name: 'saugen' })).toThrow('Akku');
  });
});

describe('Geräte im Simulationsraum', () => {
  it('nur im Simulationsraum; Steuerung mit Protokoll, „hoch“ braucht Bestätigung, Automatisierung darf nie', async () => {
    const prod = await setup('produktiv');
    await expect(prod.dev.create({ kind: 'licht' })).rejects.toThrow('Simulationsraum');
    const { db, dev, wohn } = await setup();
    expect((await schemaVersions(db))['smarthome.devices']).toBe(2);
    const lamp = await dev.create({ kind: 'licht', name: 'Deckenlicht', roomId: wohn });
    const lock = await dev.create({ kind: 'schloss', name: 'Wohnungstür' });
    expect((await dev.device(lamp))).toMatchObject({ roomName: 'Wohnzimmer', capabilities: ['switch', 'dimmer'], state: { on: false } });
    expect(await dev.execute(lamp, { name: 'ein' }, { now: NOW })).toMatchObject({ on: true });
    await expect(dev.execute(lock, { name: 'entriegeln' })).rejects.toThrow('bestätigen');
    await expect(dev.execute(lock, { name: 'entriegeln' }, { actor: 'automatisierung', confirmed: true })).rejects.toThrow('Automatisierungen');
    expect(await dev.execute(lock, { name: 'entriegeln' }, { confirmed: true })).toMatchObject({ locked: false });
    const h = await dev.history(lock);
    expect(h.map((e) => [e.result, e.actor, e.security])).toEqual([['ok', 'nutzer', 'hoch'], ['abgelehnt', 'automatisierung', 'hoch'], ['abgelehnt', 'nutzer', 'hoch']]);
    // nicht erreichbar
    await dev.setAvailable(lamp, false, NOW);
    await expect(dev.execute(lamp, { name: 'aus' })).rejects.toThrow('nicht erreichbar');
    expect((await dev.history(lamp))[0]).toMatchObject({ result: 'fehler', message: 'Gerät nicht erreichbar.' });
    await dev.setAvailable(lamp, true, NOW);
    // Zustandsänderungen landen nicht in der Änderungshistorie (Telemetrie)
    const logs = await db.query<{ n: number }>("SELECT COUNT(*) AS n FROM change_log WHERE entity_type = 'sh_device'");
    expect(logs[0]!.n).toBe(2);
    await dev.update(lamp, { name: 'Licht Wohnzimmer', roomId: null });
    expect((await dev.device(lamp)).roomName).toBeNull();
    await dev.delete(lamp);
    await expect(dev.device(lamp)).rejects.toThrow(DeviceError);
  });

  it('Beispielgeräte und Zeitraffer mit Ereignissen', async () => {
    const { dev } = await setup();
    expect(await dev.seedDemo()).toBe(11);
    const wm = (await dev.list()).find((d) => d.kind === 'waschmaschine')!;
    await dev.execute(wm.id, { name: 'programm-start', value: 'Kurz 30 °C|30' }, { now: new Date(NOW.getTime() - 60_000) });
    const off = (await dev.list()).find((d) => d.kind === 'sensor')!;
    await dev.setAvailable(off.id, false);
    let events: { event: string }[] = [];
    for (let i = 0; i < 4; i++) events = events.concat(await dev.tick(10, NOW, fixed));
    expect(events.map((e) => e.event)).toContain('Kurz 30 °C fertig');
    expect((await dev.device(wm.id)).state.status).toBe('fertig');
    expect((await dev.device(off.id)).state).toEqual(KINDS.sensor.initial);
    expect((await dev.history(wm.id))[0]).toMatchObject({ kind: 'ereignis', actor: 'simulator', message: 'Kurz 30 °C fertig' });
  });
});
