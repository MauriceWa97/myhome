import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Tasks } from '../src/core/tasks';
import { Inventory } from '../src/modules/inventory/inventory';
import { Movein, MoveError, MOVE_CHECKLIST, normalizeReading } from '../src/modules/movein/movein';
import { Emergency, EmergencyError, DEFAULT_ENTRIES, telHref } from '../src/modules/emergency/emergency';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const tasks = new Tasks(db, store);
  const inv = new Inventory(db, store, null);
  const alt = await inv.createResidence({ name: 'Altbau Test' });
  const neu = await inv.createResidence({ name: 'Neue Testwohnung' });
  const bad = await inv.createRoom(neu, { name: 'Bad' });
  const mov = new Movein(db, store, tasks);
  return { db, store, tasks, inv, mov, alt, neu, bad };
}

describe('Einzugsplanung', () => {
  it('Zählerstände werden als Dezimaltext normalisiert', () => {
    expect(normalizeReading('12345,6')).toBe('12345.6');
    expect(normalizeReading(' 1.234,5 ')).toBe('1234.5');
    expect(normalizeReading('0815')).toBe('0815');
    expect(() => normalizeReading('12,34567')).toThrow(MoveError);
    expect(() => normalizeReading('abc')).toThrow(MoveError);
  });

  it('Umzug legt Checkliste relativ zum Umzugstag an und verschiebt offene Punkte', async () => {
    const { db, mov, tasks, alt, neu } = await setup();
    expect((await schemaVersions(db))['home.movein']).toBe(1);
    const id = await mov.createProject({ title: 'Umzug Test', moveDate: '2027-03-01', fromResidenceId: alt, toResidenceId: neu }, { today: TODAY });
    let list = await mov.checklist(id);
    expect(list).toHaveLength(MOVE_CHECKLIST.length);
    // −90 Tage läge vor heute → auf heute gelegt
    expect(list.find((t) => t.title === 'Alte Wohnung kündigen')!.due_date).toBe(TODAY);
    expect(list.find((t) => t.title === 'Beim Bürgeramt anmelden')!.due_date).toBe('2027-03-15');
    const p = await mov.project(id);
    expect(p).toMatchObject({ toName: 'Neue Testwohnung', fromName: 'Altbau Test', status: 'planung' });
    // ein Punkt erledigt, dann Umzugstag +7
    const nachsende = list.find((t) => t.title === 'Nachsendeauftrag einrichten')!;
    await tasks.complete(nachsende.id, TODAY);
    await mov.updateProject(id, { title: 'Umzug Test', moveDate: '2027-03-08', fromResidenceId: alt, toResidenceId: neu }, p.version);
    list = await mov.checklist(id);
    expect(list.find((t) => t.title === 'Beim Bürgeramt anmelden')!.due_date).toBe('2027-03-22');
    expect(list.find((t) => t.id === nachsende.id)!.due_date).toBe('2027-01-30');
    // keine Dubletten beim erneuten Anlegen
    expect(await mov.addChecklist(id, TODAY)).toBe(0);
    // Löschen entfernt offene Punkte, erledigte bleiben
    await mov.deleteProject(id);
    const [cnt] = await db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM task WHERE source_module = 'home.movein' AND deleted_at IS NULL`);
    expect(cnt!.n).toBe(1);
    await expect(mov.createProject({ title: 'X', moveDate: '01.03.2027' })).rejects.toThrow(MoveError);
  });

  it('Übergabeprotokoll mit Zählern, Schäden und Verbrauch zwischen Ein- und Auszug', async () => {
    const { mov, neu, bad } = await setup();
    const ein = await mov.createHandover({ residenceId: neu, kind: 'einzug', date: '2027-03-01', keys: '2 Wohnung, 1 Keller' });
    await mov.addMeter(ein, { kind: 'strom', meterNo: 'S-1', reading: '1000,5' });
    await mov.addMeter(ein, { kind: 'wasser-kalt', reading: '12,345' });
    const dmg = await mov.addDamage(ein, { roomId: bad, description: 'Fliese gesprungen' });
    expect((await mov.meters(ein)).map((m) => [m.kind, m.reading, m.unit, m.origin])).toEqual([['strom', '1000.5', 'kWh', 'manuell'], ['wasser-kalt', '12.345', 'm³', 'manuell']]);
    expect((await mov.damages(ein))[0]).toMatchObject({ roomName: 'Bad', responsible: 'vorhanden', fixed: 0 });
    await mov.setDamageFixed(dmg, true);
    expect((await mov.damages(ein))[0]!.fixed).toBe(1);
    expect(await mov.consumption(neu)).toEqual([]);
    const aus = await mov.createHandover({ residenceId: neu, kind: 'auszug', date: '2029-02-28' });
    await mov.addMeter(aus, { kind: 'strom', meterNo: 'S-1', reading: '4210,25' });
    await mov.addMeter(aus, { kind: 'wasser-kalt', reading: '80' });
    const use = await mov.consumption(neu);
    expect(use.map((u) => [u.kind, u.used])).toEqual([['strom', '3209.75'], ['wasser-kalt', '67.655']]);
    await expect(mov.addDamage(ein, { description: '  ' })).rejects.toThrow(MoveError);
    await mov.deleteHandover(ein);
    expect(await mov.meters(ein)).toEqual([]);
    expect((await mov.handovers()).map((h) => h.kind)).toEqual(['auszug']);
  });
});

describe('Notfallzentrale', () => {
  it('legt Vorschläge einmalig an und prüft Telefonnummern', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const emg = new Emergency(db, store);
    expect((await schemaVersions(db))['home.emergency']).toBe(1);
    expect(await emg.seedDefaults()).toBe(DEFAULT_ENTRIES.length);
    expect(await emg.seedDefaults()).toBe(0);
    let list = await emg.list();
    expect(list[0]).toMatchObject({ kind: 'kontakt', title: 'Feuerwehr und Rettungsdienst', phone: '112' });
    expect(list.map((e) => e.kind)).toEqual([...list.map((e) => e.kind)].sort((a, b) => ['kontakt', 'ort', 'info'].indexOf(a) - ['kontakt', 'ort', 'info'].indexOf(b)));
    const id = await emg.create({ kind: 'kontakt', title: 'Hausärztin Test', phone: '+49 30 1234-56' });
    expect(telHref('+49 30 1234-56')).toBe('tel:+4930123456');
    await expect(emg.create({ kind: 'kontakt', title: 'X', phone: 'ruf an' })).rejects.toThrow(EmergencyError);
    await emg.move(id, -1);
    list = (await emg.list()).filter((e) => e.kind === 'kontakt');
    expect(list.at(-2)!.id).toBe(id);
    // Alles gelöscht: keine erneuten Vorschläge
    for (const e of await emg.list()) await emg.delete(e.id);
    expect(await emg.seedDefaults()).toBe(0);
  });
});
