import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Kalender (Modul 08), Präfix cal_. Nur eigene Termine; abgeleitete Einträge werden zur Laufzeit über Modul-APIs gelesen. */
export const CALENDAR_MIGRATIONS: MigrationSet = {
  module: 'org.calendar',
  migrations: [
    {
      version: 1,
      name: 'Eigene Termine',
      sql: `
CREATE TABLE cal_event (${STD},
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  start_time TEXT,
  end_time TEXT,
  location TEXT,
  repeat TEXT,
  repeat_until TEXT,
  reminder_minutes INTEGER,
  notes TEXT);
CREATE INDEX cal_event_start ON cal_event(start_date);
`,
    },
  ],
};
