import { describe, expect, it } from 'vitest';
import { memoryDb, migratedDb, registry } from './helpers';
import { migrate, schemaVersions, splitSql } from '../src/core/db/migrations';
import { EntityStore } from '../src/core/repo/entityStore';
import { search } from '../src/core/search';
import { uuidv7 } from '../src/core/ids';

describe('Migrationen', () => {
  it('legt das Kernschema an und ist idempotent', async () => {
    const db = await memoryDb();
    const first = await migrate(db, registry.migrationSets());
    expect(first.applied.length).toBeGreaterThan(0);
    const second = await migrate(db, registry.migrationSets());
    expect(second.applied).toEqual([]);
    expect((await schemaVersions(db)).core).toBe(3);
  });
  it('ruft vor Migration bestehender Daten die Sicherung auf', async () => {
    const db = await migratedDb();
    let called = 0;
    await migrate(db, [...registry.migrationSets(), { module: 'test', migrations: [{ version: 1, name: 'x', sql: 'CREATE TABLE t (a)' }] }], async () => { called++; });
    expect(called).toBe(1);
  });
  it('rollt eine fehlerhafte Migration vollständig zurück', async () => {
    const db = await migratedDb();
    await expect(migrate(db, [{ module: 'kaputt', migrations: [{ version: 1, name: 'x', sql: 'CREATE TABLE ok_tabelle (a); KAPUTT;' }] }])).rejects.toThrow();
    const t = await db.query("SELECT name FROM sqlite_master WHERE name = 'ok_tabelle'");
    expect(t).toEqual([]);
  });
  it('zerlegt SQL mit Zeichenketten korrekt', () => {
    expect(splitSql("INSERT INTO a VALUES ('x;y'); SELECT 1;")).toEqual(["INSERT INTO a VALUES ('x;y')", 'SELECT 1']);
  });
});

describe('EntityStore', () => {
  it('erstellt, ändert, löscht in Papierkorb, stellt wieder her, protokolliert', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const id = await store.create('task', { title: 'Steuererklärung', due_date: '2027-05-31' });
    await store.update('task', id, { title: 'Steuererklärung 2026' });
    expect((await store.get<{ title: string; version: number }>('task', id))?.version).toBe(2);
    await store.softDelete('task', id);
    expect(await store.list('task')).toHaveLength(0);
    expect((await store.trash()).map((t) => t.id)).toContain(id);
    await store.restore('task', id);
    expect(await store.list('task')).toHaveLength(1);
    const h = await store.history('task', id);
    expect(h.map((x) => x.action)).toEqual(['erstellt', 'geändert', 'gelöscht', 'wiederhergestellt']);
  });
  it('erkennt Bearbeitungskonflikte', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const id = await store.create('task', { title: 'A' });
    await store.update('task', id, { title: 'B' }, 1);
    await expect(store.update('task', id, { title: 'C' }, 1)).rejects.toThrow('zwischenzeitlich');
  });
  it('löscht endgültig nur aus dem Papierkorb und entfernt Verknüpfungen', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const item = await store.create('item', { name: 'Waschmaschine' });
    const doc = await store.create('document', { title: 'Rechnung', mime: 'application/pdf', size: 1, sha256: 'x', storage_key: 'k', wrapped_file_key: 'w' });
    await store.link('item', item, 'document', doc, 'rechnung');
    expect(await store.links('item', item)).toHaveLength(1);
    await expect(store.purge('document', doc)).rejects.toThrow('Papierkorb');
    await store.softDelete('document', doc);
    await store.purge('document', doc);
    expect(await store.links('item', item)).toHaveLength(0);
  });
  it('leert abgelaufene Papierkorb-Einträge', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const id = await store.create('task', { title: 'Alt' });
    await store.softDelete('task', id);
    expect(await store.purgeExpired(30, new Date(Date.now() + 31 * 86_400_000))).toBe(1);
  });
  it('verhindert Simulationsdaten im Produktivraum und markiert Simulationsdaten', async () => {
    const prod = new EntityStore(await migratedDb(), 'produktiv');
    await expect(prod.create('task', { title: 'x', is_simulated: 1 })).rejects.toThrow('Simulationsdaten');
    const simDb = await migratedDb();
    const sim = new EntityStore(simDb, 'simulation');
    const id = await sim.create('task', { title: 'Simuliert' });
    expect((await sim.get<{ is_simulated: number }>('task', id))?.is_simulated).toBe(1);
  });
  it('lehnt unbekannte Tabellen und Spaltennamen ab', async () => {
    const store = new EntityStore(await migratedDb(), 'produktiv');
    await expect(store.create('sqlite_master', { a: 1 })).rejects.toThrow('nicht registriert');
    await expect(store.create('task', { 'title; DROP TABLE task': 'x' })).rejects.toThrow('Ungültiger Bezeichner');
  });
  it('Produktivraum enthält nie is_simulated = 1 (Invariante)', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    for (let i = 0; i < 5; i++) await store.create('task', { title: `T${i}` });
    const rows = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM task WHERE is_simulated = 1');
    expect(rows[0]?.n).toBe(0);
  });
});

describe('Globale Suche', () => {
  it('findet Einträge mit Präfix und Umlauten und entfernt gelöschte', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const id = await store.create('task', { title: 'Kündigung Fitnessstudio', notes: 'Frist beachten' });
    expect((await search(db, 'kundig')).map((h) => h.entity_id)).toEqual([id]);
    expect((await search(db, 'Frist')).length).toBe(1);
    await store.softDelete('task', id);
    expect(await search(db, 'Fitness')).toEqual([]);
  });
  it('ist robust gegen FTS-Sonderzeichen', async () => {
    const db = await migratedDb();
    await expect(search(db, '"* OR NEAR(')).resolves.toBeDefined();
  });
});

describe('Export/Import', () => {
  it('exportiert und importiert die Datenbank bytegenau', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    await store.create('task', { title: 'Bleibt erhalten' });
    const bytes = await db.exportBytes();
    const other = await memoryDb();
    await other.importBytes(bytes);
    const rows = await other.query<{ title: string }>('SELECT title FROM task');
    expect(rows.map((r) => r.title)).toEqual(['Bleibt erhalten']);
    await expect(other.importBytes(new Uint8Array([1, 2, 3]))).rejects.toThrow('SQLite');
  });
});

describe('IDs', () => {
  it('erzeugt sortierbare UUIDv7', () => {
    const a = uuidv7(1000), b = uuidv7(2000);
    expect(a < b).toBe(true);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
