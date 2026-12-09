import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Einzugsplanung (Modul 10), Präfix mov_. Checklisten als Kern-`task`, Fotos als Kern-`document`. */
export const MOVEIN_MIGRATIONS: MigrationSet = {
  module: 'home.movein',
  migrations: [
    {
      version: 1,
      name: 'Umzüge, Übergabeprotokolle, Zählerstände, Schäden',
      sql: `
CREATE TABLE mov_project (${STD},
  title TEXT NOT NULL,
  move_date TEXT NOT NULL,
  to_residence_id TEXT,
  from_residence_id TEXT,
  status TEXT NOT NULL DEFAULT 'planung' CHECK (status IN ('planung', 'abgeschlossen')),
  notes TEXT);

CREATE TABLE mov_handover (${STD},
  residence_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('einzug', 'auszug')),
  date TEXT NOT NULL,
  participants TEXT,
  keys TEXT,
  notes TEXT,
  signed INTEGER NOT NULL DEFAULT 0);

CREATE TABLE mov_meter (${STD},
  handover_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('strom', 'gas', 'wasser-kalt', 'wasser-warm', 'heizung', 'sonstiges')),
  meter_no TEXT,
  reading TEXT NOT NULL,
  unit TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'manuell' CHECK (origin IN ('manuell', 'gerät', 'simuliert')),
  note TEXT);

CREATE TABLE mov_damage (${STD},
  handover_id TEXT NOT NULL,
  room_id TEXT,
  description TEXT NOT NULL,
  responsible TEXT NOT NULL DEFAULT 'vorhanden' CHECK (responsible IN ('vorhanden', 'mieter', 'vermieter', 'offen')),
  fixed INTEGER NOT NULL DEFAULT 0);
`,
    },
  ],
};
