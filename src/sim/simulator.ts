import type { SqlDatabase } from '../core/db/types';
import type { EntityStore } from '../core/repo/entityStore';
import { Meters, MeterWarning, type MeterKind } from '../core/meters';
import { EnergyCosts } from '../core/energyCosts';
import { money } from '../core/money';
import { toText } from '../core/quantity';
import { Climate, localStamp } from '../modules/climate/climate';
import { Inventory } from '../modules/inventory/inventory';

/**
 * Simulator für den Simulationsraum (Phase 7.4, SIMULATIONSKONZEPT.md). Erzeugt mit festem Seed reproduzierbare
 * Wohnungen, Zähler mit Ablesungen, Tarife und Raumklima-Werte über die normalen Fach-APIs (Herkunft „simuliert“),
 * damit dieselben Plausibilitätsprüfungen greifen. Fehlerszenarien werden absichtlich eingespeist und es wird
 * protokolliert, ob die App sie abfängt. Im Produktivraum technisch nicht nutzbar.
 */

export class SimulatorError extends Error {}

export type Template = '1-zimmer' | '2-zimmer' | '3-zimmer';
export type Fault = 'sprung' | 'ruecksetzung' | 'unplausibel' | 'zukunft';
export interface Scenario { id: string; name: string; description: string; seed: number; template: Template; persons: number; meterDays: number; climateDays: number; faults: Fault[]; meterSwap: boolean }
export interface SimReport { scenario: string; residenceId: string; rooms: number; meters: number; meterReadings: number; climateReadings: number; tariffs: number; faults: { fault: Fault; caught: boolean; message: string }[] }

export const SCENARIOS: Scenario[] = [
  { id: 'standard', name: '2-Zimmer-Wohnung, ein Jahr', description: 'Zwei Personen, Strom, Kalt-/Warmwasser und Gas mit Wochenablesungen über ein Jahr, Raumklima der letzten 14 Tage, Wasserzähler-Tausch.', seed: 20261209, template: '2-zimmer', persons: 2, meterDays: 365, climateDays: 14, faults: [], meterSwap: true },
  { id: 'klein', name: '1-Zimmer-Wohnung, 3 Monate', description: 'Eine Person, kurzer Zeitraum: zeigt, wie Prognosen mit wenigen Ablesungen aussehen.', seed: 4711, template: '1-zimmer', persons: 1, meterDays: 90, climateDays: 7, faults: [], meterSwap: false },
  { id: 'fehler', name: 'Fehlerfälle', description: 'Wie „Standard“, zusätzlich Tippfehler (Sprung), zurückgesetzter Zähler, −40 °C im Wohnzimmer und Datum in der Zukunft. Der Bericht zeigt, ob MyHome sie abfängt.', seed: 666, template: '2-zimmer', persons: 2, meterDays: 120, climateDays: 3, faults: ['sprung', 'ruecksetzung', 'unplausibel', 'zukunft'], meterSwap: false },
];

const ROOMS: Record<Template, string[]> = {
  '1-zimmer': ['Wohn-/Schlafraum', 'Küche', 'Bad'],
  '2-zimmer': ['Wohnzimmer', 'Schlafzimmer', 'Küche', 'Bad'],
  '3-zimmer': ['Wohnzimmer', 'Schlafzimmer', 'Arbeitszimmer', 'Küche', 'Bad'],
};
/** Monatsmittel der Außentemperatur in Deutschland (gerundet, °C). */
const OUT_MEAN = [1, 2, 5, 9, 14, 17, 19, 19, 15, 10, 5, 2];

/** Kleiner, schneller PRNG (mulberry32) – reproduzierbar über den Seed. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => { const u = Math.max(next(), 1e-12), v = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  return { next, gauss };
}
const day = (d: Date) => localStamp(d).slice(0, 10);
/** Tausendstel aus einer Gleitkomma-Simulationsgröße (nur für erzeugte Testwerte, nie für Geld). */
const milli = (x: number) => BigInt(Math.max(0, Math.round(x * 1000)));

export function outsideTemp(d: Date, r: ReturnType<typeof rng>): number {
  const h = d.getHours() + d.getMinutes() / 60;
  return OUT_MEAN[d.getMonth()]! + 4 * Math.sin(((h - 9) / 24) * 2 * Math.PI) + r.gauss() * 1.2;
}

