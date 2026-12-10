import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Devices, DeviceError } from '../src/modules/devices/devices';
import { HaClient, HaError, cspOrigin, mapEntity, toService, wsUrl, type HaState, type HaStatus } from '../src/modules/devices/homeassistant';
import { FakeHa } from './haMock';

const TOKEN = 'synthetisches-test-token';
const ENTITIES: HaState[] = [
  { entity_id: 'light.wohnzimmer', state: 'off', attributes: { friendly_name: 'Wohnzimmer Licht', brightness: null } },
  { entity_id: 'switch.stehlampe', state: 'on', attributes: { friendly_name: 'Stehlampe' } },
  { entity_id: 'climate.bad', state: 'heat', attributes: { friendly_name: 'Heizung Bad', temperature: 21, current_temperature: 19.5 } },
  { entity_id: 'binary_sensor.fenster', state: 'off', attributes: { friendly_name: 'Fenster Küche', device_class: 'window' } },
  { entity_id: 'binary_sensor.bewegung', state: 'off', attributes: { device_class: 'motion' } },
  { entity_id: 'sensor.bad_temp', state: '21.37', attributes: { friendly_name: 'Bad Temperatur', device_class: 'temperature', unit_of_measurement: '°C' } },
  { entity_id: 'sensor.bad_feuchte', state: 'unavailable', attributes: { device_class: 'humidity' } },
  { entity_id: 'lock.haustuer', state: 'locked', attributes: { friendly_name: 'Haustür' } },
  { entity_id: 'valve.wasser', state: 'open', attributes: { friendly_name: 'Hauptventil' } },
  { entity_id: 'automation.x', state: 'on', attributes: {} },
];
const flush = async (n = 30) => { for (let i = 0; i < n; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
const until = async (f: () => boolean, ms = 1000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('Zeitüberschreitung'); await new Promise((r) => setTimeout(r, 2)); } };

describe('Home Assistant: Abbildung', () => {
  it('Adresse: nur https (wss), http nur localhost, keine Zugangsdaten', () => {
    expect(wsUrl('https://ha.example.ts.net')).toBe('wss://ha.example.ts.net/api/websocket');
    expect(wsUrl('https://ha.example.ts.net:8123/')).toBe('wss://ha.example.ts.net:8123/api/websocket');
    expect(wsUrl('http://localhost:8123')).toBe('ws://localhost:8123/api/websocket');
    expect(() => wsUrl('http://192.168.1.10:8123')).toThrow(/https/);
    expect(() => wsUrl('https://user:pw@ha.example.net')).toThrow(/Zugangsdaten/);
    expect(() => wsUrl('quatsch')).toThrow(HaError);
    expect(cspOrigin('https://ha.example.ts.net:8123')).toBe('wss://ha.example.ts.net:8123');
  });

  it('Entitäten → Gerätemodell', () => {
    const m = ENTITIES.map(mapEntity);
    expect(m[0]).toMatchObject({ kind: 'licht', name: 'Wohnzimmer Licht', state: { on: false, brightness: 100 } });
    expect(m[2]).toMatchObject({ kind: 'thermostat', state: { mode: 'heizen', setpoint: 21, current: 19.5 } });
    expect(m[3]).toMatchObject({ kind: 'fenster', state: { open: false } });
    expect(m[4]).toMatchObject({ kind: 'bewegungsmelder', state: { motion: false } }); // seit 11.8 unterstützt
    expect(m[5]).toMatchObject({ kind: 'sensor', state: { temperature: 21.4, humidity: null }, available: true });
    expect(m[6]).toMatchObject({ kind: 'sensor', available: false });
    expect(m[7]).toMatchObject({ kind: 'schloss', state: { locked: true } });
    expect(m[9]).toBeNull();
    expect(mapEntity({ entity_id: 'light.a', state: 'on', attributes: { brightness: 128 } })?.state.brightness).toBe(50);
    expect(mapEntity({ entity_id: 'climate.a', state: 'heat', attributes: { preset_mode: 'eco' } })?.state.mode).toBe('eco');
    expect(mapEntity({ entity_id: 'lock.a', state: 'jammed', attributes: {} })?.available).toBe(false);
  });

  it('Befehle → Dienste', () => {
    expect(toService('licht', 'light.a', { name: 'helligkeit', value: 40 })).toEqual({ domain: 'light', service: 'turn_on', service_data: { brightness_pct: 40 }, target: { entity_id: 'light.a' } });
    expect(toService('thermostat', 'climate.a', { name: 'modus', value: 'aus' })).toMatchObject({ service: 'set_hvac_mode', service_data: { hvac_mode: 'off' } });
    expect(toService('thermostat', 'climate.a', { name: 'sollwert', value: 21.55 })).toMatchObject({ service: 'set_temperature', service_data: { temperature: 21.6 } });
    expect(toService('schloss', 'lock.a', { name: 'entriegeln' })).toMatchObject({ domain: 'lock', service: 'unlock' });
    expect(toService('ventil', 'valve.a', { name: 'ventil-zu' })).toMatchObject({ domain: 'valve', service: 'close_valve' });
    expect(() => toService('licht', 'light.a', { name: 'entriegeln' })).toThrow(/nicht unterstützt/);
    expect(() => toService('thermostat', 'climate.a', { name: 'sollwert', value: 40 })).toThrow(/5–30/);
  });
});

describe('Home Assistant: Verbindung gegen nachgebaute Gegenstelle', () => {
  it('Anmeldung, Stand, Ereignisse, Ping; abgelehntes Token ohne Wiederholung', async () => {
    const ha = new FakeHa(TOKEN, ENTITIES);
    const seen: HaState[] = [];
    let snap: HaState[] = [];
    const client = new HaClient({ url: wsUrl('https://ha.test'), token: TOKEN, socket: ha.factory, onSnapshot: (s) => { snap = s; }, onState: (s) => seen.push(s) });
    await client.connect();
    expect(client.status).toBe('verbunden');
    expect(client.haVersion).toBe('2026.12.0');
    expect(snap).toHaveLength(ENTITIES.length);
    ha.setState('lock.haustuer', 'unlocked');
    await flush();
    expect(seen.at(-1)).toMatchObject({ entity_id: 'lock.haustuer', state: 'unlocked' });
    await expect(client.ping()).resolves.toBeNull();
    await expect(client.request({ type: 'gibts_nicht' })).rejects.toThrow('Unknown command');
    client.close();
    expect(client.status).toBe('getrennt');

    const statuses: HaStatus[] = [];
    const bad = new HaClient({ url: wsUrl('https://ha.test'), token: 'falsch', socket: ha.factory, backoffMs: [5], onStatus: (s) => statuses.push(s) });
    await expect(bad.connect()).rejects.toThrow(/Zugang abgelehnt/);
    await new Promise((r) => setTimeout(r, 30));
    expect(bad.status).toBe('zugang-abgelehnt');
    expect(ha.connections).toBe(2);
    expect(statuses).not.toContain('verbunden');
  });

  it('Wiederverbindung mit Backoff nach Abbruch; Token nicht in Protokollen', async () => {
    const ha = new FakeHa(TOKEN, ENTITIES);
    let snapshots = 0;
    const statuses: HaStatus[] = [];
    const client = new HaClient({ url: wsUrl('https://ha.test'), token: TOKEN, socket: ha.factory, backoffMs: [5, 10], onSnapshot: () => snapshots++, onStatus: (s) => statuses.push(s) });
    await client.connect();
    ha.refuse = 2;
    ha.drop();
    await until(() => client.status === 'verbunden' && snapshots === 2);
    expect(ha.connections).toBe(4);
    expect(statuses.filter((s) => s === 'getrennt').length).toBeGreaterThanOrEqual(3);
    // nach Wiederverbindung kommen Ereignisse wieder an
    const got: string[] = [];
    (client as unknown as { o: { onState: (s: HaState) => void } }).o.onState = (s) => got.push(s.state);
    ha.setState('valve.wasser', 'closed');
    await flush();
    expect(got).toEqual(['closed']);
    client.close();
    const before = ha.connections;
    await new Promise((r) => setTimeout(r, 30));
    expect(ha.connections).toBe(before);
  });

  it('Geräte übernehmen und steuern; „hoch“ weiter nur mit Bestätigung; Fehler werden protokolliert', async () => {
    const db = await migratedDb();
    const dev = new Devices(db, new EntityStore(db, 'produktiv'));
    const ha = new FakeHa(TOKEN, ENTITIES);
    const client = new HaClient({ url: wsUrl('https://ha.test'), token: TOKEN, socket: ha.factory, onSnapshot: (s) => void dev.applyHaSnapshot(s), onState: (s) => void dev.applyHaState(s) });
    await client.connect();
    await flush();
    let list = await dev.list();
    expect(list).toHaveLength(9);
    expect(list.every((d) => d.adapter === 'homeassistant')).toBe(true);
    const light = list.find((d) => d.external_id === 'light.wohnzimmer')!;
    const lock = list.find((d) => d.external_id === 'lock.haustuer')!;

    // ohne Befehlsweg (keine Freigabe) wird abgelehnt
    await expect(dev.execute(light.id, { name: 'ein' })).rejects.toThrow(/F-HW-1/);
    dev.attachHa(client);
    await dev.execute(light.id, { name: 'helligkeit', value: 40 });
    await flush();
    expect(ha.calls.at(-1)).toMatchObject({ domain: 'light', service: 'turn_on', service_data: { brightness_pct: 40 } });
    expect((await dev.device(light.id)).state).toMatchObject({ on: true, brightness: 40 });

    // hoch: ohne Bestätigung / durch Automatisierung kein Dienstaufruf
    const n = ha.calls.length;
    await expect(dev.execute(lock.id, { name: 'entriegeln' })).rejects.toThrow(DeviceError);
    await expect(dev.execute(lock.id, { name: 'entriegeln' }, { actor: 'automatisierung', confirmed: true })).rejects.toThrow(/Automatisierungen/);
    expect(ha.calls.length).toBe(n);
    await dev.execute(lock.id, { name: 'entriegeln' }, { confirmed: true });
    await flush();
    expect((await dev.device(lock.id)).state.locked).toBe(false);
    expect((await dev.history(lock.id)).some((h) => h.kind === 'ereignis' && h.actor === 'gerät' && h.message === 'entriegelt')).toBe(true);

    // Fehler von HA
    ha.failServices = true;
    await expect(dev.execute(light.id, { name: 'aus' })).rejects.toThrow(/Gerät antwortet nicht/);
    expect((await dev.history(light.id))[0]).toMatchObject({ result: 'fehler' });

    // Entität verschwindet → nicht erreichbar; Gerät nicht erreichbar → Befehl abgelehnt
    ha.states.delete('valve.wasser');
    ha.failServices = false;
    await dev.applyHaSnapshot([...ha.states.values()]);
    list = await dev.list();
    expect(list.find((d) => d.external_id === 'valve.wasser')!.available).toBe(0);
    ha.setState('switch.stehlampe', 'unavailable');
    await flush();
    const lamp = (await dev.list()).find((d) => d.external_id === 'switch.stehlampe')!;
    expect(lamp.available).toBe(0);
    await expect(dev.execute(lamp.id, { name: 'aus' })).rejects.toThrow(/nicht erreichbar/);

    // Token taucht nirgends in der Datenbank auf
    const dump = JSON.stringify(await db.query('SELECT * FROM sh_event')) + JSON.stringify(await db.query('SELECT * FROM sh_device'));
    expect(dump).not.toContain(TOKEN);
    client.close();
  });
});
