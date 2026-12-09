import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Pantry } from '../src/modules/pantry/pantry';
import { Laundry, LaundryError, programSummary, runsLeft } from '../src/modules/laundry/laundry';

const TODAY = '2026-12-09';
const AT = new Date('2026-12-09T09:00:00Z');

async function setup(withPantry = true) {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const pantry = new Pantry(db, store);
  const lau = new Laundry(db, store, withPantry ? pantry : null);
  return { db, store, pantry, lau };
}

describe('Wäsche', () => {
  it('Hilfsfunktionen', () => {
    expect(programSummary({ temperature: 40, spin: 1200, minutes: 120 })).toBe('40 °C · 1200 U/min · 120 Min.');
    expect(programSummary({ temperature: 0, spin: null, minutes: null })).toBe('kalt');
    expect(runsLeft('1000', '75')).toBe(13);
    expect(runsLeft('1.5', '0.5')).toBe(3);
    expect(runsLeft('10', '0')).toBe(0);
  });

  it('Programm mit Waschmittel: Start bucht ab, Reichweite, Status bis erledigt', async () => {
    const { db, pantry, lau } = await setup();
    expect((await schemaVersions(db))['household.laundry']).toBe(1);
    const wm = await pantry.createProduct({ name: 'Colorwaschmittel', category: 'Waschmittel', unit: 'ml', minQty: '200' });
    await pantry.addStock({ productId: wm, quantity: '300', location: 'sonstiges', addedOn: TODAY });
    const ws = await pantry.createProduct({ name: 'Weichspüler', category: 'Waschmittel', unit: 'ml' });
    const id = await lau.createProgram({ name: 'Buntwäsche', temperature: 40, spin: 1200, minutes: 120, detergentId: wm, dose: '75', softenerId: ws, softenerDose: '30,5' });
    let p = await lau.program(id);
    expect(p.detergent).toMatchObject({ name: 'Colorwaschmittel', dose: '75', total: '300', runsLeft: 4, belowMin: false });
    expect(p.softener).toMatchObject({ dose: '30.5', runsLeft: 0 });

    const run = await lau.start({ programId: id, load: 'Jeans', startedAt: AT, date: TODAY });
    let r = await lau.run(run);
    expect(r).toMatchObject({ title: 'Buntwäsche', status: 'laeuft', ends_at: '2026-12-09T11:00:00.000Z', detergent: '75 ml Colorwaschmittel, 30,5 ml Weichspüler', missing: '30,5 ml Weichspüler' });
    p = await lau.program(id);
    expect(p).toMatchObject({ runs: 1, detergent: { total: '225', runsLeft: 3 } });
    expect((await lau.open()).map((x) => x.id)).toEqual([run]);

    await lau.unload(run, 'leine', TODAY);
    expect((await lau.run(run)).status).toBe('trocknet');
    await expect(lau.unload(run, 'trockner', TODAY)).rejects.toThrow('schon ausgeräumt');
    await lau.finish(run, '2026-12-10');
    r = await lau.run(run);
    expect(r).toMatchObject({ status: 'erledigt', drying: 'leine', done_on: '2026-12-10' });
    expect(await lau.open()).toEqual([]);

    // ohne Abbuchen
    await lau.start({ programId: id, startedAt: AT, date: TODAY, skipDetergent: true });
    expect((await lau.program(id)).detergent!.total).toBe('225');
    // zweimal abbuchen → unter Mindestbestand
    await lau.start({ programId: id, startedAt: AT, date: TODAY });
    expect((await lau.program(id)).detergent).toMatchObject({ total: '150', belowMin: true });

    const st = await lau.stats('2026-12-01', '2026-12-31');
    expect(st.runs).toBe(3);
    expect(st.byProgram).toEqual([{ title: 'Buntwäsche', n: 3 }]);
    expect(st.used).toEqual([{ name: 'Colorwaschmittel', unit: 'ml', quantity: '150' }, { name: 'Weichspüler', unit: 'ml', quantity: '61' }]);
  });

  it('Waschgang ohne Programm, gleich erledigt; Prüfungen', async () => {
    const { lau, pantry } = await setup();
    const run = await lau.start({ title: 'Sportsachen', startedAt: AT, date: TODAY });
    expect(await lau.run(run)).toMatchObject({ ends_at: null, detergent: null, program_id: null });
    await lau.unload(run, 'keins', TODAY);
    expect(await lau.run(run)).toMatchObject({ status: 'erledigt', done_on: TODAY });
    await expect(lau.start({ startedAt: AT, date: TODAY })).rejects.toThrow(LaundryError);
    await expect(lau.createProgram({ name: ' ' })).rejects.toThrow('Wie heißt');
    await expect(lau.createProgram({ name: 'X', temperature: 100 })).rejects.toThrow('Temperatur');
    const wm = await pantry.createProduct({ name: 'Pods', category: 'Waschmittel', unit: 'Stück' });
    await expect(lau.createProgram({ name: 'X', detergentId: wm, dose: '' })).rejects.toThrow('Menge Waschmittel');
    await expect(lau.createProgram({ name: 'X', detergentId: 'nope', dose: '1' })).rejects.toThrow('nicht gefunden');
    await lau.updateRun(run, { load: 'Trikots', note: 'Fleck bleibt' });
    expect((await lau.run(run)).note).toBe('Fleck bleibt');
    await lau.deleteRun(run);
    await expect(lau.run(run)).rejects.toThrow('nicht gefunden');
    expect((await lau.supplies()).map((s) => s.name)).toEqual(['Pods']);
  });

  it('Standardprogramme, Favorit, ohne Vorräte-Modul', async () => {
    const { lau } = await setup(false);
    expect(await lau.seedDefaults()).toBe(5);
    expect(await lau.seedDefaults()).toBe(0);
    const list = await lau.programs();
    const fein = list.find((p) => p.name === 'Feinwäsche')!;
    await lau.setFavorite(fein.id, true);
    expect((await lau.programs())[0]!.name).toBe('Feinwäsche');
    await expect(lau.createProgram({ name: 'X', detergentId: 'a', dose: '1' })).rejects.toThrow('Vorräte');
    expect(await lau.supplies()).toEqual([]);
    await lau.deleteProgram(fein.id);
    expect((await lau.programs()).length).toBe(4);
  });
});