export class Simulator {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore) {
    if (store.dataspace !== 'simulation') throw new SimulatorError('Der Simulator läuft nur im Simulationsraum');
  }

  /** Entfernt alle Daten, die der Simulator anlegt (nur im Simulationsraum, endgültig). */
  async clear(): Promise<void> {
    const tables = ['meter_reading', 'tariff', 'meter', 'clm_reading', 'clm_schedule', 'room', 'residence'];
    await this.db.batch([
      ...tables.map((t) => ({ sql: `DELETE FROM search_index WHERE entity_type = ? AND entity_id IN (SELECT id FROM ${t} WHERE is_simulated = 1)`, params: [t] })),
      ...tables.map((t) => ({ sql: `DELETE FROM ${t} WHERE is_simulated = 1`, params: [] })),
    ]);
  }

  async run(scenarioId: string, now: Date): Promise<SimReport> {
    const sc = SCENARIOS.find((s) => s.id === scenarioId);
    if (!sc) throw new SimulatorError('Szenario unbekannt');
    const r = rng(sc.seed);
    const inv = new Inventory(this.db, this.store, null);
    const meters = new Meters(this.db, this.store);
    const costs = new EnergyCosts(this.db, this.store, meters);
    const climate = new Climate(this.db, this.store);
    const report: SimReport = { scenario: sc.name, residenceId: '', rooms: 0, meters: 0, meterReadings: 0, climateReadings: 0, tariffs: 0, faults: [] };

    const res = await inv.createResidence({ name: `Simulation: ${sc.name}`, current: true });
    report.residenceId = res;
    const rooms: { id: string; name: string }[] = [];
    for (const name of ROOMS[sc.template]) rooms.push({ id: await inv.createRoom(res, { name }), name });
    report.rooms = rooms.length;

    // ---------- Zähler ----------
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - sc.meterDays);
    const kinds: { kind: MeterKind; start: number; perDay: (d: Date) => number; price: string; base: number; advance: number | null }[] = [
      { kind: 'strom', start: 23_456, perDay: (d) => 2.4 * sc.persons + 1.1 + (d.getDay() % 3 === 0 ? 1 : 0) + (d.getMonth() < 2 || d.getMonth() > 9 ? 0.8 : 0) + r.gauss() * 0.4, price: '0.3241', base: 15_000, advance: 3_000 + 2_500 * sc.persons },
      { kind: 'wasser_kalt', start: 345.678, perDay: () => 0.085 * sc.persons + r.gauss() * 0.01, price: '4.85', base: 0, advance: null },
      { kind: 'wasser_warm', start: 123.456, perDay: () => 0.035 * sc.persons + r.gauss() * 0.005, price: '9.5', base: 0, advance: null },
      { kind: 'gas', start: 7_890, perDay: (d) => Math.max(0.2, (17 - OUT_MEAN[d.getMonth()]!) * 0.35) * (sc.template === '1-zimmer' ? 0.6 : 1) + r.gauss() * 0.15, price: '0.1189', base: 18_000, advance: 9_000 },
    ];
    for (const k of kinds) {
      const id = await meters.createMeter({ kind: k.kind, meterNo: `SIM-${k.kind.toUpperCase()}-${sc.seed % 1000}`, residenceId: res, installedOn: day(start), conversion: k.kind === 'gas' ? '10.3' : null });
      report.meters++;
      let value = k.start, meterId = id;
      for (let i = 0; i <= sc.meterDays; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        if (i > 0) value += Math.max(0, k.perDay(d));
        // Wochenablesung plus heute; bei Fehlerfällen bleibt heute frei, damit der Tippfehler nicht zugleich in der Zukunft liegt.
        if (i % 7 !== 0 && !(i === sc.meterDays && !sc.faults.length)) continue;
        // Wasserzähler-Tausch nach Eichfrist zur Jahresmitte
        if (sc.meterSwap && k.kind === 'wasser_kalt' && i === Math.floor(sc.meterDays / 2 / 7) * 7) {
          meterId = await meters.replaceMeter(meterId, { date: day(d), finalValue: toText(milli(value)), meterNo: 'SIM-WASSER-NEU', startValue: '0.012', source: 'simuliert' });
          value = 0.012; report.meters++; report.meterReadings += 2;
          continue;
        }
        await meters.addReading(meterId, { date: day(d), value: toText(milli(value)), source: 'simuliert', confirm: true });
        report.meterReadings++;
      }
      await costs.createTariff({ kind: k.kind, residenceId: res, provider: 'Simulationswerke', validFrom: day(start), unitPrice: k.price, baseYear: money(BigInt(k.base)), advance: k.advance != null ? money(BigInt(k.advance)) : null });
      report.tariffs++;
    }

    // ---------- Raumklima ----------
    let temps: number[] = rooms.map((x) => (/bad/i.test(x.name) ? 22 : /schlaf/i.test(x.name) ? 18 : 20.5));
    const base = rooms.map(() => 48);
    const humid = rooms.map(() => 48);
    for (let h = sc.climateDays * 24; h >= 0; h -= 1) {
      const t = new Date(now.getTime() - h * 3_600_000);
      t.setMinutes(0, 0, 0);
      const hour = t.getHours();
      const out = outsideTemp(t, r);
      const heating = out < 15;
      temps = temps.map((T, i) => {
        const name = rooms[i]!.name;
        const target = !heating ? out + 4 : /bad/i.test(name) ? (hour >= 6 && hour < 9 ? 23 : 20) : /schlaf/i.test(name) ? 17.5 : hour >= 6 && hour < 23 ? 21 : 17;
        return T + 0.35 * (target - T) + 0.04 * (out - T) + r.gauss() * 0.15;
      });
      rooms.forEach((x, i) => {
        let rh = humid[i]! + 0.3 * (base[i]! - humid[i]!) + r.gauss();
        if (/bad/i.test(x.name) && hour === 7) rh += 28; // Duschen
        if (/küche/i.test(x.name) && hour === 18) rh += 14; // Kochen
        if (hour === 8 || hour === 19) rh -= 9; // Stoßlüften
        humid[i] = Math.min(95, Math.max(25, rh));
      });
      if (h % 3 !== 0) continue;
      const at = localStamp(t);
      await climate.addReading({ roomId: null, at, temperature: out.toFixed(1), humidity: Math.round(Math.min(98, Math.max(40, 82 - (out - OUT_MEAN[t.getMonth()]!) * 3 + r.gauss() * 3))), source: 'simuliert' });
      report.climateReadings++;
      for (let i = 0; i < rooms.length; i++) {
        await climate.addReading({ roomId: rooms[i]!.id, at, temperature: temps[i]!.toFixed(1), humidity: Math.round(humid[i]!), co2: /wohn|schlaf|arbeit/i.test(rooms[i]!.name) ? Math.round(650 + (hour >= 22 || hour < 7 ? 700 : 250) + r.next() * 300) : null, source: 'simuliert' });
        report.climateReadings++;
      }
    }
    const living = rooms.find((x) => /wohn/i.test(x.name)) ?? rooms[0]!;
    await climate.createSchedule({ roomId: living.id, name: 'Alltag (Simulation)', baseTemp: '17', periods: Climate.defaultPeriods('21') });

    // ---------- Fehlerfälle ----------
    const strom = (await meters.meters({ kinds: ['strom'], residenceId: res }))[0]!;
    const last = strom.last!;
    const lastV = Number(last.value);
    const nextDay = (n: number) => day(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
    const attempt = async (fault: Fault, fn: () => Promise<unknown>) => {
      try { await fn(); report.faults.push({ fault, caught: false, message: 'Nicht abgefangen: Wert wurde gespeichert.' }); }
      catch (e) { report.faults.push({ fault, caught: true, message: e instanceof MeterWarning ? `Warnung: ${e.message}` : (e as Error).message }); }
    };
    for (const f of sc.faults) {
      if (f === 'sprung') await attempt(f, () => meters.addReading(strom.id, { date: nextDay(0), value: String(Math.round(lastV * 10)), source: 'simuliert', today: day(now) }));
      if (f === 'ruecksetzung') await attempt(f, () => meters.addReading(strom.id, { date: nextDay(0), value: '12', source: 'simuliert', today: day(now) }));
      if (f === 'unplausibel') await attempt(f, () => climate.addReading({ roomId: living.id, at: localStamp(now), temperature: '-40', humidity: 50, source: 'simuliert' }));
      if (f === 'zukunft') await attempt(f, () => meters.addReading(strom.id, { date: nextDay(30), value: String(Math.round(lastV + 300)), source: 'simuliert', today: day(now) }));
    }
    return report;
  }
}
