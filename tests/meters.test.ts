import { describe, expect, it } from 'vitest';
import { memoryDb, migratedDb, registry } from './helpers';
import { migrate, schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Meters, MeterError, MeterWarning } from '../src/core/meters';
import { evaluateNotices, openNotices } from '../src/core/notices';

const TODAY = '2026-12-09';

async function setup(ds: 'produktiv' | 'simulation' = 'produktiv') {
  const db = await migratedDb();
  const store = new EntityStore(db, ds);
  return { db, store, m: new Meters(db, store) };
}

describe('Kernschema Version 3 (Zähler)', () => {
  it('migriert von Version 2 ohne Datenverlust', async () => {
    const db = await memoryDb();
    const sets = registry.migrationSets();
    await migrate(db, sets.map((s) => (s.module === 'core' ? { ...s, migrations: s.migrations.filter((x) => x.version <= 2) } : s)));
    expect((await schemaVersions(db)).core).toBe(2);
    const id = await new EntityStore(db, 'produktiv').create('item', { name: 'Regal' });
    await migrate(db, sets);
    expect((await schemaVersions(db)).core).toBe(4);
    expect((await db.query<{ name: string }>('SELECT name FROM item WHERE id = ?', [id]))[0]!.name).toBe('Regal');
    expect(await db.query('SELECT * FROM meter')).toEqual([]);
  });
});

