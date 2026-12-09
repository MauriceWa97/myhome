import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Wartung & Reparaturen (Modul 25), Präfix mnt_. Fällige Wartungen als Kern-`task`, Kosten über die Haushaltsbuch-API. */
export const MAINTENANCE_MIGRATIONS: MigrationSet = {
  module: 'home.maintenance',
  migrations: [
    {
      version: 1,
      name: 'Wartungspläne, Wartungs- und Reparaturhistorie',
      sql: `
CREATE TABLE mnt_plan (${STD},
  item_id TEXT,
  title TEXT NOT NULL,
  every INTEGER NOT NULL CHECK (every BETWEEN 1 AND 999),
  unit TEXT NOT NULL CHECK (unit IN ('tage', 'wochen', 'monate', 'jahre')),
  basis TEXT NOT NULL DEFAULT 'erledigt' CHECK (basis IN ('erledigt', 'faellig')),
  next_due TEXT NOT NULL,
  last_done TEXT,
  task_id TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  instructions TEXT,
  notes TEXT);
CREATE INDEX mnt_plan_item ON mnt_plan(item_id);

CREATE TABLE mnt_log (${STD},
  plan_id TEXT,
  item_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('wartung', 'reparatur', 'reklamation')),
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  provider TEXT,
  cost_minor INTEGER,
  tx_id TEXT,
  coverage TEXT NOT NULL DEFAULT 'keine' CHECK (coverage IN ('keine', 'garantie', 'gewaehrleistung', 'versicherung', 'kulanz')),
  status TEXT NOT NULL DEFAULT 'erledigt' CHECK (status IN ('offen', 'in-bearbeitung', 'erledigt', 'abgelehnt')),
  resolved_on TEXT,
  description TEXT,
  notes TEXT);
CREATE INDEX mnt_log_item ON mnt_log(item_id);
CREATE INDEX mnt_log_plan ON mnt_log(plan_id);
`,
    },
  ],
};
