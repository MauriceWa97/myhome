import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Wäsche (Modul 15), Präfix lau_. Waschmittel sind Vorräte-Produkte (Kategorie „Waschmittel“), Mengen als Dezimaltext. */
export const LAUNDRY_MIGRATIONS: MigrationSet = {
  module: 'household.laundry',
  migrations: [
    {
      version: 1,
      name: 'Waschprogramme und Waschgänge',
      sql: `
CREATE TABLE lau_program (${STD},
  name TEXT NOT NULL,
  temperature INTEGER CHECK (temperature IS NULL OR temperature BETWEEN 0 AND 95),
  spin INTEGER CHECK (spin IS NULL OR spin BETWEEN 0 AND 2000),
  minutes INTEGER CHECK (minutes IS NULL OR minutes BETWEEN 1 AND 600),
  detergent_id TEXT,
  dose TEXT,
  softener_id TEXT,
  softener_dose TEXT,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  notes TEXT);
CREATE TABLE lau_run (${STD},
  program_id TEXT REFERENCES lau_program(id),
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ends_at TEXT,
  status TEXT NOT NULL DEFAULT 'laeuft' CHECK (status IN ('laeuft', 'trocknet', 'erledigt')),
  drying TEXT CHECK (drying IS NULL OR drying IN ('leine', 'trockner', 'keins')),
  load TEXT,
  detergent TEXT,
  used TEXT,
  missing TEXT,
  done_on TEXT,
  note TEXT);
CREATE INDEX lau_run_date ON lau_run(date);
CREATE INDEX lau_run_status ON lau_run(status);
`,
    },
  ],
};
