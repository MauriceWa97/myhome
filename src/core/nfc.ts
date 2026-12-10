import { parseQuickLink, QuickLinkError, type QuickIntent } from './quickLink';
import type { KeyValue } from './backup/autoBackup';

/**
 * NFC-Zuordnungen (11.6, ADR-050).
 *
 * Safari kann NFC nicht lesen (kein Web NFC). Die Kurzbefehle-App kann es: eine persönliche
 * Automation „NFC“ startet beim Scannen eines Tags einen Kurzbefehl. Dieser legt nur
 * `myhome:typ=tag&id=<Kennung>` in die Zwischenablage und öffnet MyHome; die Aktion selbst ist
 * in MyHome gespeichert. Auf dem Tag steht nichts (iOS nutzt die Seriennummer des Tags) –
 * insbesondere keine persönlichen Daten.
 */
export interface NfcTag {
  id: string;
  name: string;
  /** Geprüfte Befehlsparameter (wie Schnellvorlagen). */
  query: string;
  createdAt: string;
  lastUsedAt: string | null;
}
export interface NfcLogEntry { at: string; tagId: string; name: string; result: 'ausgefuehrt' | 'simuliert' | 'unbekannt' | 'abgelehnt'; note?: string }

export const MAX_TAGS = 30;
/** Typen, die ein Tag auslösen darf (kein verschachteltes Tag, kein Freitext, kein Test). */
export const TAG_ACTION_TYPES: QuickIntent['typ'][] = ['einkauf', 'vorrat', 'zaehler', 'aufgabe', 'ausgabe', 'oeffnen', 'anwesenheit', 'szene', 'geraet', 'backup', 'dokument', 'termin', 'einnahme', 'bestellung'];

export class NfcError extends Error {}

export function newTagId(random: () => number = Math.random): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => a[Math.floor(random() * a.length)]).join('');
}

export function tagIntent(t: Pick<NfcTag, 'query'>, today: string): QuickIntent {
  const i = parseQuickLink(`#/neu?${t.query}`, today);
  if (!i || !TAG_ACTION_TYPES.includes(i.typ)) throw new NfcError('Aktion für NFC-Tags nicht erlaubt');
  return i;
}

/** Befehl, den der Kurzbefehl in die Zwischenablage legt. */
export const tagCommand = (id: string) => `myhome:typ=tag&id=${id}`;

export class NfcTags {
  constructor(private readonly kv: KeyValue) {}

  async list(today: string): Promise<NfcTag[]> {
    const raw = await this.kv.get<unknown>('nfc.tags', []);
    if (!Array.isArray(raw)) return [];
    return raw.filter((t): t is NfcTag => {
      if (!t || typeof t !== 'object') return false;
      const o = t as NfcTag;
      if (typeof o.id !== 'string' || !/^[a-z0-9]{6,16}$/.test(o.id) || typeof o.name !== 'string' || typeof o.query !== 'string') return false;
      try { tagIntent(o, today); return true; } catch { return false; }
    }).slice(0, MAX_TAGS);
  }

  private clean(name: string, params: Record<string, string>, today: string, existing: NfcTag[], selfId?: string) {
    const n = name.replace(/\s+/g, ' ').trim();
    if (!n) throw new NfcError('Name fehlt');
    if (n.length > 40) throw new NfcError('Name höchstens 40 Zeichen');
    if (existing.some((t) => t.id !== selfId && t.name.toLocaleLowerCase('de') === n.toLocaleLowerCase('de'))) throw new NfcError('Name schon vergeben');
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.trim()])).toString();
    try { tagIntent({ query }, today); } catch (e) { throw new NfcError(e instanceof QuickLinkError || e instanceof NfcError ? e.message : 'Aktion ungültig'); }
    return { name: n, query };
  }

  async create(name: string, params: Record<string, string>, today: string, now = new Date(), id = newTagId()): Promise<NfcTag> {
    const list = await this.list(today);
    if (list.length >= MAX_TAGS) throw new NfcError(`Höchstens ${MAX_TAGS} Tags`);
    const c = this.clean(name, params, today, list);
    const t: NfcTag = { id, ...c, createdAt: now.toISOString(), lastUsedAt: null };
    await this.kv.set('nfc.tags', [...list, t]);
    return t;
  }
  async update(id: string, name: string, params: Record<string, string>, today: string): Promise<NfcTag> {
    const list = await this.list(today);
    const cur = list.find((t) => t.id === id);
    if (!cur) throw new NfcError('Tag nicht gefunden');
    const next = { ...cur, ...this.clean(name, params, today, list, id) };
    await this.kv.set('nfc.tags', list.map((t) => (t.id === id ? next : t)));
    return next;
  }
  async remove(id: string, today: string) {
    await this.kv.set('nfc.tags', (await this.list(today)).filter((t) => t.id !== id));
  }

  async log(): Promise<NfcLogEntry[]> {
    const l = await this.kv.get<NfcLogEntry[]>('nfc.log', []);
    return Array.isArray(l) ? l : [];
  }
  async addLog(e: NfcLogEntry) {
    await this.kv.set('nfc.log', [e, ...(await this.log())].slice(0, 100));
  }

  /** Löst ein gescanntes (oder simuliertes) Tag auf und protokolliert. Führt selbst nichts aus. */
  async resolve(id: string, today: string, o: { simulated?: boolean; now?: Date } = {}): Promise<{ tag: NfcTag; intent: QuickIntent }> {
    const now = o.now ?? new Date();
    const list = await this.list(today);
    const tag = list.find((t) => t.id === id);
    if (!tag) {
      await this.addLog({ at: now.toISOString(), tagId: id, name: '?', result: 'unbekannt', note: 'Tag ist in MyHome nicht (mehr) angelegt' });
      throw new NfcError('Unbekanntes NFC-Tag. Lege es unter iPhone-Integration → NFC-Tags an.');
    }
    const intent = tagIntent(tag, today);
    await this.kv.set('nfc.tags', list.map((t) => (t.id === id ? { ...t, lastUsedAt: now.toISOString() } : t)));
    await this.addLog({ at: now.toISOString(), tagId: id, name: tag.name, result: o.simulated ? 'simuliert' : 'ausgefuehrt' });
    return { tag, intent };
  }
}
