import type { SqlDatabase } from './db/types';
import { nowIso } from './ids';

export class Settings {
  constructor(private readonly db: SqlDatabase) {}

  async get<T>(key: string, fallback: T): Promise<T> {
    const rows = await this.db.query<{ value: string }>('SELECT value FROM setting WHERE key = ?', [key]);
    if (!rows[0]) return fallback;
    try {
      return JSON.parse(rows[0].value) as T;
    } catch {
      return fallback;
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    await this.db.run(
      'INSERT INTO setting (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      [key, JSON.stringify(value), nowIso()],
    );
  }
}
