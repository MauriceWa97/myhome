export type SqlValue = string | number | null | Uint8Array;
export type Row = Record<string, SqlValue>;
export interface Statement {
  sql: string;
  params?: SqlValue[];
}

export interface DatabaseInfo {
  sqliteVersion: string;
  /** 'opfs-verschluesselt': im Speicher, verschlüsselt in OPFS abgelegt. */
  vfs: 'opfs-verschluesselt' | 'memory';
  persistent: boolean;
  filename: string;
}

/**
 * Port für die Datenbank. Alle Zugriffe sind asynchron, weil die Datenbank im Browser
 * in einem Worker läuft (OPFS-Zugriff ist nur dort synchron möglich).
 */
export interface SqlDatabase {
  query<T = Row>(sql: string, params?: SqlValue[]): Promise<T[]>;
  run(sql: string, params?: SqlValue[]): Promise<void>;
  /** Führt alle Anweisungen atomar in einer Transaktion aus. */
  batch(statements: Statement[]): Promise<void>;
  exportBytes(): Promise<Uint8Array>;
  /** Ersetzt die komplette Datenbank durch die übergebenen Bytes. */
  importBytes(bytes: Uint8Array): Promise<void>;
  info(): Promise<DatabaseInfo>;
  close(): Promise<void>;
}
