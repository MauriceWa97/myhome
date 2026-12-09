import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Waste, WasteError } from '../src/modules/waste/waste';
import { guessType, parseIcsEvents } from '../src/modules/waste/ics';
import { Calendar } from '../src/modules/calendar/calendar';
import { evaluateNotices, openNotices } from '../src/core/notices';
import { schemaVersions } from '../src/core/db/migrations';

const TODAY = '2026-12-09';
const ICS = readFileSync(new URL('./fixtures/abfuhr-beispiel.ics', import.meta.url), 'utf8');

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  return { db, store, waste: new Waste(db, store) };
}

describe('Abfallkalender', () => {
  it('ICS lesen: Faltung, Escapes, Datum mit Uhrzeit, ohne Datum ignoriert; Zuordnung', () => {
    const ev = parseIcsEvents(ICS);
    expect(ev).toHaveLength(6);
    expect(ev.find((e) => e.uid?.startsWith('papier'))).toMatchObject({ date: '2026-12-18', summary: 'Papiertonne, blau' });
    expect(ev.find((e) => e.uid?.startsWith('gelb'))!.summary).toBe('Gelber Sack /Wertstoffe');
    expect(guessType('Papiertonne, blau')).toEqual({ name: 'Papier', color: 'blau' });
    expect(guessType('Gelber Sack')).toEqual({ name: 'Gelbe Tonne', color: 'gelb' });
    expect(guessType('Weihnachtsbaumabfuhr').name).toBe('Weihnachtsbäume');
    expect(guessType('Irgendwas').name).toBe('Irgendwas');
    expect(parseIcsEvents('kein Kalender')).toEqual([]);
  });

  it('Rhythmus, Ausfall, Verschieben, Einzeltermin', async () => {
    const { db, waste } = await setup();
    expect((await schemaVersions(db))['org.waste']).toBe(1);
    await expect(waste.createType({ name: 'X', ruleStart: TODAY })).rejects.toThrow(WasteError);
    await expect(waste.createType({ name: 'X', ruleStart: TODAY, ruleWeeks: 0 })).rejects.toThrow(WasteError);
    const rest = await waste.createType({ name: 'Restmüll', color: 'grau', ruleStart: '2026-11-03', ruleWeeks: 2, ruleUntil: '2027-01-31' });
    let list = await waste.pickups('2026-12-01', '2026-12-31');
    expect(list.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-15', '2026-12-29']);
    await waste.move(list[2]!, '2026-12-30');
    list = await waste.pickups('2026-12-01', '2026-12-31');
    expect(list.map((p) => `${p.date}:${p.origin}`)).toEqual(['2026-12-01:regel', '2026-12-15:regel', '2026-12-30:manuell']);
    await waste.cancel(list[1]!);
    expect((await waste.pickups('2026-12-01', '2026-12-31')).map((p) => p.date)).toEqual(['2026-12-01', '2026-12-30']);
    expect((await waste.pickups('2027-02-01', '2027-02-28'))).toEqual([]); // nach „bis“
    await waste.addPickup(rest, '2027-02-10', 'Sonderleerung');
    expect((await waste.pickups('2027-02-01', '2027-02-28'))[0]).toMatchObject({ origin: 'manuell', note: 'Sonderleerung' });
    // Einzeltermin entfällt -> weg
    await waste.cancel((await waste.pickups('2026-12-30', '2026-12-30'))[0]!);
    expect(await waste.pickups('2026-12-30', '2026-12-30')).toEqual([]);
  });

  it('Import: neue Arten, nur künftige Termine, erneuter Import ersetzt, Doppelte mit Rhythmus zählen einmal', async () => {
    const { waste } = await setup();
    const rest = await waste.createType({ name: 'Restmüll', ruleStart: '2026-12-01', ruleWeeks: 2 });
    const pv = waste.previewImport(ICS, TODAY);
    expect(pv.events.map((e) => e.date)).not.toContain('2026-12-01');
    const map: Record<string, string | { name: string; color: string } | null> = {};
    for (const g of pv.groups) map[g.summary] = g.summary === 'Restmüll' ? rest : g.summary.startsWith('Weihnacht') ? null : g.guess;
    const r = await waste.importIcs(ICS, map, TODAY);
    expect(r).toEqual({ imported: 4, removed: 0, createdTypes: 2 });
    const names = (await waste.types()).map((t) => t.name);
    expect(names).toEqual(['Gelbe Tonne', 'Papier', 'Restmüll']);
    const dec = await waste.pickups(TODAY, '2026-12-31');
    expect(dec.filter((p) => p.typeName === 'Restmüll').map((p) => p.date)).toEqual(['2026-12-15', '2026-12-29', '2026-12-30']);
    const again = await waste.importIcs(ICS, map, TODAY);
    expect(again).toEqual({ imported: 4, removed: 4, createdTypes: 0 });
    // 15.12. liegt auch im Rhythmus und erscheint nur einmal (als Rhythmus-Termin)
    expect((await waste.pickups(TODAY, '2027-12-31')).filter((p) => p.origin === 'import')).toHaveLength(3);
  });

  it('Hinweis am Vortag, Kalender, Kalenderdatei mit Vorabend-Erinnerung', async () => {
    const { db, store, waste } = await setup();
    await waste.createType({ name: 'Bio', color: 'braun', ruleStart: '2026-12-10', ruleWeeks: 1 });
    await waste.createType({ name: 'Glas', ruleStart: '2026-12-10', ruleWeeks: 4, remind: false });
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T12:00:00'));
    const n = (await openNotices(db, new Set(registry.enabledIds()))).filter((x) => x.rule_id === 'waste.morgen');
    expect(n.map((x) => x.title)).toEqual(['Morgen Abfuhr: Bio']);
    const cal = new Calendar(db, store, { tasks: null, ledger: null, orders: null, waste, activeModules: new Set(['org.waste']) });
    expect((await cal.entries('2026-12-10', '2026-12-10', TODAY)).map((e) => `${e.kind}:${e.title}`)).toEqual(['abfuhr:Bio', 'abfuhr:Glas']);
    const { ics, count } = await waste.pickupsIcs(TODAY, '2026-12-31', new Date('2026-12-09T10:00:00Z'));
    expect(count).toBe(4 + 1);
    expect(ics).toContain('SUMMARY:Abfuhr: Bio');
    expect(ics.match(/TRIGGER:-PT5H/g)).toHaveLength(4);
  });
});
