import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Tasks, TaskError, nextDue, stepDate, repeatText } from '../src/core/tasks';
import { Ledger } from '../src/modules/finance/ledger';
import { Contracts } from '../src/modules/contracts/contracts';
import { parseEuroInput as eur } from '../src/core/money';
import { evaluateNotices, openNotices } from '../src/core/notices';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  return { db, store, tasks: new Tasks(db, store) };
}

describe('Wiederholung', () => {
  it('Schritte mit Monatsende-Regel', () => {
    expect(stepDate('2026-01-31', { every: 1, unit: 'monate', basis: 'faellig', day: 31 })).toBe('2026-02-28');
    expect(stepDate('2026-02-28', { every: 1, unit: 'monate', basis: 'faellig', day: 31 })).toBe('2026-03-31');
    expect(stepDate('2028-02-29', { every: 1, unit: 'jahre', basis: 'faellig', day: 29 })).toBe('2029-02-28');
    expect(stepDate('2026-12-28', { every: 2, unit: 'wochen', basis: 'faellig' })).toBe('2027-01-11');
    expect(stepDate('2026-12-30', { every: 3, unit: 'tage', basis: 'faellig' })).toBe('2027-01-02');
  });
  it('fester Rhythmus überspringt verpasste Termine; „nach Erledigung“ zählt ab heute', () => {
    const weekly = { every: 1, unit: 'wochen' as const, basis: 'faellig' as const };
    expect(nextDue('2026-12-07', weekly, '2026-12-08')).toBe('2026-12-14');
    expect(nextDue('2026-11-02', weekly, TODAY)).toBe('2026-12-14');
    expect(nextDue('2026-12-20', weekly, TODAY)).toBe('2026-12-27'); // vorzeitig erledigt
    expect(nextDue('2026-11-01', { every: 3, unit: 'monate', basis: 'erledigt' }, TODAY)).toBe('2027-03-09');
    expect(nextDue(null, { every: 10, unit: 'tage', basis: 'erledigt' }, TODAY)).toBe('2026-12-19');
  });
  it('Text', () => {
    expect(repeatText({ every: 1, unit: 'wochen', basis: 'faellig' })).toBe('jede Woche');
    expect(repeatText({ every: 3, unit: 'monate', basis: 'erledigt' })).toBe('alle 3 Monate nach Erledigung');
  });
});

describe('Aufgaben', () => {
  it('Anlegen, Validierung, Sortierung', async () => {
    const { tasks } = await setup();
    await tasks.create({ title: 'Ohne Datum' });
    await tasks.create({ title: 'Später', dueDate: '2026-12-20' });
    await tasks.create({ title: 'Überfällig', dueDate: '2026-12-01', priority: 1 });
    const l = await tasks.list(TODAY);
    expect(l.map((t) => t.title)).toEqual(['Überfällig', 'Später', 'Ohne Datum']);
    expect(l[0]!.overdue).toBe(true);
    await expect(tasks.create({ title: ' ' })).rejects.toThrow(TaskError);
    await expect(tasks.create({ title: 'X', repeat: { every: 1, unit: 'wochen', basis: 'faellig' } })).rejects.toThrow(TaskError);
    await expect(tasks.create({ title: 'X', dueDate: TODAY, repeat: { every: 0, unit: 'wochen', basis: 'faellig' } })).rejects.toThrow(TaskError);
    await expect(tasks.create({ title: 'X', priority: 7 })).rejects.toThrow(TaskError);
  });

  it('Wiederkehrend: Erledigen legt den nächsten Termin an, Checkliste zurückgesetzt, Historie', async () => {
    const { tasks } = await setup();
    const id = await tasks.create({ title: 'Rauchmelder testen', dueDate: '2026-01-31', repeat: { every: 1, unit: 'monate', basis: 'faellig' }, items: [{ t: 'Flur', d: false }, { t: 'Schlafzimmer', d: false }] });
    await tasks.toggleItem(id, 0);
    expect((await tasks.get(id, TODAY)).items[0]!.d).toBe(true);
    const next = (await tasks.complete(id, '2026-01-31'))!;
    const n = await tasks.get(next, TODAY);
    expect(n.due_date).toBe('2026-02-28');
    expect(n.items.every((i) => !i.d)).toBe(true);
    const third = (await tasks.complete(next, '2026-03-01'))!;
    expect((await tasks.get(third, TODAY)).due_date).toBe('2026-03-31');
    expect((await tasks.seriesHistory(third)).map((s) => s.due_date)).toEqual(['2026-02-28', '2026-01-31']);
    expect(await tasks.complete(id, TODAY)).toBeNull(); // schon erledigt
    expect((await tasks.list(TODAY)).map((t) => t.id)).toEqual([third]);
    await tasks.reopen(id);
    expect(await tasks.list(TODAY)).toHaveLength(2);
  });

  it('Einmalige Aufgabe: erledigen ohne Folgeaufgabe', async () => {
    const { tasks } = await setup();
    const id = await tasks.create({ title: 'Einmal' });
    expect(await tasks.complete(id, TODAY)).toBeNull();
    expect((await tasks.get(id, TODAY)).status).toBe('erledigt');
  });

  it('Verknüpfung mit einem Vertrag, wird in Folgeaufgabe übernommen; gelöschter Bezug verschwindet', async () => {
    const { db, store, tasks } = await setup();
    const ledger = new Ledger(db, store);
    const contracts = new Contracts(db, store, ledger);
    const cid = await contracts.create({ name: 'Fitnessstudio', startDate: '2026-01-01', minTermMonths: 12, renewal: 'verlaengerung', renewalMonths: 1, noticeValue: 1, noticeUnit: 'monate', cost: eur('30'), costInterval: 'monatlich' }, TODAY);
    const id = await tasks.create({ title: 'Tarif vergleichen', dueDate: TODAY, repeat: { every: 1, unit: 'jahre', basis: 'faellig' } }, { linkTo: { type: 'con_contract', id: cid } });
    expect((await tasks.refs(id))).toEqual([{ type: 'con_contract', id: cid, label: 'Vertrag', title: 'Fitnessstudio', module: 'contracts.contracts' }]);
    expect((await tasks.tasksFor('con_contract', cid, TODAY)).map((t) => t.id)).toEqual([id]);
    const next = (await tasks.complete(id, TODAY))!;
    expect((await tasks.tasksFor('con_contract', cid, TODAY)).map((t) => t.id)).toEqual([next]);
    await tasks.unlink(next, 'con_contract', cid);
    expect(await tasks.refs(next)).toEqual([]);
    await tasks.link(next, 'con_contract', cid);
    await store.softDelete('con_contract', cid);
    expect(await tasks.refs(next)).toEqual([]);
    await expect(tasks.link(next, 'task', id)).rejects.toThrow(TaskError);
  });

  it('Hinweis nur für überfällige Aufgaben mit hoher Priorität', async () => {
    const { db, tasks } = await setup();
    await tasks.create({ title: 'Wichtig', dueDate: '2026-12-01', priority: 1, items: [{ t: 'a', d: true }, { t: 'b', d: false }] });
    await tasks.create({ title: 'Normal', dueDate: '2026-12-01' });
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T12:00:00'));
    const n = (await openNotices(db, new Set(registry.enabledIds()))).filter((x) => x.rule_id === 'tasks.ueberfaellig');
    expect(n.map((x) => x.title)).toEqual(['Überfällig: Wichtig']);
    expect(n[0]!.explanation).toContain('1 von 2');
  });
});
