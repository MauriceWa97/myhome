import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Notfallzentrale (Modul 28), Präfix emg_. */
export const EMERGENCY_MIGRATIONS: MigrationSet = {
  module: 'home.emergency',
  migrations: [
    {
      version: 1,
      name: 'Notfallinformationen',
      sql: `
CREATE TABLE emg_entry (${STD},
  kind TEXT NOT NULL CHECK (kind IN ('kontakt', 'ort', 'info')),
  title TEXT NOT NULL,
  phone TEXT,
  detail TEXT,
  sort INTEGER NOT NULL DEFAULT 0);
`,
    },
  ],
};
