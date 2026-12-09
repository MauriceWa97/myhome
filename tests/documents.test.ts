import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { MemoryBlobStore } from '../src/core/db/encryptedFile';
import { DocumentStore, DocumentError, MAX_DOCUMENT_BYTES } from '../src/core/documents';
import { utf8 } from '../src/core/crypto/encoding';
import { search as searchAll } from '../src/core/search';

const key = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const pdf = (s: string) => utf8.encode(`%PDF-1.4 synthetischer Testinhalt ${s}`);

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const blobs = new MemoryBlobStore();
  const dataKey = await key();
  const docs = new DocumentStore(db, store, blobs, dataKey, 'produktiv');
  return { db, store, blobs, dataKey, docs };
}

describe('Dokumentablage', () => {
  it('speichert nur verschlüsselt und liest unverändert zurück', async () => {
    const { blobs, docs } = await setup();
    const bytes = pdf('Rechnung Waschmaschine');
    const { id, duplicate } = await docs.add({ bytes, title: 'Rechnung Waschmaschine', mime: 'application/pdf', category: 'rechnung', issuedAt: '2026-11-30' });
    expect(duplicate).toBe(false);
    expect(blobs.files.size).toBe(1);
    const [name, stored] = [...blobs.files.entries()][0]!;
    expect(name).toMatch(/^docs\/produktiv\/[0-9a-f-]{36}\.bin$/);
    expect(utf8.decode(stored)).not.toContain('Waschmaschine');
    expect(stored.length).toBe(bytes.length + 28);
    const r = await docs.read(id);
    expect(r.bytes).toEqual(bytes);
    expect(r.doc.size).toBe(bytes.length);
    const list = await docs.list();
    expect(list).toHaveLength(1);
    expect(list[0]!.title).toBe('Rechnung Waschmaschine');
    expect('wrapped_file_key' in list[0]!).toBe(false);
  });

  it('erkennt Manipulation und falschen Schlüssel', async () => {
    const { db, store, blobs, docs } = await setup();
    const { id } = await docs.add({ bytes: pdf('x'), title: 'Test', mime: 'application/pdf' });
    const other = new DocumentStore(db, store, blobs, await key(), 'produktiv');
    await expect(other.read(id)).rejects.toThrow(DocumentError);
    const [name, stored] = [...blobs.files.entries()][0]!;
    const bad = stored.slice(); bad[bad.length - 1]! ^= 1;
    blobs.files.set(name, bad);
    await expect(docs.read(id)).rejects.toThrow('beschädigt');
    blobs.files.delete(name);
    await expect(docs.read(id)).rejects.toThrow('fehlt');
  });

  it('gleicher Inhalt wird nur einmal gespeichert, aber mehrfach verknüpft', async () => {
    const { blobs, docs, store } = await setup();
    const task = await store.create('task', { title: 'Steuer', status: 'offen', priority: 2 });
    const task2 = await store.create('task', { title: 'Ablage', status: 'offen', priority: 2 });
    const a = await docs.add({ bytes: pdf('gleich'), title: 'A', mime: 'application/pdf' }, { entityType: 'task', entityId: task });
    const b = await docs.add({ bytes: pdf('gleich'), title: 'B', mime: 'application/pdf' }, { entityType: 'task', entityId: task2 });
    expect(b).toEqual({ id: a.id, duplicate: true });
    expect(blobs.files.size).toBe(1);
    expect((await docs.get(a.id))!.links).toBe(2);
    expect((await docs.documentsFor('task', task)).map((d) => d.id)).toEqual([a.id]);
    expect(await docs.linksOf(a.id)).toHaveLength(2);
    await docs.unlink(a.id, 'task', task);
    expect(await docs.documentsFor('task', task)).toHaveLength(0);
  });

  it('Validierung: Typ, Größe, leer, Titel', async () => {
    const { docs } = await setup();
    await expect(docs.add({ bytes: pdf('x'), title: 'x', mime: 'application/x-msdownload' })).rejects.toThrow('Dateityp');
    await expect(docs.add({ bytes: new Uint8Array(0), title: 'x', mime: 'application/pdf' })).rejects.toThrow('leer');
    await expect(docs.add({ bytes: new Uint8Array(MAX_DOCUMENT_BYTES + 1), title: 'x', mime: 'application/pdf' })).rejects.toThrow('25 MB');
    await expect(docs.add({ bytes: pdf('x'), title: '  ', mime: 'application/pdf' })).rejects.toThrow('Titel');
  });

  it('Papierkorb: Datei bleibt bis zum endgültigen Löschen; danach wird sie entfernt', async () => {
    const { db, store, blobs, docs } = await setup();
    const { id } = await docs.add({ bytes: pdf('weg'), title: 'Alt', mime: 'application/pdf' });
    await docs.delete(id);
    expect(await docs.list()).toHaveLength(0);
    expect(blobs.files.size).toBe(1);
    // gelöschtes Dokument zählt nicht als Dublette
    const again = await docs.add({ bytes: pdf('weg'), title: 'Neu', mime: 'application/pdf' });
    expect(again.duplicate).toBe(false);
    expect(blobs.files.size).toBe(2);
    const [{ storage_key }] = await db.query<{ storage_key: string }>('SELECT storage_key FROM document WHERE id = ?', [id]) as [{ storage_key: string }];
    await store.purge('document', id);
    await docs.removeFiles([storage_key]);
    expect(blobs.files.size).toBe(1);
    expect((await docs.read(again.id)).bytes).toEqual(pdf('weg'));
  });

  it('Backup-Export/Import und Umschlüsseln', async () => {
    const { db, store, blobs, dataKey, docs } = await setup();
    const { id } = await docs.add({ bytes: pdf('backup'), title: 'Police', mime: 'application/pdf', text: 'Hausrat Police Nummer 123' });
    const files = await docs.exportFiles();
    expect(files).toHaveLength(1);
    expect(files[0]!.name).toMatch(/^docs\/[0-9a-f-]{36}\.bin$/);
    blobs.files.clear();
    await docs.importFiles([...files, { name: '../boese.bin', bytes: new Uint8Array(1) }]);
    expect(blobs.files.size).toBe(1);
    const newKey = await key();
    await docs.rewrapKeys(dataKey, newKey);
    await expect(docs.read(id)).rejects.toThrow();
    expect((await new DocumentStore(db, store, blobs, newKey, 'produktiv').read(id)).bytes).toEqual(pdf('backup'));
  });

  it('Suche findet Titel und hinterlegten Text', async () => {
    const { db, docs } = await setup();
    await docs.add({ bytes: pdf('s'), title: 'Kaufbeleg Fernseher', mime: 'application/pdf', text: 'Seriennummer ABC123' });
    expect((await searchAll(db, 'Fernseher')).some((h) => h.entity_type === 'document')).toBe(true);
    expect((await searchAll(db, 'ABC123')).some((h) => h.entity_type === 'document')).toBe(true);
  });

  it('Simulationsraum hat eigenen Ordner', async () => {
    const { db, blobs, dataKey } = await setup();
    const sim = new DocumentStore(db, new EntityStore(db, 'simulation'), blobs, dataKey, 'simulation');
    await sim.add({ bytes: pdf('sim'), title: 'Sim', mime: 'application/pdf' });
    expect([...blobs.files.keys()][0]).toMatch(/^docs\/simulation\//);
    expect(await blobs.list('docs/simulation')).toHaveLength(1);
  });
});
