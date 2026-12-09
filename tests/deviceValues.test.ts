import { describe, expect, it } from 'vitest';
import { memoryDb, migratedDb } from './helpers';
import { migrate, schemaVersions } from '../src/core/db/migrations';
import { CORE_MIGRATIONS } from '../src/core/db/coreSchema';
import { DEVICE_MIGRATIONS } from '../src/modules/devices/schema';
import { EntityStore } from '../src/core/repo/entityStore';
import { DomainEvents } from '../src/core/events';
import { Inventory } from '../src/modules/inventory/inventory';
import { Meters } from '../src/core/meters';
import { Climate } from '../src/modules/climate/climate';
import { Devices, unitFactor } from '../src/modules/devices/devices';
import { DeviceValueBridge } from '../src/modules/devices/bridge';
import { mapEntity } from '../src/modules/devices/homeassistant';

async function setup(ds: 'produktiv' | 'simulation' = 'simulation') {
  const db = await migratedDb();
  const store = new EntityStore(db, ds);
  const events = new DomainEvents();
  const inv = new Inventory(db, store, null);
  const res = await inv.createResidence({ name: 'Wohnung' });
  const bad = await inv.createRoom(res, { name: 'Bad' });
  const dev = new Devices(db, store, events);
  const meters = new Meters(db, store);
  const climate = new Climate(db, store);
  const bridge = new DeviceValueBridge(dev, meters, climate, ds);
  const handled: (string | null)[] = [];
  events.on(async (e) => { handled.push(await bridge.handle(e)); });
  return { db, store, dev, meters, climate, bridge, handled, res, bad };
}

describe('Gerätewerte → Messwerte', () => {
  it('Migration v1 → v2 erhält Geräte', async () => {
    const db = await memoryDb();
    await migrate(db, [CORE_MIGRATIONS, { ...DEVICE_MIGRATIONS, migrations: DEVICE_MIGRATIONS.migrations.slice(0, 1) }]);
    const store = new EntityStore(db, 'simulation');
    await new Devices(db, store).create({ kind: 'sensor', name: 'Alt' });
    await migrate(db, [CORE_MIGRATIONS, DEVICE_MIGRATIONS]);
    expect((await schemaVersions(db))['smarthome.devices']).toBe(2);
    const [d] = await new Devices(db, store).list();
    expect(d).toMatchObject({ name: 'Alt', meter_id: null, record_climate: 0 });
  });

  it('Einheiten und HA-Energiezähler', () => {
    expect(unitFactor('Wh', 'kWh')).toBe(1000);
    expect(unitFactor('L', 'm³')).toBe(1000);
    expect(unitFactor('m3', 'm³')).toBe(1);
    expect(unitFactor('kWh', 'm³')).toBeNull();
    expect(mapEntity({ entity_id: 'sensor.strom', state: '12345.6', attributes: { device_class: 'energy', state_class: 'total_increasing', unit_of_measurement: 'kWh' } }))
      .toMatchObject({ kind: 'zaehler', state: { value: 12345.6, unit: 'kWh' } });
    expect(mapEntity({ entity_id: 'sensor.leistung', state: '230', attributes: { device_class: 'power', state_class: 'measurement' } })).toBeNull();
  });

  it('Zähler-Messgerät schreibt einmal pro Tag, mit Herkunft und Plausibilität', async () => {
    const { dev, meters, handled, res } = await setup();
    const m = await meters.createMeter({ kind: 'strom', label: 'Hauptzähler', residenceId: res });
    const z = await dev.create({ kind: 'zaehler', name: 'Strom-Messgerät' });
    await expect(dev.setValueTargets(z, { recordClimate: true })).rejects.toThrow(/Sensoren/);
    await dev.setValueTargets(z, { meterId: m });
    const d1 = new Date(2026, 11, 1, 8, 0);
    await dev.tick(60, d1, () => 0.5);
    await dev.tick(60, new Date(2026, 11, 1, 9, 0), () => 0.5);
    let rs = await meters.readings(m);
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ date: '2026-12-01', source: 'simuliert' });
    expect(handled.filter((h) => h === 'zaehler')).toHaveLength(1);
    // nächster Tag
    await dev.tick(60 * 24, new Date(2026, 11, 2, 9, 0), () => 0.5);
    rs = await meters.readings(m);
    expect(rs.map((r) => r.date)).toEqual(expect.arrayContaining(['2026-12-01', '2026-12-02']));
    // Rückgang wird nicht übernommen, sondern protokolliert
    const before = (await dev.device(z)).state;
    await dev.applyHaState({ entity_id: 'x', state: '1', attributes: {} }); // unbekannt → ignoriert
    const ev = { type: 'device.state' as const, deviceId: z, prev: before, next: { ...before, value: 5 }, actor: 'gerät' as const, depth: 0, at: new Date(2026, 11, 3, 9, 0).toISOString() };
    const { bridge } = { bridge: new DeviceValueBridge(dev, meters, null, 'simulation') };
    expect(await bridge.handle(ev)).toBeNull();
    expect((await dev.history(z))[0]).toMatchObject({ kind: 'fehler', message: expect.stringContaining('nicht übernommen') });
    expect((await meters.readings(m))).toHaveLength(2);
  });

  it('Sensor mit Raum schreibt höchstens alle 30 Minuten ins Raumklima; Befehle zählen nicht', async () => {
    const { dev, climate, handled, bad } = await setup();
    const s = await dev.create({ kind: 'sensor', name: 'Klimasensor Bad' });
    await expect(dev.setValueTargets(s, { recordClimate: true })).rejects.toThrow(/Raum/);
    const v = (await dev.device(s)).version;
    await dev.update(s, { name: 'Klimasensor Bad', roomId: bad }, v);
    await dev.setValueTargets(s, { recordClimate: true });
    const t0 = new Date(2026, 11, 9, 10, 0);
    for (let i = 0; i < 6; i++) await dev.tick(10, new Date(t0.getTime() + i * 10 * 60_000), () => 0.5);
    const rs = await climate.readings(bad);
    expect(rs).toHaveLength(2); // 10:00 und 10:30
    expect(rs.every((r) => r.source === 'simuliert')).toBe(true);
    expect(handled.filter((h) => h === 'raumklima')).toHaveLength(2);
    // Licht schalten erzeugt keinen Messwert
    const l = await dev.create({ kind: 'licht' });
    await dev.execute(l, { name: 'ein' });
    expect(handled.at(-1)).toBeNull();
  });

  it('Produktivraum: Home-Assistant-Werte mit Herkunft „gerät“, nie simuliert', async () => {
    const { db, dev, meters, res } = await setup('produktiv');
    const m = await meters.createMeter({ kind: 'strom', label: 'Hauptzähler', residenceId: res });
    await dev.applyHaSnapshot([{ entity_id: 'sensor.strom', state: '12345600', attributes: { friendly_name: 'Strom', device_class: 'energy', state_class: 'total_increasing', unit_of_measurement: 'Wh' } }]);
    const [z] = await dev.list();
    await dev.setValueTargets(z!.id, { meterId: m });
    await dev.applyHaState({ entity_id: 'sensor.strom', state: '12346100', attributes: { device_class: 'energy', state_class: 'total_increasing', unit_of_measurement: 'Wh' } }, new Date());
    const [r] = await meters.readings(m);
    expect(r).toMatchObject({ source: 'gerät', value: '12346.1' });
    const sim = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM meter_reading WHERE is_simulated = 1');
    expect(sim[0]?.n).toBe(0);
  });
});
