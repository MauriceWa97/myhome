import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Wunschliste (Modul 07), Präfix wish_. Preise werden nur manuell beobachtet (kein Abruf von Webseiten). */
export const WISHLIST_MIGRATIONS: MigrationSet = {
  module: 'org.wishlist',
  migrations: [
    {
      version: 1,
      name: 'Wünsche, Preisbeobachtung',
      sql: `
CREATE TABLE wish_item (${STD},
  name TEXT NOT NULL,
  category TEXT,
  priority TEXT NOT NULL DEFAULT 'mittel' CHECK (priority IN ('hoch', 'mittel', 'niedrig')),
  target_price_minor INTEGER,
  url TEXT,
  shop TEXT,
  wanted_by TEXT,
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'gekauft', 'verworfen')),
  goal_id TEXT,
  order_id TEXT,
  bought_on TEXT,
  bought_price_minor INTEGER,
  closed_note TEXT,
  notes TEXT);
CREATE TABLE wish_price (${STD},
  item_id TEXT NOT NULL REFERENCES wish_item(id),
  observed_on TEXT NOT NULL,
  price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
  shop TEXT,
  origin TEXT NOT NULL DEFAULT 'manuell' CHECK (origin IN ('manuell', 'gerät', 'simuliert')),
  note TEXT);
CREATE INDEX wish_price_item ON wish_price(item_id, observed_on);
`,
    },
  ],
};
