import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Inventory } from '../src/modules/inventory/inventory';
import { Climate, ClimateError, absHumidity, assess, comfortFor, dewPoint, parseTemp, surfaceTemp, targetAt, type ClimateReading } from '../src/modules/climate/climate';
import { evaluateNotices, openNotices } from '../src/core/notices';

async function setup(ds: 'produktiv' | 'simulation' = 'produktiv') {
  const db = await migratedDb();
  const store = new EntityStore(db, ds);
  const inv = new Inventory(db, store, null);
  const res = await inv.createResidence({ name: 'Testwohnung' });
  const bad = await inv.createRoom(res, { name: 'Bad' });
  const wohn = await inv.createRoom(res, { name: 'Wohnzimmer' });
  return { db, clm: new Climate(db, store), bad, wohn };
}
const r = (t: string | null, rh: number | null, co2: number | null = null): ClimateReading => ({ id: 'x', room_id: 'r', measured_at: '2026-12-09T10:00', temperature: t, humidity: rh, co2, source: 'manuell', note: null });

describe('Raumklima: Bauphysik', () => {
  it('Taupunkt und absolute Feuchte (Magnus)', () => {
    expect(dewPoint(20, 50)).toBeCloseTo(9.3, 1);
    expect(absHumidity(20, 50)).toBeCloseTo(8.6, 1);
    expect(absHumidity(0, 80)).toBeCloseTo(3.9, 1);
    expect(surfaceTemp(20, 0)).toBe(14);
    expect(parseTemp('21,5')).toBe('21.5');
    expect(parseTemp('-3')).toBe('-3');
    expect(parseTemp('')).toBeNull();
    expect(() => parseTemp('21,55')).toThrow(ClimateError);
    expect(comfortFor('Schlafzimmer')).toEqual({ min: 16, max: 19 });
  });

  it('Bewertung: feuchtes Bad bei kalter, trockener Außenluft → lüften, Schimmelrisiko hoch', () => {
    const a = assess(r('21', 72), r('0', 85), 12);
    expect(a).toMatchObject({ humidity: 'zu-feucht', mould: 'hoch', ventilate: 'ja', minutes: 5 });
    expect(a.ventilateReason).toContain('Außenluft ist trockener');
    expect(a.mouldReason).toContain('Abschätzung');
    // gutes Raumklima
    expect(assess(r('21', 45), r('5', 80), 12)).toMatchObject({ humidity: 'gut', mould: 'niedrig', ventilate: 'nein', minutes: null });
    // Sommer: Außenluft feuchter → Lüften entfeuchtet nicht
    const s = assess(r('22', 65), r('28', 70), 7);
    expect(s.ventilate).toBe('nein');
    expect(s.ventilateReason).toContain('nicht entfeuchten');
    // ohne Außenwert, nur grob
    expect(assess(r('20', 65), null, 3)).toMatchObject({ mould: 'erhöht', ventilate: 'ja', minutes: 10 });
    // CO₂
    expect(assess(r(null, null, 1600), null, 1)).toMatchObject({ co2: 'lüften', ventilate: 'ja', minutes: 5 });
  });

  it('Heizplan: Solltemperatur nach Wochentag und Uhrzeit', () => {
    const s = { base_temp: '17', periods: Climate.defaultPeriods('21') };
    expect(targetAt(s, '2026-12-09T07:00')).toBe('21'); // Mittwoch
    expect(targetAt(s, '2026-12-09T12:00')).toBe('17');
    expect(targetAt(s, '2026-12-12T12:00')).toBe('21'); // Samstag
    expect(targetAt(s, '2026-12-12T23:00')).toBe('17');
  });
});

