import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';

/**
 * Bedienungsanleitungen & Pflege (Modul 13). Die Anleitung ist ein Kern-Dokument mit Link item → document (Beziehung „anleitung“),
 * also einmal gespeichert. Pflegehinweise und Kundendienst stehen in `man_care` (höchstens ein Eintrag je Gegenstand).
 */

export class ManualError extends Error {}

export interface Care { id: string; item_id: string; label: string; care: string | null; support_phone: string | null; support_url: string | null; manual_url: string | null; version: number }
export interface CareInput { care?: string | null; supportPhone?: string | null; supportUrl?: string | null; manualUrl?: string | null }
export interface ManualEntry { itemId: string; itemName: string; manufacturer: string | null; model: string | null; roomName: string | null; manuals: number; care: Care | null }

const clean = (s: string | null | undefined) => (s ?? '').trim() || null;

/** Nur http(s)-Links speichern; alles andere (javascript:, data: …) wird abgelehnt. */
export function safeLink(s: string | null | undefined): string | null {
  const v = clean(s);
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
    return u.toString();
  } catch { throw new ManualError('Link bitte als Webadresse mit https:// eingeben'); }
}

export class Manuals {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore) {}

  async care(itemId: string): Promise<Care | null> {
    const [c] = await this.db.query<Care>('SELECT * FROM man_care WHERE item_id = ? AND deleted_at IS NULL', [itemId]);
    return c ?? null;
  }

  /** Pflegehinweise und Kundendienst speichern; leere Angaben entfernen den Eintrag. */
  async saveCare(itemId: string, i: CareInput, version?: number): Promise<string | null> {
    const [it] = await this.db.query<{ name: string }>('SELECT name FROM item WHERE id = ? AND deleted_at IS NULL', [itemId]);
    if (!it) throw new ManualError('Gegenstand nicht gefunden');
    const phone = clean(i.supportPhone);
    if (phone && !/^[+\d][\d\s/()-]{3,30}$/.test(phone)) throw new ManualError('Telefonnummer bitte nur mit Ziffern, Leerzeichen, +, /, ( ) oder -');
    const cols = { label: it.name, care: clean(i.care), support_phone: phone, support_url: safeLink(i.supportUrl), manual_url: safeLink(i.manualUrl) };
    const cur = await this.care(itemId);
    const empty = !cols.care && !cols.support_phone && !cols.support_url && !cols.manual_url;
    if (cur && empty) { await this.store.softDelete('man_care', cur.id); return null; }
    if (cur) { await this.store.update('man_care', cur.id, cols, version); return cur.id; }
    if (empty) return null;
    return this.store.create('man_care', { item_id: itemId, ...cols });
  }

  /** Gegenstände mit Anleitung oder Pflegehinweisen; mit `all` auch solche ohne (zum Ergänzen). */
  async list(opts: { all?: boolean; text?: string } = {}): Promise<ManualEntry[]> {
    const rows = await this.db.query<{ id: string; name: string; manufacturer: string | null; model: string | null; room_name: string | null; manuals: number }>(`
      SELECT i.id, i.name, i.manufacturer, i.model, r.name AS room_name,
        (SELECT COUNT(*) FROM link l JOIN document d ON d.id = l.to_id AND d.deleted_at IS NULL
          WHERE l.from_type = 'item' AND l.from_id = i.id AND l.to_type = 'document' AND l.relation = 'anleitung') AS manuals
      FROM item i LEFT JOIN room r ON r.id = i.room_id AND r.deleted_at IS NULL
      WHERE i.deleted_at IS NULL AND i.status IN ('aktiv', 'geplant') ORDER BY i.name`);
    const cares = new Map((await this.db.query<Care>('SELECT * FROM man_care WHERE deleted_at IS NULL')).map((c) => [c.item_id, c]));
    const t = opts.text?.trim().toLowerCase();
    return rows
      .map((r) => ({ itemId: r.id, itemName: r.name, manufacturer: r.manufacturer, model: r.model, roomName: r.room_name, manuals: r.manuals, care: cares.get(r.id) ?? null }))
      .filter((e) => opts.all || e.manuals > 0 || e.care)
      .filter((e) => !t || [e.itemName, e.manufacturer, e.model, e.care?.care].some((x) => x?.toLowerCase().includes(t)));
  }
}
