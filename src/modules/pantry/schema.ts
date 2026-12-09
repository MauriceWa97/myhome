import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/**
 * Lebensmittel & Vorräte (Modul 16), Präfix pan_. Mengen als Dezimaltext in der Einheit des Produkts.
 * MHD (best_before) und Verbrauchsdatum (use_by) sind getrennte Felder (Regel 4).
 */
export const PANTRY_MIGRATIONS: MigrationSet = {
  module: 'household.pantry',
  migrations: [
    {
      version: 1,
      name: 'Produkte, Bestände, Verbrauch',
      sql: `
CREATE TABLE pan_product (${STD},
  name TEXT NOT NULL,
  barcode TEXT,
  category TEXT,
  unit TEXT NOT NULL DEFAULT 'Stück',
  location TEXT NOT NULL DEFAULT 'vorrat' CHECK (location IN ('kuehlschrank', 'gefrierschrank', 'vorrat', 'sonstiges')),
  min_qty TEXT,
  opened_days INTEGER,
  price_minor INTEGER,
  price_qty TEXT,
  price_on TEXT,
  notes TEXT);
CREATE INDEX pan_product_barcode ON pan_product(barcode);
CREATE TABLE pan_stock (${STD},
  product_id TEXT NOT NULL REFERENCES pan_product(id),
  location TEXT NOT NULL CHECK (location IN ('kuehlschrank', 'gefrierschrank', 'vorrat', 'sonstiges')),
  quantity TEXT NOT NULL,
  best_before TEXT,
  use_by TEXT,
  opened_on TEXT,
  frozen_on TEXT,
  added_on TEXT NOT NULL,
  note TEXT);
CREATE INDEX pan_stock_product ON pan_stock(product_id);
CREATE TABLE pan_usage (${STD},
  product_id TEXT NOT NULL REFERENCES pan_product(id),
  date TEXT NOT NULL,
  quantity TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('verbraucht', 'weggeworfen')),
  reason TEXT);
CREATE INDEX pan_usage_product ON pan_usage(product_id, date);
`,
    },
  ],
};
