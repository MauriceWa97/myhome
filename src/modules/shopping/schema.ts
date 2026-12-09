import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Einkaufsliste (Modul 17), Präfix shop_. Produkte nur als Verweis auf die Vorräte (über deren API). */
export const SHOPPING_MIGRATIONS: MigrationSet = {
  module: 'household.shopping',
  migrations: [
    {
      version: 1,
      name: 'Einkaufslisten und Einträge',
      sql: `
CREATE TABLE shop_list (${STD},
  name TEXT NOT NULL,
  shop TEXT,
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'erledigt')),
  done_on TEXT,
  total_minor INTEGER,
  tx_id TEXT,
  notes TEXT);
CREATE TABLE shop_item (${STD},
  list_id TEXT NOT NULL REFERENCES shop_list(id),
  product_id TEXT,
  name TEXT NOT NULL,
  quantity TEXT,
  unit TEXT,
  category TEXT,
  checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
  price_minor INTEGER,
  source TEXT NOT NULL DEFAULT 'manuell' CHECK (source IN ('manuell', 'mindestbestand', 'rezept')),
  note TEXT,
  sort INTEGER NOT NULL DEFAULT 0);
CREATE INDEX shop_item_list ON shop_item(list_id);
`,
    },
  ],
};
