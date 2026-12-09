import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/**
 * Versicherungen (Modul 05), Präfix ins_. Eine Police erweitert einen Vertrag aus Modul 04 (1:1);
 * Laufzeit, Beitrag und Kündigungsfrist verwaltet ausschließlich die Verträge-API.
 */
export const INSURANCE_MIGRATIONS: MigrationSet = {
  module: 'contracts.insurance',
  migrations: [
    {
      version: 1,
      name: 'Policen, Schadensfälle',
      sql: `
CREATE TABLE ins_policy (${STD},
  contract_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  policy_no TEXT,
  insured_sum_minor INTEGER,
  deductible_minor INTEGER,
  coverage TEXT,
  hotline TEXT,
  claim_contact TEXT,
  notes TEXT);
CREATE UNIQUE INDEX ins_policy_contract ON ins_policy(contract_id) WHERE deleted_at IS NULL;

CREATE TABLE ins_claim (${STD},
  policy_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  occurred_on TEXT NOT NULL,
  reported_on TEXT,
  claim_no TEXT,
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'gemeldet', 'in_bearbeitung', 'reguliert', 'abgelehnt', 'zurueckgezogen')),
  damage_minor INTEGER,
  paid_minor INTEGER,
  paid_on TEXT,
  transaction_id TEXT,
  closed_on TEXT,
  last_contact_on TEXT,
  notes TEXT);
CREATE INDEX ins_claim_policy ON ins_claim(policy_id);
`,
    },
  ],
};
