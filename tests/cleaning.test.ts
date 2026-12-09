import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Tasks } from '../src/core/tasks';
import { Inventory } from '../src/modules/inventory/inventory';
import { Pantry } from '../src/modules/pantry/pantry';
import { Cleaning, CleaningError } from '../src/modules/cleaning/cleaning';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const tasks = new Tasks(db, store);
  const inv = new Inventory(db, store, null);
  const res = await inv.createResidence({ name: 'Testwohnung' });
  const bad = await inv.createRoom(res, { name: 'Bad' });
  const kueche = await inv.createRoom(res, { name: 'Küche' });
  const pantry = new Pantry(db, store);
  const cln = new Cleaning(db, store, tasks, pantry);
  return { db, store, tasks, cln, pantry, bad, kueche };
}

describe('Reinigung', () => {
  it('Routine legt Aufgabe an; Erledigen plant den nächsten Termin', async () => {
    const { db, cln, tasks, bad } = await setup();
    expect((await schemaVersions(db))['household.cleaning']).toBe(1);
    const id = await cln.create({ roomId: bad, title: 'Bad putzen', every: 1, unit: 'wochen', firstDue: '2026-12-08', minutes: 20, supplies: 'Badreiniger' });
    let r = await cln.routine(id, TODAY);
    expect(r).toMatchObject({ roomName: 'Bad', rhythm: 'jede Woche nach Erledigung', overdue: true, dueIn: -1 });
    const t1 = await tasks.get(r.task_id!, TODAY);
    expect(t1).toMatchObject({ title: 'Bad putzen', category: 'Putzen', due_date: '2026-12-08', source_module: 'household.cleaning' });
    expect(t1.notes).toContain('Mittel: Badreiniger');
    await cln.done(id, { date: TODAY });
    r = await cln.routine(id, TODAY);
    expect(r).toMatchObject({ last_done: TODAY, next_due: '2026-12-16', overdue: false });
    expect((await tasks.get(t1.id, TODAY)).status).toBe('erledigt');
    expect((await tasks.get(r.task_id!, TODAY)).due_date).toBe('2026-12-16');
    expect((await cln.history(id)).map((h) => [h.date, h.minutes])).toEqual([[TODAY, 20]]);
    expect(await cln.minutes('2026-12-03', TODAY)).toBe(20);
    await expect(cln.create({ title: ' ', every: 1, unit: 'wochen', firstDue: TODAY })).rejects.toThrow(CleaningError);
    await expect(cln.create({ title: 'X', every: 0, unit: 'wochen', firstDue: TODAY })).rejects.toThrow(CleaningError);
  });

  it('übernimmt in „Aufgaben“ Abgehaktes, Pausieren entfernt die Aufgabe', async () => {
    const { cln, tasks, kueche } = await setup();
    const id = await cln.create({ roomId: kueche, title: 'Herd reinigen', every: 3, unit: 'tage', basis: 'faellig', firstDue: '2026-12-07' });
    const r0 = await cln.routine(id, TODAY);
    await tasks.complete(r0.task_id!, TODAY, new Date('2026-12-09T10:00:00'));
    const r1 = await cln.routine(id, TODAY);
    // fester Rhythmus ab Fälligkeit: 07. → 10.
    expect(r1).toMatchObject({ last_done: TODAY, next_due: '2026-12-10' });
    expect((await cln.history(id))[0]!.note).toBe('In „Aufgaben“ abgehakt');
    await cln.pause(id);
    const p = await cln.routine(id, TODAY);
    expect(p).toMatchObject({ active: 0, task_id: null });
    await expect(tasks.get(r1.task_id!, TODAY)).rejects.toThrow('nicht gefunden');
    expect(await cln.routines(TODAY)).toEqual([]);
    await cln.resume(id, '2026-12-12');
    expect((await cln.routine(id, TODAY)).next_due).toBe('2026-12-12');
  });

  it('Vorschläge passen zum Raum, Putzmittel kommen aus den Vorräten', async () => {
    const { cln, pantry, bad } = await setup();
    const s = (await cln.suggestions(bad)).map((x) => x.title);
    expect(s).toContain('Toilette und Waschbecken putzen');
    expect(s).toContain('Staubsaugen');
    expect(s).not.toContain('Kühlschrank auswischen');
    await cln.create({ roomId: bad, title: 'Staubsaugen', every: 1, unit: 'wochen', firstDue: TODAY });
    expect((await cln.suggestions(bad)).map((x) => x.title)).not.toContain('Staubsaugen');
    await pantry.createProduct({ name: 'Badreiniger', category: 'Reinigungsmittel', unit: 'Flasche', minQty: '1' });
    await pantry.createProduct({ name: 'Milch', unit: 'l' });
    expect((await cln.supplies()).map((p) => [p.name, p.belowMin])).toEqual([['Badreiniger', true]]);
  });
});
