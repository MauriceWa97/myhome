import { describe, expect, it } from 'vitest';
import { EncryptedDbFile, MemoryBlobStore, DbFileError, openDbFile, readDbFileHeader, sealDbFile } from '../src/core/db/encryptedFile';
import { importAesKey } from '../src/core/crypto/aes';
import { randomBytes, utf8 } from '../src/core/crypto/encoding';
import { openSession, newMasterSecret } from '../src/core/crypto/keyring';
import { parseKeyring, pickKeyring, serializeKeyring, type KeyEntry } from '../src/core/crypto/keyringFile';
import { memoryDb, migratedDb } from './helpers';

const key = () => importAesKey(randomBytes(32));
const sqliteHeader = utf8.encode('SQLite format 3\0');

describe('verschlüsselte Datenbankdatei', () => {
  it('versiegelt und öffnet mit Generation', async () => {
    const k = await key();
    const sealed = await sealDbFile(k, 'produktiv', 7n, sqliteHeader);
    expect(utf8.decode(sealed.subarray(0, 8))).toBe('MYHOMEDB');
    expect(readDbFileHeader(sealed).generation).toBe(7n);
    // Klartext darf nicht in der Datei stehen
    expect(utf8.decode(sealed)).not.toContain('SQLite format 3');
    const r = await openDbFile(k, 'produktiv', sealed);
    expect(r.generation).toBe(7n);
    expect(r.plain).toEqual(sqliteHeader);
  });

  it('lehnt falschen Schlüssel, falschen Datenraum und manipulierte Generation ab', async () => {
    const k = await key();
    const sealed = await sealDbFile(k, 'produktiv', 1n, sqliteHeader);
    await expect(openDbFile(await key(), 'produktiv', sealed)).rejects.toThrow();
    await expect(openDbFile(k, 'simulation', sealed)).rejects.toThrow();
    const tampered = sealed.slice();
    tampered[16] = 9; // Generation 1 → 9
    await expect(openDbFile(k, 'produktiv', tampered)).rejects.toThrow();
  });

  it('wechselt Slots und lädt die neueste Generation', async () => {
    const store = new MemoryBlobStore();
    const k = await key();
    const f = new EncryptedDbFile(store, k, 'produktiv');
    expect(await f.load()).toBeNull();
    await f.save(utf8.encode('eins'));
    await f.save(utf8.encode('zwei'));
    await f.save(utf8.encode('drei'));
    expect([...store.files.keys()].sort()).toEqual(['produktiv.a.db.enc', 'produktiv.b.db.enc']);
    const g = new EncryptedDbFile(store, k, 'produktiv');
    expect(utf8.decode((await g.load())!)).toBe('drei');
    expect(g.currentGeneration).toBe(3n);
  });

  it('übersteht einen abgebrochenen Schreibvorgang (beschädigter Slot)', async () => {
    const store = new MemoryBlobStore();
    const k = await key();
    const f = new EncryptedDbFile(store, k, 'produktiv');
    await f.save(utf8.encode('eins')); // Slot a
    await f.save(utf8.encode('zwei')); // Slot b
    const b = store.files.get('produktiv.b.db.enc')!;
    store.files.set('produktiv.b.db.enc', b.subarray(0, b.length - 10)); // abgeschnitten
    const g = new EncryptedDbFile(store, k, 'produktiv');
    expect(utf8.decode((await g.load())!)).toBe('eins');
    // nächster Speichervorgang überschreibt den beschädigten Slot, nicht den gültigen
    await g.save(utf8.encode('drei'));
    expect(utf8.decode((await new EncryptedDbFile(store, k, 'produktiv').load())!)).toBe('drei');
  });

  it('legt bei unlesbaren Dateien nie still eine leere Datenbank an', async () => {
    const store = new MemoryBlobStore();
    const f = new EncryptedDbFile(store, await key(), 'produktiv');
    await f.save(utf8.encode('daten'));
    await expect(new EncryptedDbFile(store, await key(), 'produktiv').load()).rejects.toThrow(DbFileError);
  });

  it('Schlüsselwechsel überschreibt beide Slots', async () => {
    const store = new MemoryBlobStore();
    const alt = await key();
    const neu = await key();
    const f = new EncryptedDbFile(store, alt, 'produktiv');
    await f.save(utf8.encode('a'));
    await f.save(utf8.encode('b'));
    await f.rekey(neu, utf8.encode('c'));
    expect(utf8.decode((await new EncryptedDbFile(store, neu, 'produktiv').load())!)).toBe('c');
    await expect(new EncryptedDbFile(store, alt, 'produktiv').load()).rejects.toThrow(DbFileError);
  });

  it('Sicherungskopien liegen verschlüsselt im Unterordner', async () => {
    const store = new MemoryBlobStore();
    const k = await key();
    const f = new EncryptedDbFile(store, k, 'produktiv');
    const name = await f.writeSnapshot('vor-migration', sqliteHeader);
    expect(name).toBe('snapshots/produktiv-vor-migration.db.enc');
    const r = await openDbFile(k, 'snapshot|produktiv', (await store.read(name))!);
    expect(r.plain).toEqual(sqliteHeader);
  });

  it('echte SQLite-Datenbank: speichern, laden, Inhalt identisch', async () => {
    const db = await migratedDb();
    await db.run("INSERT INTO setting (key, value, updated_at) VALUES ('test', '\"wert\"', 'x')");
    const store = new MemoryBlobStore();
    const session = await openSession(newMasterSecret());
    const f = new EncryptedDbFile(store, session.dbKey, 'produktiv');
    await f.save(await db.exportBytes());
    const plain = await new EncryptedDbFile(store, session.dbKey, 'produktiv').load();
    const db2 = await memoryDb();
    await db2.importBytes(plain!);
    expect(await db2.query("SELECT value FROM setting WHERE key = 'test'")).toEqual([{ value: '"wert"' }]);
  });

  it('Datenbankschlüssel unterscheidet sich vom Datenschlüssel', async () => {
    const s = await openSession(newMasterSecret());
    const sealed = await sealDbFile(s.dbKey, 'produktiv', 1n, sqliteHeader);
    await expect(openDbFile(s.dataKey, 'produktiv', sealed)).rejects.toThrow();
  });
});

describe('Schlüsselbund-Datei', () => {
  const entry: KeyEntry = { v: 1, kind: 'passphrase', salt: 'AA==', wrapped: 'BB==', id: 'x', label: 'Passphrase', createdAt: '2026-12-08T00:00:00Z' };

  it('serialisiert und liest zurück', () => {
    expect(parseKeyring(serializeKeyring([entry]))).toEqual([entry]);
  });

  it('lehnt fremde oder beschädigte Inhalte ab', () => {
    expect(() => parseKeyring('{')).toThrow();
    expect(() => parseKeyring('{"format":"x","v":1,"entries":[]}')).toThrow();
    expect(() => parseKeyring(JSON.stringify({ format: 'myhome-keyring', v: 1, entries: [{ ...entry, kind: 'boese' }] }))).toThrow();
  });

  it('bevorzugt OPFS, fällt auf die lokale Kopie zurück', () => {
    const t = serializeKeyring([entry]);
    expect(pickKeyring(t, null).source).toBe('opfs');
    expect(pickKeyring('kaputt', t).source).toBe('local');
    expect(pickKeyring(null, t).source).toBe('local');
    expect(pickKeyring(null, null)).toEqual({ entries: [], source: 'keine' });
    expect(() => pickKeyring('kaputt', null)).toThrow();
  });
});
