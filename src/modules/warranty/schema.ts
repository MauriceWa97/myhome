import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/**
 * Garantie & Gewährleistung (Modul 12), Präfix war_. Bewusst getrennte Tabellen:
 * Garantie ist ein freiwilliges Versprechen (meist Hersteller), Gewährleistung das gesetzliche Mängelrecht gegenüber dem Verkäufer.
 * Fristen zusätzlich als Kern-`deadline` mit Herleitung.
 */
export const WARRANTY_MIGRATIONS: MigrationSet = {
  module: 'home.warranty',
  migrations: [
    {
      version: 1,
      name: 'Garantien, Gewährleistung',
      sql: `
CREATE TABLE war_guarantee (${STD},
  item_id TEXT NOT NULL,
  label TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'hersteller' CHECK (kind IN ('hersteller', 'haendler', 'verlaengert')),
  provider TEXT,
  start_date TEXT NOT NULL,
  months INTEGER NOT NULL CHECK (months BETWEEN 1 AND 600),
  manual_end TEXT,
  manual_note TEXT,
  conditions TEXT,
  registration_required INTEGER NOT NULL DEFAULT 0,
  registered_on TEXT,
  cost_minor INTEGER,
  notes TEXT);
CREATE INDEX war_guarantee_item ON war_guarantee(item_id);

CREATE TABLE war_statutory (${STD},
  item_id TEXT NOT NULL,
  label TEXT NOT NULL,
  seller TEXT,
  handover_date TEXT NOT NULL,
  months INTEGER NOT NULL DEFAULT 24 CHECK (months IN (12, 24)),
  is_used INTEGER NOT NULL DEFAULT 0,
  manual_end TEXT,
  manual_note TEXT,
  notes TEXT);
CREATE INDEX war_statutory_item ON war_statutory(item_id);
`,
    },
  ],
};
