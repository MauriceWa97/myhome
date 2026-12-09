/// <reference lib="webworker" />
import sqlite3InitModule, { type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { SqliteEngine, openMemoryEngine } from './sqliteEngine';
import { EncryptedDbFile, MemoryBlobStore, type BlobStore } from './encryptedFile';
import { OpfsBlobStore, opfsEntryExists, removeOpfsEntry } from './opfsStore';
import { utf8 } from '../crypto/encoding';

/**
 * Datenbank-Worker (ARCHITEKTUR.md §5, SICHERHEITSKONZEPT.md §4).
 * Die SQLite-Datenbank liegt nur im Arbeitsspeicher. Nach jeder Änderung wird sie
 * exportiert, mit AES-256-GCM verschlüsselt und in einen von zwei Slots im OPFS
 * geschrieben. Unverschlüsselte Datenbankdateien werden nie gespeichert.
 */

type Req =
  | { id: number; op: 'open'; dataspace: string; key: CryptoKey }
  | { id: number; op: 'query' | 'run'; sql: string; params?: unknown[] }
  | { id: number; op: 'batch'; statements: { sql: string; params?: unknown[] }[] }
  | { id: number; op: 'export' | 'info' | 'close' | 'legacyRead' | 'legacyRemove' }
  | { id: number; op: 'textRead'; name: string }
  | { id: number; op: 'textWrite'; name: string; text: string }
  | { id: number; op: 'import'; bytes: Uint8Array }
  | { id: number; op: 'snapshot'; name: string }
  | { id: number; op: 'rekey'; key: CryptoKey }
  | { id: number; op: 'blobRead' | 'blobRemove' | 'blobList'; name: string }
  | { id: number; op: 'blobWrite'; name: string; bytes: Uint8Array };

/** Nur einfache Dateinamen bzw. ein Unterordner, kein Verlassen des App-Ordners. */
function safeName(name: string) {
  if (!/^[a-z0-9._-]+(\/[a-z0-9._-]+){0,2}$/i.test(name) || name.includes('..')) throw new Error('Ungültiger Dateiname');
  return name;
}

const LEGACY_POOL = 'myhome-pool';
const LEGACY_FILES = { produktiv: '/myhome-produktiv.sqlite3', simulation: '/myhome-simulation.sqlite3' } as const;

let sqlite3: Sqlite3Static | undefined;
let store: BlobStore | undefined;
let persistent = false;
let engine: SqliteEngine | undefined;
let file: EncryptedDbFile | undefined;
let lastChanges = 0n;

async function getStore(): Promise<BlobStore> {
  if (store) return store;
  try {
    store = await OpfsBlobStore.open();
    persistent = true;
  } catch (err) {
    console.warn('OPFS nicht verfügbar, Daten werden nicht dauerhaft gespeichert', err);
    store = new MemoryBlobStore();
    persistent = false;
  }
  return store;
}

async function open(dataspace: string, key: CryptoKey) {
  sqlite3 ??= await sqlite3InitModule();
  const s = await getStore();
  file = new EncryptedDbFile(s, key, dataspace);
  const plain = await file.load();
  engine = openMemoryEngine(sqlite3, `${dataspace} (verschlüsselt)`, persistent);
  if (plain) await engine.importBytes(plain);
  lastChanges = engine.totalChanges();
}

/** Speichert verschlüsselt, wenn sich seit dem letzten Speichern etwas geändert hat. */
async function persist(force = false) {
  if (!engine || !file) return;
  const now = engine.totalChanges();
  if (!force && now === lastChanges) return;
  await file.save(engine.exportBytes());
  lastChanges = now;
}

async function legacyRead() {
  if (!(await opfsEntryExists(`.${LEGACY_POOL}`))) return null;
  sqlite3 ??= await sqlite3InitModule();
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: LEGACY_POOL, initialCapacity: 8, preserveOnInitFailure: true });
  const names = pool.getFileNames();
  const files: Record<string, Uint8Array> = {};
  for (const [ds, fn] of Object.entries(LEGACY_FILES)) if (names.includes(fn)) files[ds] = pool.exportFile(fn);
  let keyring: { kind: string; label: string; data: string }[] = [];
  if (files.produktiv) {
    const tmp = openMemoryEngine(sqlite3, 'altbestand', false);
    await tmp.importBytes(files.produktiv);
    try {
      keyring = tmp.query("SELECT kind, label, data FROM keyring ORDER BY created_at") as typeof keyring;
    } catch {
      keyring = [];
    }
    tmp.close();
  }
  pool.pauseVfs();
  return { files, keyring };
}

async function legacyRemove() {
  const a = await removeOpfsEntry(`.${LEGACY_POOL}`);
  const b = await removeOpfsEntry('snapshots'); // unverschlüsselte Sicherungskopien aus Version 0.1
  return a || b;
}

async function handle(req: Req): Promise<unknown> {
  switch (req.op) {
    case 'open':
      engine?.close();
      await open(req.dataspace, req.key);
      return engine!.info();
    case 'textRead': {
      const b = await (await getStore()).read(safeName(req.name));
      return b ? utf8.decode(b) : null;
    }
    case 'textWrite':
      await (await getStore()).write(safeName(req.name), utf8.encode(req.text));
      return undefined;
    case 'blobRead':
      return (await getStore()).read(safeName(req.name));
    case 'blobWrite':
      await (await getStore()).write(safeName(req.name), req.bytes);
      return undefined;
    case 'blobRemove':
      await (await getStore()).remove(safeName(req.name));
      return undefined;
    case 'blobList': {
      const s = await getStore();
      return s.list ? s.list(safeName(req.name)) : [];
    }
    case 'legacyRead':
      return legacyRead();
    case 'legacyRemove':
      return legacyRemove();
  }
  if (!engine || !file) throw new Error('Datenbank nicht geöffnet');
  switch (req.op) {
    case 'query': {
      const r = engine.query(req.sql, req.params as never);
      await persist();
      return r;
    }
    case 'run':
      engine.run(req.sql, req.params as never);
      await persist();
      return undefined;
    case 'batch':
      engine.batch(req.statements as never);
      await persist();
      return undefined;
    case 'export':
      return engine.exportBytes();
    case 'import':
      await engine.importBytes(req.bytes);
      await persist(true);
      lastChanges = engine.totalChanges();
      return undefined;
    case 'snapshot':
      return file.writeSnapshot(req.name, engine.exportBytes());
    case 'rekey':
      await file.rekey(req.key, engine.exportBytes());
      return undefined;
    case 'info':
      return engine.info();
    case 'close':
      await persist();
      engine.close();
      engine = undefined;
      file = undefined;
      return undefined;
  }
}

// Anfragen strikt nacheinander abarbeiten, damit Speichervorgänge sich nie überholen.
let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (ev: MessageEvent<Req>) => {
  const req = ev.data;
  queue = queue.then(async () => {
    try {
      const result = await handle(req);
      (self as unknown as Worker).postMessage({ id: req.id, ok: true, result });
    } catch (err) {
      (self as unknown as Worker).postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
};
