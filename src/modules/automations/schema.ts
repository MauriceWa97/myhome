import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Automatisierungen (Modul 24), Präfix sa_. Szenen, Regeln (Auslöser/Bedingungen/Aktionen als JSON), Ausführungshistorie. */
export const AUTOMATION_MIGRATIONS: MigrationSet = {
  module: 'smarthome.automations',
  migrations: [
    {
      version: 1,
      name: 'Szenen, Regeln, Ausführungen',
      sql: `
CREATE TABLE sa_scene (${STD},
  name TEXT NOT NULL,
  actions TEXT NOT NULL DEFAULT '[]',
  notes TEXT);
CREATE TABLE sa_rule (${STD},
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  trigger TEXT NOT NULL,
  conditions TEXT NOT NULL DEFAULT '[]',
  actions TEXT NOT NULL DEFAULT '[]',
  last_run_at TEXT,
  notes TEXT);
CREATE TABLE sa_run (${STD},
  rule_id TEXT REFERENCES sa_rule(id),
  scene_id TEXT REFERENCES sa_scene(id),
  at TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('ausfuehrung', 'trockenlauf')),
  trigger TEXT,
  result TEXT NOT NULL CHECK (result IN ('ok', 'teilweise', 'uebersprungen', 'abgelehnt', 'fehler')),
  details TEXT NOT NULL DEFAULT '[]');
CREATE INDEX sa_run_rule ON sa_run(rule_id, at);
CREATE INDEX sa_run_scene ON sa_run(scene_id, at);
`,
    },
  ],
};
