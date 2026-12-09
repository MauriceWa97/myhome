import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { schemaVersions } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { Tasks } from '../src/core/tasks';
import { Ledger } from '../src/modules/finance/ledger';
import { Inventory } from '../src/modules/inventory/inventory';
import { Maintenance, MaintenanceError } from '../src/modules/maintenance/maintenance';
import { evaluateNotices, openNotices } from '../src/core/notices';
import { parseEuroInput as eur } from '../src/core/money';

const TODAY = '2026-12-09';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const tasks = new Tasks(db, store);
  const mnt = new Maintenance(db, store, tasks, ledger);
  const inv = new Inventory(db, store, null, (id) => mnt.itemChanged(id));
  await inv.createResidence({ name: 'Testwohnung' });
  const wm = await inv.createItem({ name: 'Waschmaschine', purchaseDate: '2026-11-24', seller: 'Beispiel Elektro' });
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('500'), openingDate: '2026-01-01' });
  return { db, store, ledger, tasks, mnt, inv, wm, giro };
}

describe('Wartung & Reparaturen', () => {
  it('Plan legt Aufgabe an; Erledigen schreibt Verlauf, bucht Kosten, plant nächsten Termin', async () => {
    const { db, mnt, tasks, ledger, wm, giro } = await setup();
    expect((await schemaVersions(db))['home.maintenance']).toBe(1);
    const pid = await mnt.createPlan({ itemId: wm, title: 'Trommelreinigung', every: 30, unit: 'tage', firstDue: '2026-12-10', instructions: 'Leer bei 90 °C' });
    let p = await mnt.plan(pid, TODAY);
    expect(p.rhythm).toBe('alle 30 Tage nach Erledigung');
    const t1 = (await tasks.get(p.task_id!, TODAY));
    expect(t1).toMatchObject({ title: 'Wartung: Trommelreinigung (Waschmaschine)', due_date: '2026-12-10', source_module: 'home.maintenance', notes: 'Leer bei 90 °C' });
    expect((await tasks.refs(t1.id)).map((r) => r.type).sort()).toEqual(['item', 'mnt_plan']);
    const logId = await mnt.completePlan(pid, { date: '2026-12-12', cost: eur('4,99'), note: 'Reiniger', accountId: giro });
    p = await mnt.plan(pid, TODAY);
    expect(p).toMatchObject({ last_done: '2026-12-12', next_due: '2027-01-11' });
    expect((await tasks.get(t1.id, TODAY)).status).toBe('erledigt');
    expect((await tasks.get(p.task_id!, TODAY)).due_date).toBe('2027-01-11');
    const log = await mnt.log(logId, TODAY);
    expect(log).toMatchObject({ kind: 'wartung', status: 'erledigt', plan_id: pid });
    expect(log.tx_id).not.toBeNull();
    const txs = await ledger.transactions({ accountId: giro });
    expect(txs.find((t) => t.id === log.tx_id)!.amount.minor).toBe(-499n);
    await expect(mnt.book(logId, giro)).rejects.toThrow('Schon');
    expect((await mnt.costs({ year: '2026' })).minor).toBe(499n);
  });

  it('fester Rhythmus ab Fälligkeit; in „Aufgaben“ abgehakt wird übernommen', async () => {
    const { mnt, tasks, wm } = await setup();
    const pid = await mnt.createPlan({ itemId: wm, title: 'Flusensieb reinigen', every: 1, unit: 'monate', basis: 'faellig', firstDue: '2026-11-30' });
    let p = await mnt.plan(pid, TODAY);
    expect(p.overdue).toBe(true);
    await tasks.complete(p.task_id!, TODAY, new Date('2026-12-09T10:00:00'));
    expect(await mnt.reconcile()).toBe(1);
    p = await mnt.plan(pid, TODAY);
    expect(p.next_due).toBe('2026-12-30'); // Monatsende-Regel: Tag 30
    expect(p.last_done).toBe('2026-12-09');
    expect((await mnt.logs(TODAY, { planId: pid }))[0]!.notes).toBe('In „Aufgaben“ abgehakt');
    expect(await mnt.reconcile()).toBe(0);
  });

  it('Pausieren, Fortsetzen, Ändern ersetzt die Aufgabe; Löschen entfernt offene Aufgabe', async () => {
    const { mnt, tasks, wm } = await setup();
    const pid = await mnt.createPlan({ itemId: null, title: 'Rauchmelder testen', every: 1, unit: 'jahre', firstDue: '2027-01-15' });
    const first = (await mnt.plan(pid, TODAY)).task_id!;
    await mnt.updatePlan(pid, { itemId: wm, title: 'Rauchmelder testen', every: 1, unit: 'jahre', firstDue: '2027-02-01' });
    const second = (await mnt.plan(pid, TODAY)).task_id!;
    expect(second).not.toBe(first);
    await expect(tasks.get(first, TODAY)).rejects.toThrow();
    await mnt.pausePlan(pid);
    expect((await mnt.plans(TODAY)).length).toBe(0);
    expect((await mnt.plans(TODAY, { includePaused: true }))[0]!.task_id).toBeNull();
    await mnt.resumePlan(pid, '2027-03-01');
    const third = (await mnt.plan(pid, TODAY)).task_id!;
    await mnt.deletePlan(pid);
    await expect(tasks.get(third, TODAY)).rejects.toThrow();
    await expect(mnt.createPlan({ title: 'X', every: 0, unit: 'tage', firstDue: TODAY })).rejects.toThrow(MaintenanceError);
  });

  it('Gegenstand verkauft: Wartungsaufgaben entfallen; wieder vorhanden: neu', async () => {
    const { mnt, inv, tasks, wm } = await setup();
    const pid = await mnt.createPlan({ itemId: wm, title: 'Trommelreinigung', every: 30, unit: 'tage', firstDue: '2026-12-20' });
    const t = (await mnt.plan(pid, TODAY)).task_id!;
    await inv.dispose(wm, 'verkauft', TODAY);
    await expect(tasks.get(t, TODAY)).rejects.toThrow();
    expect(await mnt.plans(TODAY)).toEqual([]);
    await inv.restore(wm);
    const p = await mnt.plan(pid, TODAY);
    expect((await tasks.get(p.task_id!, TODAY)).due_date).toBe('2026-12-20');
  });

  it('Reklamation über Gewährleistung: Stand, Hinweis nach 14 Tagen, Überfällige Wartung', async () => {
    const { db, mnt, wm } = await setup();
    const id = await mnt.addLog({ itemId: wm, kind: 'reklamation', title: 'Pumpe defekt', date: '2026-11-20', provider: 'Beispiel Elektro', coverage: 'gewaehrleistung', status: 'offen' });
    const l = await mnt.log(id, TODAY);
    expect(l).toMatchObject({ open: true, openDays: 19, resolved_on: null });
    await mnt.createPlan({ itemId: wm, title: 'Trommelreinigung', every: 30, unit: 'tage', firstDue: '2026-12-01' });
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T12:00:00'));
    const n = await openNotices(db, new Set(registry.enabledIds()));
    const titles = n.map((x) => x.title);
    expect(titles).toContain('Reklamation seit 19 Tagen offen: Pumpe defekt');
    expect(titles).toContain('Wartung fällig: Trommelreinigung (Waschmaschine)');
    expect(n.find((x) => x.rule_id === 'maintenance.reklamation-offen')!.explanation).toContain('angemessene Frist');
    await mnt.setStatus(id, 'erledigt', TODAY);
    expect(await mnt.log(id, TODAY)).toMatchObject({ open: false, resolved_on: TODAY });
    await expect(mnt.addLog({ kind: 'wartung', title: 'X', date: TODAY, status: 'offen' })).rejects.toThrow(MaintenanceError);
  });
});
