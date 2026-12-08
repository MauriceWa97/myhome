import { describe, expect, it } from 'vitest';
import { ModuleRegistry } from '../src/core/modules/registry';
import { MODULES } from '../src/modules/catalog';
import { evaluateNotices, openNotices } from '../src/core/notices';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';

describe('Modul-System', () => {
  it('enthält alle 31 Module des Katalogs mit eindeutigen Nummern', () => {
    const nrs = MODULES.filter((m) => m.nr > 0).map((m) => m.nr).sort((a, b) => a - b);
    expect(nrs).toEqual(Array.from({ length: 31 }, (_, i) => i + 1));
  });
  it('erkennt zyklische und unbekannte Abhängigkeiten', () => {
    const base = { area: 'finanzen' as const, phase: 1, description: '' };
    expect(() => new ModuleRegistry([{ ...base, id: 'a', nr: 1, name: 'A', requires: ['b'] }, { ...base, id: 'b', nr: 2, name: 'B', requires: ['a'] }])).toThrow('Zyklische');
    expect(() => new ModuleRegistry([{ ...base, id: 'a', nr: 1, name: 'A', requires: ['x'] }])).toThrow('unbekanntes');
  });
  it('Kernmodule bleiben aktiv, Abhängigkeiten werden geschützt', () => {
    const r = new ModuleRegistry(MODULES);
    r.applyEnabled([]);
    expect(r.isEnabled('core.settings')).toBe(true);
    expect(r.isEnabled('finance.ledger')).toBe(false);
    r.setEnabled('finance.planning', true);
    expect(r.isEnabled('finance.ledger')).toBe(true); // Abhängigkeit automatisch aktiv
    expect(r.canDisable('finance.ledger')).toMatch('Finanzplanung');
    expect(() => r.setEnabled('core.dashboard', false)).toThrow('Kernmodul');
  });
  it('zeigt nur Kacheln aktiver Module', () => {
    const r = new ModuleRegistry(MODULES);
    r.applyEnabled([]);
    expect(r.activeTiles().some((t) => t.moduleId === 'org.tasks')).toBe(false);
    r.setEnabled('org.tasks', true);
    expect(r.activeTiles().some((t) => t.moduleId === 'org.tasks')).toBe(true);
  });
});

describe('Hinweis-Engine', () => {
  it('erzeugt, dedupliziert und erledigt Hinweise automatisch', async () => {
    const db = await migratedDb();
    const r = new ModuleRegistry(MODULES);
    const store = new EntityStore(db, 'produktiv');
    const id = await store.create('task', { title: 'Alt', due_date: '2020-01-01' });
    const facts = { lastBackupAt: new Date().toISOString(), persistentStorage: true };
    await evaluateNotices(db, r, facts);
    await evaluateNotices(db, r, facts);
    let open = await openNotices(db, new Set(r.enabledIds()));
    expect(open.map((n) => n.title)).toEqual(['1 Aufgabe ist überfällig']);
    await store.update('task', id, { status: 'erledigt' });
    await evaluateNotices(db, r, facts);
    open = await openNotices(db, new Set(r.enabledIds()));
    expect(open).toEqual([]);
  });
  it('warnt bei fehlendem Backup und nicht dauerhaftem Speicher', async () => {
    const db = await migratedDb();
    const r = new ModuleRegistry(MODULES);
    await evaluateNotices(db, r, { lastBackupAt: null, persistentStorage: false });
    const open = await openNotices(db, new Set(r.enabledIds()));
    expect(open.map((n) => n.rule_id).sort()).toEqual(['core.backup-alt', 'core.speicher-nicht-dauerhaft']);
    expect(open.every((n) => n.explanation.length > 20)).toBe(true);
  });
});
