import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/**
 * Finanzplanung (Modul 03), Präfix plan_. Liest Buchungen nur über die Haushaltsbuch-API.
 * Beträge als ganzzahlige Cent.
 */
export const PLANNING_MIGRATIONS: MigrationSet = {
  module: 'finance.planning',
  migrations: [
    {
      version: 1,
      name: 'Budgets, Sparziele und Rücklagentöpfe',
      sql: `
CREATE TABLE plan_budget (${STD},
  category_id TEXT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  warn_percent INTEGER NOT NULL DEFAULT 80 CHECK (warn_percent BETWEEN 1 AND 100),
  is_active INTEGER NOT NULL DEFAULT 1, notes TEXT);
CREATE INDEX plan_budget_category ON plan_budget(category_id);

CREATE TABLE plan_goal (${STD},
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sparziel', 'ruecklage')),
  target_minor INTEGER NOT NULL CHECK (target_minor > 0),
  target_date TEXT,
  monthly_minor INTEGER CHECK (monthly_minor IS NULL OR monthly_minor >= 0),
  account_id TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, notes TEXT);

CREATE TABLE plan_goal_entry (${STD},
  goal_id TEXT NOT NULL,
  entry_date TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor <> 0),
  notes TEXT);
CREATE INDEX plan_goal_entry_goal ON plan_goal_entry(goal_id, entry_date);
`,
    },
    {
      version: 2,
      name: 'Vermögenswerte und Verbindlichkeiten mit manuellen Wertständen',
      sql: `
CREATE TABLE plan_asset (${STD},
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('depot', 'altersvorsorge', 'immobilie', 'fahrzeug', 'sonstiges', 'kredit')),
  institution TEXT, notes TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);

CREATE TABLE plan_asset_value (${STD},
  asset_id TEXT NOT NULL,
  value_date TEXT NOT NULL,
  value_minor INTEGER NOT NULL CHECK (value_minor >= 0),
  source TEXT NOT NULL DEFAULT 'manuell' CHECK (source IN ('manuell', 'gerät', 'simuliert')),
  notes TEXT);
CREATE INDEX plan_asset_value_asset ON plan_asset_value(asset_id, value_date);
`,
    },
  ],
};
