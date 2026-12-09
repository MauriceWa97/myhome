import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Meters } from '../src/core/meters';
import { EnergyCosts } from '../src/core/energyCosts';
import { Climate } from '../src/modules/climate/climate';
import { Simulator, SimulatorError, rng } from '../src/sim/simulator';

const NOW = new Date('2026-12-09T12:00:00');

async function simDb() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'simulation');
  return { db, store, sim: new Simulator(db, store) };
}
/** Alle Tabellen mit Spalte is_simulated. */
async function simulatedRows(db: Awaited<ReturnType<typeof migratedDb>>) {
  const tables = await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE '%is_simulated%'");
  let n = 0;
  for (const t of tables) n += (await db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t.name} WHERE is_simulated = 1`))[0]!.n;
  return { tables: tables.length, n };
}

describe('Simulator', () => {
  it('läuft nur im Simulationsraum; der Produktivraum bleibt frei von Simulationsdaten', async () => {
    const prod = await migratedDb();
    expect(() => new Simulator(prod, new EntityStore(prod, 'produktiv'))).toThrow(SimulatorError);
    const { db, sim } = await simDb();
    await sim.run('klein', NOW);
    const p = await simulatedRows(prod);
    expect(p.tables).toBeGreaterThan(40);
    expect(p.n).toBe(0);
    expect((await simulatedRows(db)).n).toBeGreaterThan(100);
    // alle Messwerte tragen die Herkunft „simuliert“
    expect(await db.query("SELECT DISTINCT source FROM meter_reading")).toEqual([{ source: 'simuliert' }]);
    expect(await db.query("SELECT DISTINCT source FROM clm_reading")).toEqual([{ source: 'simuliert' }]);
  });

  it('ist mit festem Seed reproduzierbar und liefert plausible Verbräuche, Prognose und Raumklima', async () => {
    const a = await simDb(), b = await simDb();
    const ra = await a.sim.run('standard', NOW);
    const rb = await b.sim.run('standard', NOW);
    expect({ ...ra, residenceId: '' }).toEqual({ ...rb, residenceId: '' });
    expect(ra).toMatchObject({ rooms: 4, meters: 5, tariffs: 4, faults: [] });
    const values = async (db: typeof a.db) => db.query<{ value: string }>('SELECT value FROM meter_reading ORDER BY date, value');
    expect(await values(a.db)).toEqual(await values(b.db));
    const m = new Meters(a.db, a.store);
    const strom = (await m.meters({ kinds: ['strom'] }))[0]!;
    const perDay = Number(strom.perDay);
    expect(perDay).toBeGreaterThan(5);
    expect(perDay).toBeLessThan(9);
    // Wasserzähler-Tausch: Verbrauch läuft durch
    const wasser = (await m.meters({ kinds: ['wasser_kalt'] }))[0]!;
    expect(wasser.meter_no).toBe('SIM-WASSER-NEU');
    expect((await m.chain(wasser.id)).length).toBe(2);
    const year = await m.consumption(wasser.id, '2025-12-16', '2026-12-09');
    expect(Number(year!.quantity)).toBeGreaterThan(50);
    expect(Number(year!.quantity)).toBeLessThan(75);
    const f = await new EnergyCosts(a.db, a.store, m).forecast(strom.id, '2026-12-09');
    expect(f!.projectedCost.minor).toBeGreaterThan(50_000n);
    const ov = await new Climate(a.db, a.store).overview(NOW);
    expect(ov.length).toBe(5);
    expect(ov.slice(1).every((r) => r.current && r.assessment)).toBe(true);
    expect(ov.find((r) => r.roomName === 'Wohnzimmer')!.target).toMatchObject({ schedule: 'Alltag (Simulation)' });
  });

  it('Fehlerfälle werden von den Plausibilitätsprüfungen abgefangen; Leeren entfernt alles', async () => {
    const { db, sim } = await simDb();
    const r = await sim.run('fehler', NOW);
    expect(r.faults.map((f) => [f.fault, f.caught])).toEqual([['sprung', true], ['ruecksetzung', true], ['unplausibel', true], ['zukunft', true]]);
    expect(r.faults[0]!.message).toBe('Warnung: Der Verbrauch seit der letzten Ablesung ist mehr als dreimal so hoch wie sonst. Tippfehler?');
    expect(r.faults[1]!.message).toContain('nicht kleiner');
    expect(r.faults[2]!.message).toContain('unplausibel');
    await sim.clear();
    expect((await simulatedRows(db)).n).toBe(0);
    expect((await db.query<{ n: number }>("SELECT COUNT(*) AS n FROM search_index WHERE entity_type IN ('meter', 'room', 'residence')"))[0]!.n).toBe(0);
  });

  it('PRNG ist deterministisch', () => {
    const a = rng(1), b = rng(1);
    expect([a.next(), a.next(), a.gauss()]).toEqual([b.next(), b.next(), b.gauss()]);
  });
});
