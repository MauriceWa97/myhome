/// <reference lib="webworker" />
import sqlite3InitModule, { type Sqlite3Static, type Database } from '@sqlite.org/sqlite-wasm';
import { SqliteEngine, openMemoryEngine } from './sqliteEngine';

type Req =
  | { id: number; op: 'open'; filename: string }
  | { id: number; op: 'query' | 'run'; sql: string; params?: unknown[] }
  | { id: number; op: 'batch'; statements: { sql: string; params?: unknown[] }[] }
  | { id: number; op: 'export' | 'info' | 'close' }
  | { id: number; op: 'import'; bytes: Uint8Array };

let sqlite3: Sqlite3Static | undefined;
let engine: SqliteEngine | undefined;

async function open(filename: string) {
  sqlite3 ??= await sqlite3InitModule();
  try {
    // opfs-sahpool: funktioniert ohne COOP/COEP-Header, Safari ab 16.4.
    const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'myhome-pool', initialCapacity: 8, preserveOnInitFailure: true });
    const make = (): Database => new pool.OpfsSAHPoolDb(filename);
    engine = new SqliteEngine(sqlite3, make(), { vfs: 'opfs-sahpool', persistent: true, filename }, async (bytes) => {
      await pool.importDb(filename, bytes);
      return make();
    });
  } catch (err) {
    console.warn('OPFS nicht verfügbar, nutze flüchtige In-Memory-Datenbank', err);
    engine = openMemoryEngine(sqlite3, filename);
  }
}

self.onmessage = async (ev: MessageEvent<Req>) => {
  const req = ev.data;
  try {
    let result: unknown;
    if (req.op === 'open') {
      engine?.close();
      await open(req.filename);
      result = engine!.info();
    } else {
      if (!engine) throw new Error('Datenbank nicht geöffnet');
      switch (req.op) {
        case 'query': result = engine.query(req.sql, req.params as never); break;
        case 'run': engine.run(req.sql, req.params as never); break;
        case 'batch': engine.batch(req.statements as never); break;
        case 'export': result = engine.exportBytes(); break;
        case 'import': await engine.importBytes(req.bytes); break;
        case 'info': result = engine.info(); break;
        case 'close': engine.close(); engine = undefined; break;
      }
    }
    (self as unknown as Worker).postMessage({ id: req.id, ok: true, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
