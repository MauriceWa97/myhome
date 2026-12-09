import { describe, expect, it } from 'vitest';
import { memoryDb, migratedDb, registry } from './helpers';
import { migrate, schemaVersions } from '../src/core/db/migrations';
import { CORE_MIGRATIONS } from '../src/core/db/coreSchema';
import { Settings } from '../src/core/settings';
import { Assistant, AssistantError } from '../src/core/assistant';
import { evaluateNotices, openNotices, pastNotices, restoreNotice, snoozeNotice, dismissNotice, resolveParams } from '../src/core/notices';

const NOW = new Date('2026-12-09T12:00:00Z');
const active = () => new Set(registry.enabledIds());

describe('Assistent', () => {
  it('Kernmigration v3 → v4 erhält Hinweise', async () => {
    const db = await memoryDb();
    await migrate(db, [{ ...CORE_MIGRATIONS, migrations: CORE_MIGRATIONS.migrations.slice(0, 3) }]);
    await db.run("INSERT INTO notice (id, created_at, updated_at, rule_id, severity, title, explanation, status, dedupe_key) VALUES ('n1', 'x', 'x', 'r', 'info', 'Alt', 'Weil', 'neu', 'r:1')");
    await migrate(db, [CORE_MIGRATIONS]);
    expect((await schemaVersions(db)).core).toBe(4);
    const [n] = await openNotices(db, new Set(), NOW);
    expect(n).toMatchObject({ title: 'Alt', facts: [], next_step: null, snoozed_until: null });
  });

  it('Schwellen: Standard, gültige eigene Werte, ungültige ignoriert', () => {
    const defs = [{ key: 'tage', label: 'x', default: 7, min: 1, max: 60 }];
    expect(resolveParams(defs, undefined)).toEqual({ tage: 7 });
    expect(resolveParams(defs, { tage: 14 })).toEqual({ tage: 14 });
    expect(resolveParams(defs, { tage: 0 })).toEqual({ tage: 7 });
    expect(resolveParams(defs, { tage: 2.5 })).toEqual({ tage: 7 });
  });

  it('„Warum?“ mit Datenpunkten und nächstem Schritt; Regel abschalten; Schwelle ändern', async () => {
    const db = await migratedDb();
    const a = new Assistant(new Settings(db), registry);
    const lastBackupAt = new Date(NOW.getTime() - 10 * 86400_000).toISOString();
    await evaluateNotices(db, registry, { lastBackupAt, persistentStorage: true }, NOW, await a.prefs());
    let n = (await openNotices(db, active(), NOW)).find((x) => x.rule_id === 'core.backup-alt');
    expect(n?.facts).toEqual([{ label: 'Letztes Backup', value: expect.any(String) }, { label: 'Schwelle', value: '7 Tage' }]);
    expect(n?.next_step).toMatch(/Backup/);
    expect(n?.action_module).toBe('settings:backup');
    // Schwelle 14 Tage → Hinweis erledigt sich
    await a.setParam('core.backup-alt', 'tage', 14);
    await evaluateNotices(db, registry, { lastBackupAt, persistentStorage: true }, NOW, await a.prefs());
    expect((await openNotices(db, active(), NOW)).some((x) => x.rule_id === 'core.backup-alt')).toBe(false);
    await expect(a.setParam('core.backup-alt', 'tage', 99)).rejects.toThrow(AssistantError);
    await expect(a.setParam('core.backup-alt', 'gibtsnicht', 3)).rejects.toThrow(/unbekannt/);
    // zurück auf Standard, dann Regel abschalten
    await a.setParam('core.backup-alt', 'tage', null);
    expect((await a.prefs()).params).toEqual({});
    await evaluateNotices(db, registry, { lastBackupAt, persistentStorage: true }, NOW, await a.prefs());
    expect((await openNotices(db, active(), NOW)).some((x) => x.rule_id === 'core.backup-alt')).toBe(true);
    await a.setEnabled('core.backup-alt', false);
    await evaluateNotices(db, registry, { lastBackupAt, persistentStorage: true }, NOW, await a.prefs());
    expect((await openNotices(db, active(), NOW)).some((x) => x.rule_id === 'core.backup-alt')).toBe(false);
    const cat = await a.catalog();
    expect(cat.find((c) => c.id === 'core.backup-alt')).toMatchObject({ enabled: false, category: 'System', params: [{ key: 'tage', value: 7 }] });
    expect(cat.length).toBeGreaterThan(20);
    await expect(a.setEnabled('gibts.nicht', false)).rejects.toThrow(AssistantError);
    n = undefined;
  });

  it('Später, Ausblenden, Wiederherstellen', async () => {
    const db = await migratedDb();
    await evaluateNotices(db, registry, { lastBackupAt: null, persistentStorage: false }, NOW);
    const list = await openNotices(db, active(), NOW);
    expect(list.length).toBeGreaterThanOrEqual(2);
    const [first, second] = list;
    await snoozeNotice(db, first!.id, new Date(NOW.getTime() + 86400_000));
    expect((await openNotices(db, active(), NOW)).map((x) => x.id)).not.toContain(first!.id);
    expect((await openNotices(db, active(), new Date(NOW.getTime() + 2 * 86400_000))).map((x) => x.id)).toContain(first!.id);
    expect((await pastNotices(db, active(), NOW)).map((x) => x.id)).toContain(first!.id);
    // erneute Auswertung holt zurückgestellte nicht vorzeitig zurück
    await evaluateNotices(db, registry, { lastBackupAt: null, persistentStorage: false }, NOW);
    expect((await openNotices(db, active(), NOW)).map((x) => x.id)).not.toContain(first!.id);
    await dismissNotice(db, second!.id);
    await evaluateNotices(db, registry, { lastBackupAt: null, persistentStorage: false }, NOW);
    expect((await openNotices(db, active(), NOW)).map((x) => x.id)).not.toContain(second!.id);
    await restoreNotice(db, second!.id);
    expect((await openNotices(db, active(), NOW)).map((x) => x.id)).toContain(second!.id);
  });
});
