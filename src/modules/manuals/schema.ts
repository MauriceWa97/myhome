import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Bedienungsanleitungen & Pflege (Modul 13), Präfix man_. Die Anleitung selbst ist ein Kern-`document` mit Link item → document (anleitung). */
export const MANUAL_MIGRATIONS: MigrationSet = {
  module: 'home.manuals',
  migrations: [
    {
      version: 1,
      name: 'Pflegehinweise und Kundendienst',
      sql: `
CREATE TABLE man_care (${STD},
  item_id TEXT NOT NULL,
  label TEXT NOT NULL,
  care TEXT,
  support_phone TEXT,
  support_url TEXT,
  manual_url TEXT);
CREATE UNIQUE INDEX man_care_item ON man_care(item_id) WHERE deleted_at IS NULL;
`,
    },
  ],
};
