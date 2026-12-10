import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Inventory } from '../src/modules/inventory/inventory';
import { Devices, KINDS, diagnose, securityOf, simulateCommand, simulateTime, stateText, type Device } from '../src/modules/devices/devices';
import { discoverHa, mapEntity, toService } from '../src/modules/devices/homeassistant';
import { DEVICE_NOTICE_RULES } from '../src/modules/devices/notices';

const NOW = new Date('2026-12-10T12:00:00Z');
async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'simulation');
  const inv = new Inventory(db, store, null);
  const res = await inv.createResidence({ name: 'Sim' });
  const kueche = await inv.createRoom(res, { name: 'Küche' });
  return { db, store, dev: new Devices(db, store), kueche };
}

describe('Erweitertes Gerätemodell (11.8)', () => {
  it('Geschirrspüler und Rollladen im Simulator', () => {
    let s = simulateCommand('geschirrspueler', KINDS.geschirrspueler.initial, { name: 'programm-start', value: 'Eco 50 °C|180' });
    expect(s.status).toBe('laeuft');
    s = simulateTime('geschirrspueler', s, 200).state;
    expect(stateText('geschirrspueler', s)).toBe('fertig, bitte ausräumen');
    expect(stateText('rollladen', simulateCommand('rollladen', KINDS.rollladen.initial, { name: 'position', value: 40 }))).toBe('40 % offen');
    expect(() => simulateCommand('rollladen', KINDS.rollladen.initial, { name: 'position', value: 120 })).toThrow('0 bis 100');
    expect(securityOf('rollladen', { name: 'position', value: 0 })).toBe('mittel');
    // Melder haben keine Befehle
    expect(() => simulateCommand('rauchmelder', KINDS.rauchmelder.initial, { name: 'aus' })).toThrow();
  });

  it('simulierter Alarm, Hinweis kritisch, Diagnose', async () => {
    const { db, dev, kueche } = await setup();
    const w = await dev.create({ kind: 'wassermelder', name: 'Wassermelder Spüle', roomId: kueche });
    const r = await dev.create({ kind: 'rauchmelder', name: 'Rauchmelder Flur' });
    await dev.simulateTrigger(w, true, NOW);
    const rule = DEVICE_NOTICE_RULES.find((x) => x.id === 'smarthome.alarm')!;
    const out = await rule.evaluate({ db, now: NOW } as never);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ severity: 'kritisch', title: 'Wasseralarm: Wassermelder Spüle' });
    await expect(dev.simulateTrigger((await dev.create({ kind: 'licht' })), true)).rejects.toThrow('keinen simulierten Auslöser');
    // Diagnose: getrennt → nicht erreichbar, Fehler gezählt
    await dev.setAvailable(r, false, NOW);
    const diag = await dev.diagnostics(NOW);
    expect(diag.find((d) => d.id === r)).toMatchObject({ health: 'nicht-erreichbar', errors24h: 1, lastError: 'Verbindung verloren' });
    expect(diag.find((d) => d.id === w)!.health).toBe('ok');
    const con = await DEVICE_NOTICE_RULES.find((x) => x.id === 'smarthome.verbindung')!.evaluate({ db, now: NOW, params: { stunden: 24 } } as never);
    expect(con[0]!.title).toBe('Rauchmelder Flur: nicht erreichbar');
    // Beispielgeräte enthalten die neuen Arten
    expect(await dev.seedDemo()).toBe(16);
  });

  it('diagnose(): veraltet nur für Home-Assistant-Geräte, Batterie', () => {
    const base: Device = { id: 'a', name: 'A', kind: 'sensor', room_id: null, item_id: null, adapter: 'homeassistant', external_id: 'sensor.a', capabilities: [], state: { battery: 50 }, available: 1, last_seen: '2026-12-08T12:00:00Z', notes: null, version: 1, roomName: null, meter_id: null, record_climate: 0 };
    expect(diagnose(base, null, NOW).health).toBe('veraltet');
    expect(diagnose({ ...base, adapter: 'simulator' }, null, NOW).health).toBe('ok');
    expect(diagnose({ ...base, last_seen: NOW.toISOString(), state: { battery: 10 } }, null, NOW).health).toBe('batterie');
    expect(diagnose({ ...base, last_seen: NOW.toISOString() }, { n: 2, msg: 'x' }, NOW).health).toBe('fehler');
  });

  it('Home Assistant: neue Entitäten, Tore bewusst nicht, Geräte-Suche mit Grund', () => {
    expect(mapEntity({ entity_id: 'binary_sensor.rauch', state: 'on', attributes: { device_class: 'smoke', friendly_name: 'Rauch' } })).toMatchObject({ kind: 'rauchmelder', state: { alarm: true } });
    expect(mapEntity({ entity_id: 'binary_sensor.leck', state: 'off', attributes: { device_class: 'moisture' } })).toMatchObject({ kind: 'wassermelder', state: { alarm: false } });
    expect(mapEntity({ entity_id: 'binary_sensor.flur', state: 'on', attributes: { device_class: 'motion' } })!.kind).toBe('bewegungsmelder');
    expect(mapEntity({ entity_id: 'cover.schlaf', state: 'open', attributes: { current_position: 35, device_class: 'shutter' } })).toMatchObject({ kind: 'rollladen', state: { position: 35 } });
    expect(mapEntity({ entity_id: 'cover.garage', state: 'closed', attributes: { device_class: 'garage' } })).toBeNull();
    expect(toService('rollladen', 'cover.schlaf', { name: 'position', value: 0 })).toEqual({ domain: 'cover', service: 'set_cover_position', service_data: { position: 0 }, target: { entity_id: 'cover.schlaf' } });
    const d = discoverHa([
      { entity_id: 'light.a', state: 'on', attributes: {} },
      { entity_id: 'cover.garage', state: 'closed', attributes: { device_class: 'garage' } },
      { entity_id: 'sensor.spueler_status', state: 'run', attributes: {} },
      { entity_id: 'camera.tuer', state: 'idle', attributes: {} },
    ]);
    expect(d.supported.map((x) => x.kind)).toEqual(['licht']);
    expect(d.unsupported.map((x) => x.reason)).toEqual(['Tor/Tür: bewusst nicht steuerbar', 'Messgröße „ohne Angabe“ wird nicht unterstützt', 'Bereich wird in MyHome nicht abgebildet']);
  });
});
