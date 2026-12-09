import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Mietwohnung (Modul 26), Präfix lease_. Wohnung = Kern-`residence`; Fristen als Kern-`deadline`. */
export const LEASE_MIGRATIONS: MigrationSet = {
  module: 'home.lease',
  migrations: [
    {
      version: 1,
      name: 'Mietvertrag, Mietänderungen, Nebenkostenabrechnungen, Mängel, Schriftverkehr',
      sql: `
CREATE TABLE lease_contract (${STD},
  residence_id TEXT NOT NULL,
  landlord TEXT NOT NULL,
  landlord_contact TEXT,
  manager TEXT,
  manager_contact TEXT,
  start_date TEXT NOT NULL,
  fixed_until TEXT,
  ended_on TEXT,
  deposit_minor INTEGER,
  deposit_paid_on TEXT,
  deposit_form TEXT CHECK (deposit_form IN ('konto', 'bar', 'buergschaft', 'sonstiges')),
  deposit_note TEXT,
  deposit_returned_minor INTEGER,
  deposit_returned_on TEXT,
  rent_kind TEXT NOT NULL DEFAULT 'normal' CHECK (rent_kind IN ('normal', 'staffel', 'index')),
  recurrence_id TEXT,
  notes TEXT);
CREATE INDEX lease_contract_res ON lease_contract(residence_id);

CREATE TABLE lease_rent (${STD},
  contract_id TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  cold_minor INTEGER NOT NULL,
  utilities_minor INTEGER NOT NULL DEFAULT 0,
  heating_minor INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT 'vertrag' CHECK (reason IN ('vertrag', 'erhoehung', 'staffel', 'index', 'vorauszahlung', 'minderung', 'sonstiges')),
  note TEXT);
CREATE INDEX lease_rent_contract ON lease_rent(contract_id, valid_from);

CREATE TABLE lease_statement (${STD},
  contract_id TEXT NOT NULL,
  period_from TEXT NOT NULL,
  period_to TEXT NOT NULL,
  received_on TEXT NOT NULL,
  costs_minor INTEGER NOT NULL,
  prepaid_minor INTEGER NOT NULL,
  due_on TEXT,
  settled_on TEXT,
  tx_id TEXT,
  objection_sent_on TEXT,
  notes TEXT);

CREATE TABLE lease_defect (${STD},
  contract_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  room_id TEXT,
  noticed_on TEXT NOT NULL,
  reported_on TEXT,
  fix_by TEXT,
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'gemeldet', 'in-bearbeitung', 'behoben', 'abgelehnt')),
  fixed_on TEXT,
  reduction_note TEXT,
  notes TEXT);

CREATE TABLE lease_letter (${STD},
  contract_id TEXT NOT NULL,
  date TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('ein', 'aus')),
  channel TEXT NOT NULL DEFAULT 'brief' CHECK (channel IN ('brief', 'einschreiben', 'email', 'telefon', 'persoenlich', 'portal')),
  subject TEXT NOT NULL,
  summary TEXT,
  answer_by TEXT,
  answered_on TEXT);
`,
    },
  ],
};
