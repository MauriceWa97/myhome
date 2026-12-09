import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';

/**
 * Notfallzentrale (Modul 28): Notrufnummern, eigene Kontakte und „Wo ist was“ (Sicherungskasten, Haupthahn …).
 * Liegt wie alle Daten verschlüsselt in der Datenbank (E-09: nicht ohne Entsperrung lesbar, dafür Notfallblatt zum Drucken).
 */

export class EmergencyError extends Error {}
export type EntryKind = 'kontakt' | 'ort' | 'info';
export const KIND_LABEL: Record<EntryKind, string> = { kontakt: 'Kontakte', ort: 'Wo ist was', info: 'Wichtige Infos' };

export interface Entry { id: string; kind: EntryKind; title: string; phone: string | null; detail: string | null; sort: number; version: number }
export interface EntryInput { kind: EntryKind; title: string; phone?: string | null; detail?: string | null }

/** Bundesweite Nummern (Stand 12/2026), kostenfrei. Ortsangaben leer, zum Ausfüllen. */
export const DEFAULT_ENTRIES: EntryInput[] = [
  { kind: 'kontakt', title: 'Feuerwehr und Rettungsdienst', phone: '112', detail: 'Notruf, kostenlos, auch ohne SIM-Karte' },
  { kind: 'kontakt', title: 'Polizei', phone: '110' },
  { kind: 'kontakt', title: 'Ärztlicher Bereitschaftsdienst', phone: '116 117', detail: 'Wenn die Praxis geschlossen ist und es kein Notfall für die 112 ist' },
  { kind: 'kontakt', title: 'Sperr-Notruf (Karten, Online-Banking, Ausweis)', phone: '116 116' },
  { kind: 'kontakt', title: 'Giftnotruf', phone: null, detail: 'Nummer des Giftinformationszentrums deines Bundeslands eintragen' },
  { kind: 'ort', title: 'Sicherungskasten' },
  { kind: 'ort', title: 'Hauptwasserhahn' },
  { kind: 'ort', title: 'Gashahn (falls vorhanden)' },
  { kind: 'ort', title: 'Feuerlöscher' },
  { kind: 'ort', title: 'Erste-Hilfe-Kasten' },
  { kind: 'info', title: 'Hausmeister / Notdienst der Hausverwaltung' },
];

const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
/** tel:-Link nur aus Ziffern und führendem +. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

export class Emergency {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore) {}

  async list(): Promise<Entry[]> {
    return this.db.query<Entry>(`SELECT id, kind, title, phone, detail, sort, version FROM emg_entry WHERE deleted_at IS NULL
      ORDER BY CASE kind WHEN 'kontakt' THEN 0 WHEN 'ort' THEN 1 ELSE 2 END, sort, created_at`);
  }

  /** Legt die Vorschläge an, falls die Liste leer ist. Gibt die Anzahl zurück. */
  async seedDefaults(): Promise<number> {
    const [r] = await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM emg_entry');
    if (r && r.n > 0) return 0;
    let i = 0;
    for (const e of DEFAULT_ENTRIES) await this.store.create('emg_entry', { kind: e.kind, title: e.title, phone: e.phone ?? null, detail: e.detail ?? null, sort: (i += 10) });
    return DEFAULT_ENTRIES.length;
  }

  async create(i: EntryInput): Promise<string> {
    const title = clean(i.title);
    if (!title) throw new EmergencyError('Bezeichnung fehlt');
    const phone = clean(i.phone);
    if (phone && !/^\+?[\d\s/()-]{2,30}$/.test(phone)) throw new EmergencyError('Telefonnummer bitte nur mit Ziffern, Leerzeichen, + / - ( )');
    const [m] = await this.db.query<{ s: number | null }>('SELECT MAX(sort) AS s FROM emg_entry WHERE kind = ? AND deleted_at IS NULL', [i.kind]);
    return this.store.create('emg_entry', { kind: i.kind, title, phone, detail: clean(i.detail), sort: (m?.s ?? 0) + 10 });
  }
  async update(id: string, i: EntryInput, version?: number) {
    const title = clean(i.title);
    if (!title) throw new EmergencyError('Bezeichnung fehlt');
    const phone = clean(i.phone);
    if (phone && !/^\+?[\d\s/()-]{2,30}$/.test(phone)) throw new EmergencyError('Telefonnummer bitte nur mit Ziffern, Leerzeichen, + / - ( )');
    await this.store.update('emg_entry', id, { kind: i.kind, title, phone, detail: clean(i.detail) }, version);
  }
  async delete(id: string) { await this.store.softDelete('emg_entry', id); }

  /** Verschiebt einen Eintrag innerhalb seiner Gruppe um eine Position. */
  async move(id: string, dir: -1 | 1) {
    const all = await this.list();
    const e = all.find((x) => x.id === id);
    if (!e) throw new EmergencyError('Eintrag nicht gefunden');
    const group = all.filter((x) => x.kind === e.kind);
    const idx = group.indexOf(e), j = idx + dir;
    if (j < 0 || j >= group.length) return;
    [group[idx], group[j]] = [group[j]!, group[idx]!];
    for (let k = 0; k < group.length; k++) if (group[k]!.sort !== (k + 1) * 10) await this.store.update('emg_entry', group[k]!.id, { sort: (k + 1) * 10 });
  }
}