describe('Raumklima: Messwerte und Heizpläne', () => {
  it('erfasst Werte mit Herkunft, Übersicht mit Sollwert und Bewertung', async () => {
    const { db, clm, bad, wohn } = await setup();
    expect((await schemaVersions(db))['energy.climate']).toBe(1);
    await clm.addReading({ roomId: null, at: '2026-12-09T09:30', temperature: '0', humidity: 85 });
    await clm.addReading({ roomId: bad, at: '2026-12-09T09:00', temperature: '21', humidity: 72, note: 'nach dem Duschen' });
    await clm.addReading({ roomId: wohn, at: '2026-12-09T09:00', temperature: '20,5', humidity: 45 });
    await clm.createSchedule({ roomId: wohn, name: 'Alltag', baseTemp: '17', periods: Climate.defaultPeriods('21') });
    const now = new Date('2026-12-09T10:00:00');
    const ov = await clm.overview(now);
    expect(ov.map((x) => x.roomName)).toEqual(['Außen', 'Bad', 'Wohnzimmer']);
    expect(ov[0]!.current).toBe(true);
    expect(ov[1]!.assessment).toMatchObject({ mould: 'hoch', ventilate: 'ja' });
    expect(ov[2]).toMatchObject({ target: { temp: '17', schedule: 'Alltag' }, comfort: { min: 19, max: 22 } });
    // veraltet → keine Bewertung
    expect((await clm.overview(new Date('2026-12-11T10:00:00')))[1]!.assessment).toBeNull();
    await expect(clm.addReading({ roomId: bad, at: '2026-12-09T09:00' })).rejects.toThrow('mindestens einen Wert');
    await expect(clm.addReading({ roomId: bad, at: '2026-12-09T09:00', temperature: '55' })).rejects.toThrow('unplausibel');
    await expect(clm.addReading({ roomId: bad, at: '2026-12-09T09:00', humidity: 101 })).rejects.toThrow('Luftfeuchte');
    await expect(clm.addReading({ roomId: bad, at: '2026-12-09T09:00', temperature: '20', source: 'simuliert' })).rejects.toThrow('Simulationsraum');
    expect((await clm.readings(bad)).map((x) => x.note)).toEqual(['nach dem Duschen']);
    // Hinweis
    await evaluateNotices(db, registry, {}, now);
    const titles = (await openNotices(db, new Set(registry.enabledIds()))).map((n) => n.title);
    expect(titles).toContain('Bad: Schimmelrisiko hoch');
  });

  it('Heizpläne: ein aktiver Plan je Raum, Prüfung der Zeiträume', async () => {
    const { clm, wohn } = await setup();
    const a = await clm.createSchedule({ roomId: wohn, name: 'Alltag', baseTemp: '17', periods: Climate.defaultPeriods('21') });
    const b = await clm.createSchedule({ roomId: wohn, name: 'Urlaub', baseTemp: '15', periods: [] });
    expect((await clm.schedules(wohn)).map((s) => [s.name, s.active])).toEqual([['Urlaub', 1], ['Alltag', 0]]);
    await clm.activate(a);
    expect((await clm.schedule(b)).active).toBe(0);
    await expect(clm.createSchedule({ roomId: wohn, name: 'X', baseTemp: '17', periods: [{ days: [1], from: '08:00', to: '07:00', temp: '20' }] })).rejects.toThrow('vor „bis“');
    await expect(clm.createSchedule({ roomId: wohn, name: 'X', baseTemp: '17', periods: [{ days: [1, 2], from: '06:00', to: '09:00', temp: '20' }, { days: [2], from: '08:00', to: '10:00', temp: '21' }] })).rejects.toThrow('überschneiden');
    await expect(clm.createSchedule({ roomId: wohn, name: 'X', baseTemp: '35', periods: [] })).rejects.toThrow('Absenktemperatur');
    await clm.updateSchedule(a, { name: 'Alltag', baseTemp: '16,5', periods: [{ days: [1, 2, 3, 4, 5, 6, 7], from: '07:00', to: '22:00', temp: '20,5' }] });
    expect(await clm.schedule(a)).toMatchObject({ base_temp: '16.5', periods: [{ temp: '20.5', days: [1, 2, 3, 4, 5, 6, 7] }] });
    await clm.deleteSchedule(b);
    expect((await clm.schedules()).length).toBe(1);
  });

  it('simuliert nur im Simulationsraum', async () => {
    const { db, clm, bad } = await setup('simulation');
    await clm.addReading({ roomId: bad, at: '2026-12-09T09:00', temperature: '20', source: 'simuliert' });
    expect((await db.query<{ is_simulated: number }>('SELECT is_simulated FROM clm_reading'))[0]!.is_simulated).toBe(1);
  });
});
