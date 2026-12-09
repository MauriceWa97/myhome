import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Reinigung (Modul 14), Präfix cln_. Fällige Routinen als Kern-Aufgabe; Reinigungsmittel als Vorräte-Produkte. */
export const CLEANING_MIGRATIONS: MigrationSet = {
  module: 'household.cleaning',
  migrations: [
    {
      version: 1,
      name: 'Putzroutinen und Verlauf',
      sql: `
CREATE TABLE cln_routine (${STD},
  room_id TEXT,
  title TEXT NOT NULL,
  every INTEGER NOT NULL CHECK (every BETWEEN 1 AND 999),
  unit TEXT NOT NULL CHECK (unit IN ('tage', 'wochen', 'monate', 'jahre')),
  basis TEXT NOT NULL DEFAULT 'erledigt' CHECK (basis IN ('erledigt', 'faellig')),
  next_due TEXT NOT NULL,
  last_done TEXT,
  task_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  minutes INTEGER,
  supplies TEXT,
  instructions TEXT);
CREATE TABLE cln_log (${STD},
  routine_id TEXT NOT NULL REFERENCES cln_routine(id),
  date TEXT NOT NULL,
  minutes INTEGER,
  note TEXT);
CREATE INDEX cln_log_routine ON cln_log(routine_id, date);
`,
    },
  ],
};
