import type { SqlDatabase } from './db/types';
import { nowIso } from './ids';

export type LogLevel = 'debug' | 'info' | 'warnung' | 'fehler';
export interface LogEntry { at: string; level: LogLevel; module: string; event: string; detail?: string }

/**
 * Strukturiertes Protokoll ohne personenbezogene Inhalte (nur Codes/IDs).
 * Ringpuffer im Speicher, persistiert in app_log (max. 500 Einträge).
 */
class Logger {
  private buffer: LogEntry[] = [];
  private db: SqlDatabase | null = null;

  attach(db: SqlDatabase | null) {
    this.db = db;
  }

  log(level: LogLevel, module: string, event: string, detail?: string) {
    const e: LogEntry = { at: nowIso(), level, module, event, detail };
    this.buffer.push(e);
    if (this.buffer.length > 200) this.buffer.shift();
    if (level === 'fehler') console.error(`[${module}] ${event}`, detail ?? '');
    const db = this.db;
    if (db && level !== 'debug') {
      db.batch([
        { sql: 'INSERT INTO app_log (at, level, module, event, detail) VALUES (?, ?, ?, ?, ?)', params: [e.at, level, module, event, detail ?? null] },
        { sql: 'DELETE FROM app_log WHERE id <= (SELECT MAX(id) - 500 FROM app_log)' },
      ]).catch(() => undefined);
    }
  }

  info = (m: string, e: string, d?: string) => this.log('info', m, e, d);
  warn = (m: string, e: string, d?: string) => this.log('warnung', m, e, d);
  error = (m: string, e: string, d?: string) => this.log('fehler', m, e, d);

  async entries(): Promise<LogEntry[]> {
    if (!this.db) return [...this.buffer].reverse();
    return this.db.query<LogEntry>('SELECT at, level, module, event, detail FROM app_log ORDER BY id DESC LIMIT 200');
  }
}

export const logger = new Logger();
