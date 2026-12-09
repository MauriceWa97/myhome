import type { MigrationSet } from './migrations';

/** Standardspalten jeder Fachtabelle (DATENMODELL.md §1). */
const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

export const CORE_MIGRATIONS: MigrationSet = {
  module: 'core',
  migrations: [
    {
      version: 1,
      name: 'Kern-Entitäten',
      sql: `
CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE keyring (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('passphrase', 'recovery', 'passkey')),
  label TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE residence (${STD},
  name TEXT NOT NULL, address TEXT, move_in TEXT, move_out TEXT, is_current INTEGER NOT NULL DEFAULT 0);

CREATE TABLE room (${STD},
  residence_id TEXT NOT NULL REFERENCES residence(id), name TEXT NOT NULL, area_m2 TEXT, floor TEXT, photo_doc_id TEXT);

CREATE TABLE organization (${STD},
  name TEXT NOT NULL, type TEXT, notes TEXT);

CREATE TABLE contact (${STD},
  name TEXT NOT NULL, role TEXT, phone TEXT, email TEXT, address TEXT, organization_id TEXT REFERENCES organization(id), notes TEXT);

CREATE TABLE item (${STD},
  name TEXT NOT NULL, category TEXT, room_id TEXT REFERENCES room(id), manufacturer TEXT, model TEXT,
  serial_no TEXT, purchase_date TEXT, price_minor INTEGER, currency TEXT NOT NULL DEFAULT 'EUR',
  status TEXT NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv', 'verkauft', 'entsorgt', 'geplant')));

CREATE TABLE document (${STD},
  title TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL, wrapped_file_key TEXT NOT NULL, ocr_text TEXT, category TEXT, issued_at TEXT);
CREATE INDEX document_sha ON document(sha256);

CREATE TABLE event (${STD},
  title TEXT NOT NULL, start TEXT NOT NULL, end TEXT, all_day INTEGER NOT NULL DEFAULT 0,
  recurrence TEXT, source_module TEXT, source_id TEXT, notes TEXT);

CREATE TABLE task (${STD},
  title TEXT NOT NULL, due_date TEXT, priority INTEGER NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'erledigt')), completed_at TEXT,
  recurrence TEXT, checklist TEXT, category TEXT, source_module TEXT, source_id TEXT, notes TEXT);

CREATE TABLE deadline (${STD},
  kind TEXT NOT NULL, date TEXT NOT NULL, basis TEXT NOT NULL, is_manual_override INTEGER NOT NULL DEFAULT 0,
  reminder_offsets TEXT, source_module TEXT NOT NULL, source_id TEXT NOT NULL);

CREATE TABLE notice (${STD},
  rule_id TEXT NOT NULL, severity TEXT NOT NULL CHECK (severity IN ('info', 'warnung', 'kritisch')),
  title TEXT NOT NULL, explanation TEXT NOT NULL, source_module TEXT, source_id TEXT,
  status TEXT NOT NULL DEFAULT 'neu' CHECK (status IN ('neu', 'gesehen', 'erledigt', 'ignoriert')),
  dedupe_key TEXT UNIQUE);

CREATE TABLE link (
  id TEXT PRIMARY KEY, from_type TEXT NOT NULL, from_id TEXT NOT NULL, to_type TEXT NOT NULL, to_id TEXT NOT NULL,
  relation TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (from_type, from_id, to_type, to_id, relation));
CREATE INDEX link_from ON link(from_type, from_id);
CREATE INDEX link_to ON link(to_type, to_id);

CREATE TABLE tag (${STD}, name TEXT NOT NULL UNIQUE, color TEXT);
CREATE TABLE entity_tag (entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, tag_id TEXT NOT NULL REFERENCES tag(id),
  PRIMARY KEY (entity_type, entity_id, tag_id));

CREATE TABLE rule (${STD},
  module TEXT NOT NULL, kind TEXT NOT NULL, definition TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1);

CREATE TABLE change_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('erstellt', 'geändert', 'gelöscht', 'wiederhergestellt', 'endgültig gelöscht')),
  changes TEXT, at TEXT NOT NULL, actor TEXT NOT NULL);
CREATE INDEX change_log_entity ON change_log(entity_type, entity_id);

CREATE TABLE app_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, level TEXT NOT NULL, module TEXT NOT NULL,
  event TEXT NOT NULL, detail TEXT);

CREATE VIRTUAL TABLE search_index USING fts5(entity_type UNINDEXED, entity_id UNINDEXED, module UNINDEXED, title, body,
  tokenize = 'unicode61 remove_diacritics 2');
`,
    },
    {
      version: 2,
      name: 'Inventar: Händler, Menge, Notiz, Verbleib, Übergabedatum',
      sql: `
ALTER TABLE item ADD COLUMN seller TEXT;
ALTER TABLE item ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1;
ALTER TABLE item ADD COLUMN received_on TEXT;
ALTER TABLE item ADD COLUMN disposed_on TEXT;
ALTER TABLE item ADD COLUMN disposal_note TEXT;
ALTER TABLE item ADD COLUMN notes TEXT;
CREATE INDEX item_room ON item(room_id);
`,
    },
    {
      version: 3,
      name: 'Energie: Zähler, Zählerstände mit Herkunft, Tarife',
      sql: `
CREATE TABLE meter (${STD},
  residence_id TEXT REFERENCES residence(id),
  room_id TEXT REFERENCES room(id),
  kind TEXT NOT NULL CHECK (kind IN ('strom', 'wasser_kalt', 'wasser_warm', 'gas', 'waerme', 'heizkosten')),
  label TEXT NOT NULL,
  meter_no TEXT,
  unit TEXT NOT NULL,
  installed_on TEXT,
  removed_on TEXT,
  predecessor_id TEXT REFERENCES meter(id),
  conversion TEXT,
  notes TEXT);
CREATE TABLE meter_reading (${STD},
  meter_id TEXT NOT NULL REFERENCES meter(id),
  date TEXT NOT NULL,
  value TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('manuell', 'gerät', 'simuliert')),
  reading_kind TEXT NOT NULL DEFAULT 'ablesung' CHECK (reading_kind IN ('ablesung', 'einbau', 'ausbau', 'abrechnung')),
  note TEXT);
CREATE INDEX meter_reading_meter ON meter_reading(meter_id, date);
CREATE TABLE tariff (${STD},
  kind TEXT NOT NULL CHECK (kind IN ('strom', 'wasser_kalt', 'wasser_warm', 'gas', 'waerme', 'heizkosten')),
  residence_id TEXT REFERENCES residence(id),
  provider TEXT,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  unit_price TEXT NOT NULL,
  base_minor_year INTEGER NOT NULL DEFAULT 0,
  advance_minor INTEGER,
  contract_id TEXT,
  notes TEXT);
`,
    },
    {
      version: 4,
      name: 'Assistent: Hinweise mit Datenpunkten, nächstem Schritt, Später',
      sql: `
ALTER TABLE notice ADD COLUMN facts TEXT;
ALTER TABLE notice ADD COLUMN next_step TEXT;
ALTER TABLE notice ADD COLUMN action_module TEXT;
ALTER TABLE notice ADD COLUMN snoozed_until TEXT;
CREATE INDEX notice_status ON notice(status);
`,
    },
  ],
};
