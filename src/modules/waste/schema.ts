import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Abfallkalender (Modul 19), Präfix waste_. */
export const WASTE_MIGRATIONS: MigrationSet = {
  module: 'org.waste',
  migrations: [
    {
      version: 1,
      name: 'Abfallarten, Abfuhrtermine',
      sql: `
CREATE TABLE waste_type (${STD},
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'grau',
  rule_start TEXT,
  rule_weeks INTEGER CHECK (rule_weeks IS NULL OR rule_weeks BETWEEN 1 AND 52),
  rule_until TEXT,
  remind INTEGER NOT NULL DEFAULT 1,
  notes TEXT);
CREATE TABLE waste_pickup (${STD},
  type_id TEXT NOT NULL REFERENCES waste_type(id),
  date TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('manuell', 'import', 'ausfall')),
  import_uid TEXT,
  note TEXT);
CREATE INDEX waste_pickup_date ON waste_pickup(date);
`,
    },
  ],
};
