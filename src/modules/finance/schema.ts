import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/**
 * Haushaltsbuch (Modul 02), DATENMODELL.md §3.
 * Beträge als ganzzahlige Cent (amount_minor). Ausgaben negativ, Einnahmen positiv.
 * Umbuchungen: zwei Buchungen mit gleicher transfer_group_id (Summe 0), nie Einnahme/Ausgabe.
 */
export const LEDGER_MIGRATIONS: MigrationSet = {
  module: 'finance.ledger',
  migrations: [
    {
      version: 1,
      name: 'Konten, Kategorien, Buchungen',
      sql: `
CREATE TABLE fin_account (${STD},
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('giro', 'bargeld', 'spar', 'depot', 'kreditkarte', 'sonstiges')),
  currency TEXT NOT NULL DEFAULT 'EUR' CHECK (currency = 'EUR'),
  opening_balance_minor INTEGER NOT NULL DEFAULT 0,
  opening_date TEXT NOT NULL,
  institution TEXT, iban_last4 TEXT, notes TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);

CREATE TABLE fin_category (${STD},
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ausgabe', 'einnahme')),
  parent_id TEXT, color TEXT, is_tax_relevant INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);

CREATE TABLE fin_transaction (${STD},
  account_id TEXT NOT NULL,
  booking_date TEXT NOT NULL,
  value_date TEXT,
  amount_minor INTEGER NOT NULL,
  counterparty TEXT, purpose TEXT, category_id TEXT,
  status TEXT NOT NULL DEFAULT 'tatsaechlich' CHECK (status IN ('geplant', 'tatsaechlich')),
  transfer_group_id TEXT, import_hash TEXT, recurrence_id TEXT,
  is_tax_relevant INTEGER NOT NULL DEFAULT 0, notes TEXT,
  CHECK (transfer_group_id IS NULL OR category_id IS NULL));
CREATE INDEX fin_tx_account_date ON fin_transaction(account_id, booking_date);
CREATE INDEX fin_tx_date ON fin_transaction(booking_date);
CREATE INDEX fin_tx_transfer ON fin_transaction(transfer_group_id);
CREATE INDEX fin_tx_import ON fin_transaction(import_hash);
`,
    },
    {
      version: 2,
      name: 'Herkunft der Kategorie (manuell/Regel) mit Begründung',
      sql: `
ALTER TABLE fin_transaction ADD COLUMN category_source TEXT CHECK (category_source IS NULL OR category_source IN ('manuell', 'regel'));
ALTER TABLE fin_transaction ADD COLUMN category_reason TEXT;
ALTER TABLE fin_transaction ADD COLUMN category_rule_id TEXT;
UPDATE fin_transaction SET category_source = 'manuell', category_reason = 'Manuell zugeordnet' WHERE category_id IS NOT NULL;
CREATE INDEX fin_tx_category ON fin_transaction(category_id);
`,
    },
    {
      version: 3,
      name: 'CSV-Import: Importläufe',
      sql: `
CREATE TABLE fin_import_batch (${STD},
  account_id TEXT NOT NULL, file_name TEXT NOT NULL, profile TEXT,
  rows_total INTEGER NOT NULL, rows_imported INTEGER NOT NULL, rows_duplicate INTEGER NOT NULL, rows_skipped INTEGER NOT NULL);
ALTER TABLE fin_transaction ADD COLUMN import_batch_id TEXT;
CREATE INDEX fin_tx_batch ON fin_transaction(import_batch_id);
`,
    },
    {
      version: 4,
      name: 'Wiederkehrende Buchungen',
      sql: `
CREATE TABLE fin_recurrence (${STD},
  account_id TEXT NOT NULL,
  to_account_id TEXT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor <> 0),
  counterparty TEXT, purpose TEXT, category_id TEXT,
  interval TEXT NOT NULL CHECK (interval IN ('woechentlich', 'monatlich', 'quartalsweise', 'halbjaehrlich', 'jaehrlich')),
  start_date TEXT NOT NULL, end_date TEXT,
  next_date TEXT,
  auto_book INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  CHECK (to_account_id IS NULL OR (amount_minor > 0 AND category_id IS NULL)));
CREATE INDEX fin_tx_recurrence ON fin_transaction(recurrence_id, booking_date);
`,
    },
  ],
};
