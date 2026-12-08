import type { Sqlite3Static, Database } from '@sqlite.org/sqlite-wasm';
import type { DatabaseInfo, Row, SqlValue, Statement } from './types';

/**
 * Synchrone Ausführungsschicht über der SQLite-oo1-API.
 * Wird im Worker (Browser) und direkt in Node-Tests verwendet.
 */
export class SqliteEngine {
  constructor(
    private readonly sqlite3: Sqlite3Static,
    private db: Database,
    private readonly meta: Omit<DatabaseInfo, 'sqliteVersion'>,
    private readonly reopen: (bytes: Uint8Array) => Promise<Database>,
  ) {
    this.configure();
  }

  private configure() {
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  query(sql: string, params: SqlValue[] = []): Row[] {
    return this.db.exec({ sql, bind: params, rowMode: 'object', returnValue: 'resultRows' }) as Row[];
  }

  run(sql: string, params: SqlValue[] = []): void {
    this.db.exec({ sql, bind: params.length ? params : undefined });
  }

  batch(statements: Statement[]): void {
    this.db.transaction(() => {
      for (const s of statements) {
        this.db.exec({ sql: s.sql, bind: s.params && s.params.length ? s.params : undefined });
      }
    });
  }

  exportBytes(): Uint8Array {
    return this.sqlite3.capi.sqlite3_js_db_export(this.db);
  }

  async importBytes(bytes: Uint8Array): Promise<void> {
    const header = new TextDecoder().decode(bytes.subarray(0, 15));
    if (header !== 'SQLite format 3') throw new Error('Keine gültige SQLite-Datenbank');
    this.db.close();
    this.db = await this.reopen(bytes);
    this.configure();
    const check = this.query('PRAGMA integrity_check');
    if (check[0]?.integrity_check !== 'ok') throw new Error('Integritätsprüfung nach Import fehlgeschlagen');
  }

  /** Anzahl aller Änderungen seit dem Öffnen (sqlite3_total_changes64). */
  totalChanges(): bigint {
    return this.db.changes(true, true);
  }

  info(): DatabaseInfo {
    return { ...this.meta, sqliteVersion: this.sqlite3.version.libVersion };
  }

  close(): void {
    this.db.close();
  }
}

/**
 * Öffnet eine In-Memory-Datenbank. Im Browser wird sie vom Worker verschlüsselt
 * gespeichert (`persistent`); in Tests bleibt sie flüchtig.
 */
export function openMemoryEngine(sqlite3: Sqlite3Static, filename = ':memory:', persistent = false): SqliteEngine {
  const open = async (bytes?: Uint8Array) => {
    const db = new sqlite3.oo1.DB(':memory:', 'c');
    if (bytes) {
      const p = sqlite3.wasm.allocFromTypedArray(bytes);
      const capi = sqlite3.capi;
      const rc = capi.sqlite3_deserialize(
        db.pointer!,
        'main',
        p,
        bytes.byteLength,
        bytes.byteLength,
        capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE,
      );
      db.checkRc(rc);
    }
    return db;
  };
  const db = new sqlite3.oo1.DB(':memory:', 'c');
  return new SqliteEngine(sqlite3, db, { vfs: persistent ? 'opfs-verschluesselt' : 'memory', persistent, filename }, (b) => open(b));
}
