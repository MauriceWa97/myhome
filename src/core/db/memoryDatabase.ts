import type { SqlDatabase, SqlValue, Statement } from './types';
import type { SqliteEngine } from './sqliteEngine';

/** Adapter: synchrone Engine → asynchrones SqlDatabase-Port (Tests, Fallback). */
export class EngineDatabase implements SqlDatabase {
  constructor(private readonly engine: SqliteEngine) {}
  async query<T>(sql: string, params?: SqlValue[]) {
    return this.engine.query(sql, params) as T[];
  }
  async run(sql: string, params?: SqlValue[]) {
    this.engine.run(sql, params);
  }
  async batch(statements: Statement[]) {
    this.engine.batch(statements);
  }
  async exportBytes() {
    return this.engine.exportBytes();
  }
  async importBytes(bytes: Uint8Array) {
    await this.engine.importBytes(bytes);
  }
  async info() {
    return this.engine.info();
  }
  async close() {
    this.engine.close();
  }
}
