import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Heizung & Raumklima (Modul 21), Präfix clm_. Messwerte mit Herkunft; Empfehlungen werden nur berechnet. */
export const CLIMATE_MIGRATIONS: MigrationSet = {
  module: 'energy.climate',
  migrations: [
    {
      version: 1,
      name: 'Raumklima-Messwerte und Heizpläne',
      sql: `
CREATE TABLE clm_reading (${STD},
  room_id TEXT,
  measured_at TEXT NOT NULL,
  temperature TEXT,
  humidity INTEGER CHECK (humidity IS NULL OR humidity BETWEEN 0 AND 100),
  co2 INTEGER CHECK (co2 IS NULL OR co2 BETWEEN 0 AND 10000),
  source TEXT NOT NULL CHECK (source IN ('manuell', 'gerät', 'simuliert')),
  note TEXT);
CREATE INDEX clm_reading_room ON clm_reading(room_id, measured_at);
CREATE TABLE clm_schedule (${STD},
  room_id TEXT,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  base_temp TEXT NOT NULL,
  periods TEXT NOT NULL,
  notes TEXT);
`,
    },
  ],
};
