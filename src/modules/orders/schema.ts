import type { MigrationSet } from '../../core/db/migrations';

const STD = `id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated INTEGER NOT NULL DEFAULT 0 CHECK (is_simulated IN (0, 1))`;

/** Bestellungen & Retouren (Modul 06), Präfix ord_. Rückgabefristen als Kern-`deadline`. */
export const ORDER_MIGRATIONS: MigrationSet = {
  module: 'org.orders',
  migrations: [
    {
      version: 1,
      name: 'Bestellungen, Retouren',
      sql: `
CREATE TABLE ord_order (${STD},
  merchant TEXT NOT NULL,
  description TEXT NOT NULL,
  order_no TEXT,
  order_date TEXT NOT NULL,
  total_minor INTEGER NOT NULL DEFAULT 0,
  payment_tx_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'bestellt' CHECK (delivery_status IN ('bestellt', 'versendet', 'geliefert', 'storniert')),
  carrier TEXT,
  tracking_no TEXT,
  expected_on TEXT,
  received_on TEXT,
  is_distance INTEGER NOT NULL DEFAULT 1,
  merchant_return_days INTEGER,
  manual_return_deadline TEXT,
  manual_note TEXT,
  return_status TEXT NOT NULL DEFAULT 'keine' CHECK (return_status IN ('keine', 'angemeldet', 'versendet', 'erhalten', 'erstattet', 'abgelehnt')),
  return_started_on TEXT,
  return_sent_on TEXT,
  return_tracking TEXT,
  refund_expected_minor INTEGER,
  refund_received_minor INTEGER NOT NULL DEFAULT 0,
  refund_on TEXT,
  refund_tx_id TEXT,
  notes TEXT);
CREATE INDEX ord_order_date ON ord_order(order_date);
`,
    },
  ],
};
