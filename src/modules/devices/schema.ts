import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Smart Home (Modul 23), Präfix sh_. Geräte mit Fähigkeiten; Ereignis- und Befehlsprotokoll. */
export const DEVICE_MIGRATIONS: MigrationSet = {
  module: 'smarthome.devices',
  migrations: [
    {
      version: 1,
      name: 'Geräte und Geräteprotokoll',
      sql: `
CREATE TABLE sh_device (${STD},
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  room_id TEXT,
  item_id TEXT,
  adapter TEXT NOT NULL CHECK (adapter IN ('simulator', 'homeassistant')),
  external_id TEXT,
  capabilities TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '{}',
  available INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0, 1)),
  last_seen TEXT,
  notes TEXT);
CREATE TABLE sh_event (${STD},
  device_id TEXT NOT NULL REFERENCES sh_device(id),
  at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('befehl', 'ereignis', 'fehler')),
  command TEXT,
  data TEXT,
  security TEXT CHECK (security IS NULL OR security IN ('niedrig', 'mittel', 'hoch')),
  actor TEXT NOT NULL CHECK (actor IN ('nutzer', 'automatisierung', 'simulator', 'gerät')),
  result TEXT NOT NULL CHECK (result IN ('ok', 'abgelehnt', 'fehler')),
  message TEXT);
CREATE INDEX sh_event_device ON sh_event(device_id, at);
`,
    },
    {
      version: 2,
      name: 'Gerätewerte in Zähler und Raumklima übernehmen',
      sql: `
ALTER TABLE sh_device ADD COLUMN meter_id TEXT REFERENCES meter(id);
ALTER TABLE sh_device ADD COLUMN record_climate INTEGER NOT NULL DEFAULT 0 CHECK (record_climate IN (0, 1));
`,
    },
  ],
};
