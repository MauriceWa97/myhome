import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Verträge & Abos (Modul 04), Präfix con_. Kündigungsfristen landen als Kern-Entität `deadline`. */
export const CONTRACT_MIGRATIONS: MigrationSet = {
  module: 'contracts.contracts',
  migrations: [
    {
      version: 1,
      name: 'Verträge, Preisverlauf',
      sql: `
CREATE TABLE con_contract (${STD},
  name TEXT NOT NULL,
  provider TEXT,
  category TEXT NOT NULL DEFAULT 'sonstiges',
  contract_no TEXT, customer_no TEXT,
  start_date TEXT NOT NULL,
  min_term_months INTEGER NOT NULL DEFAULT 0 CHECK (min_term_months BETWEEN 0 AND 600),
  renewal TEXT NOT NULL CHECK (renewal IN ('verlaengerung', 'unbefristet', 'keine')),
  renewal_months INTEGER,
  notice_value INTEGER NOT NULL DEFAULT 0,
  notice_unit TEXT NOT NULL DEFAULT 'monate' CHECK (notice_unit IN ('tage', 'wochen', 'monate')),
  to_month_end INTEGER NOT NULL DEFAULT 0,
  is_consumer INTEGER NOT NULL DEFAULT 1,
  cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (cost_minor >= 0),
  cost_interval TEXT NOT NULL DEFAULT 'monatlich' CHECK (cost_interval IN ('woechentlich', 'monatlich', 'quartalsweise', 'halbjaehrlich', 'jaehrlich')),
  account_id TEXT, recurrence_id TEXT, ledger_category_id TEXT,
  status TEXT NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv', 'gekuendigt', 'beendet')),
  cancelled_on TEXT, cancellation_confirmed INTEGER NOT NULL DEFAULT 0, end_date TEXT,
  manual_deadline TEXT, manual_end TEXT, manual_note TEXT,
  reminder_days INTEGER NOT NULL DEFAULT 30 CHECK (reminder_days BETWEEN 1 AND 365),
  cancel_address TEXT, notes TEXT);
CREATE INDEX con_contract_status ON con_contract(status);

CREATE TABLE con_price (${STD},
  contract_id TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  cost_minor INTEGER NOT NULL CHECK (cost_minor >= 0),
  note TEXT);
CREATE INDEX con_price_contract ON con_price(contract_id, valid_from);
`,
    },
  ],
};