describe('Zähler und Zählerstände', () => {
  it('Ablesungen mit Herkunft, Verbrauch verteilt, Monatswerte, Ø je Tag', async () => {
    const { m } = await setup();
    const id = await m.createMeter({ kind: 'strom', meterNo: '1EBZ0100', installedOn: '2026-01-01' });
    let v = await m.meter(id);
    expect(v).toMatchObject({ label: 'Strom', unit: 'kWh', last: null, perDay: null });
    await m.addReading(id, { date: '2026-01-01', value: '10000' });
    await m.addReading(id, { date: '2026-01-31', value: '10240,5' });
    await m.addReading(id, { date: '2026-03-01', value: '10480,5' });
    v = await m.meter(id);
    expect(v.last).toMatchObject({ date: '2026-03-01', value: '10480.5', source: 'manuell', reading_kind: 'ablesung' });
    expect(v.readings).toBe(3);
    // Januar: 01.01. bis 01.02. – 01.02. liegt einen Tag nach der Ablesung vom 31.01. (240 kWh / 29 Tage bis 01.03.)
    const jan = await m.consumption(id, '2026-01-01', '2026-02-01');
    expect(jan).toMatchObject({ quantity: '248.776', estimated: true });
    expect(await m.consumption(id, '2026-01-01', '2026-01-31')).toEqual({ from: '2026-01-01', to: '2026-01-31', quantity: '240.5', estimated: false });
    expect(await m.consumption(id, '2025-12-01', '2026-01-31')).toBeNull();
    const months = await m.monthly(id, '2026-03', 4);
    expect(months.map((x) => x.month)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03']);
    expect(months.map((x) => x.quantity)).toEqual([null, '248.776', '231.724', null]);
    expect(v.perDay).toBe('8.144'); // 480,5 kWh / 59 Tage
  });

  it('Plausibilität: Rückgang und Doppelte sind Fehler, Sprung und Zukunft brauchen Bestätigung', async () => {
    const { m } = await setup();
    const id = await m.createMeter({ kind: 'strom', installedOn: '2026-09-01' });
    await m.addReading(id, { date: '2026-09-01', value: '100' });
    await m.addReading(id, { date: '2026-10-01', value: '400' });
    await m.addReading(id, { date: '2026-11-01', value: '710' });
    await expect(m.addReading(id, { date: '2026-12-01', value: '700' })).rejects.toThrow('nicht kleiner');
    await expect(m.addReading(id, { date: '2026-10-15', value: '800' })).rejects.toThrow('nicht kleiner');
    await expect(m.addReading(id, { date: '2026-11-01', value: '720' })).rejects.toThrow('schon einen Zählerstand');
    await expect(m.addReading(id, { date: '2026-08-01', value: '50' })).rejects.toThrow('Einbauzeit');
    await expect(m.addReading(id, { date: '2026-11-05', value: 'abc' })).rejects.toThrow();
    const jump = m.addReading(id, { date: '2026-12-01', value: '2500' });
    await expect(jump).rejects.toBeInstanceOf(MeterWarning);
    await expect(jump).rejects.toThrow('dreimal');
    await expect(m.addReading(id, { date: '2026-12-20', value: '1000', today: TODAY })).rejects.toThrow('Zukunft');
    await m.addReading(id, { date: '2026-12-01', value: '2500', confirm: true, note: 'Heizlüfter' });
    expect((await m.readings(id)).at(-1)).toMatchObject({ value: '2500', note: 'Heizlüfter' });
    // Korrektur
    const last = (await m.readings(id)).at(-1)!;
    await m.updateReading(last.id, { date: '2026-12-01', value: '1010' });
    expect((await m.readings(id)).at(-1)!.value).toBe('1010');
    await m.deleteReading(last.id);
    expect((await m.readings(id)).length).toBe(3);
    // Stillstand beim Wasser
    const w = await m.createMeter({ kind: 'wasser_kalt' });
    await m.addReading(w, { date: '2026-09-01', value: '12,345' });
    await expect(m.addReading(w, { date: '2026-11-01', value: '12,345' })).rejects.toThrow('still');
    expect((await m.meter(w)).unit).toBe('m³');
  });

  it('Zählerwechsel: Verbrauch läuft über beide Zähler weiter', async () => {
    const { m } = await setup();
    const alt = await m.createMeter({ kind: 'wasser_warm', meterNo: 'W-1' });
    await m.addReading(alt, { date: '2026-01-01', value: '50' });
    const neu = await m.replaceMeter(alt, { date: '2026-02-01', finalValue: '53,1', meterNo: 'W-2', startValue: '0,02' });
    await m.addReading(neu, { date: '2026-03-01', value: '2,52' });
    expect((await m.meters({ kinds: ['wasser_warm'] })).map((x) => x.meter_no)).toEqual(['W-2']);
    const all = await m.meters({ kinds: ['wasser_warm'], includeRemoved: true });
    expect(all.map((x) => [x.meter_no, x.removed_on, x.successorId])).toEqual([['W-2', null, null], ['W-1', '2026-02-01', neu]]);
    expect((await m.chain(neu)).map((x) => x.meter_no)).toEqual(['W-1', 'W-2']);
    expect((await m.consumption(alt, '2026-01-01', '2026-03-01'))!.quantity).toBe('5.6');
    expect((await m.monthly(neu, '2026-02', 2)).map((x) => x.quantity)).toEqual(['3.1', '2.5']);
    expect((await m.readings(neu))[0]).toMatchObject({ reading_kind: 'einbau', value: '0.02' });
    await expect(m.addReading(alt, { date: '2026-02-10', value: '60' })).rejects.toThrow('Einbauzeit');
    await expect(m.replaceMeter(alt, { date: '2026-03-01', finalValue: '1', startValue: '0' })).rejects.toThrow('schon ausgebaut');
    await expect(m.updateMeter(neu, { kind: 'strom' })).rejects.toThrow('lässt sich nicht ändern');
    await m.deleteMeter(neu);
    expect(await m.meters({ kinds: ['wasser_warm'] })).toEqual([]);
  });

  it('Herkunft „simuliert“ nur im Simulationsraum; Gas mit Umrechnung', async () => {
    const { m } = await setup();
    const g = await m.createMeter({ kind: 'gas', conversion: '10,2' });
    expect((await m.meter(g)).conversion).toBe('10.2');
    await expect(m.addReading(g, { date: TODAY, value: '1', source: 'simuliert' })).rejects.toThrow(MeterError);
    await m.addReading(g, { date: TODAY, value: '1', source: 'gerät' });
    await expect(m.createMeter({ kind: 'gas', conversion: '0' })).rejects.toThrow('größer als 0');
    const sim = await setup('simulation');
    const s = await sim.m.createMeter({ kind: 'strom' });
    await sim.m.addReading(s, { date: TODAY, value: '5', source: 'simuliert' });
    expect((await sim.db.query<{ is_simulated: number; source: string }>('SELECT is_simulated, source FROM meter_reading'))[0]).toEqual({ is_simulated: 1, source: 'simuliert' });
  });

  it('Hinweis „Zählerstand ablesen“ nach 31 Tagen', async () => {
    const { db, m } = await setup();
    const id = await m.createMeter({ kind: 'strom' });
    await m.addReading(id, { date: '2026-11-01', value: '100' });
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T10:00:00'));
    const n = await openNotices(db, new Set(registry.enabledIds()));
    expect(n.map((x) => x.title)).toContain('Strom: Zählerstand ablesen');
  });
});
