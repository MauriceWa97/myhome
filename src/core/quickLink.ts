import { parseEuroInput } from './money';
import { parseQty } from './quantity';

/**
 * Schnellerfassung per Link (Phase 10.1). Format: `<App-Adresse>#/neu?typ=…&…`.
 * Ein Link speichert nie selbst: er füllt nur ein Formular vor, das nach dem Entsperren bestätigt werden muss.
 * Alle Werte werden streng geprüft und gekürzt; Unbekanntes wird verworfen.
 */
export type QuickIntent =
  | { typ: 'ausgabe'; betrag: string | null; text: string | null; zweck: string | null }
  | { typ: 'aufgabe'; titel: string; faellig: string | null }
  | { typ: 'einkauf'; artikel: string; menge: string | null; einheit?: string | null }
  | { typ: 'vorrat'; produkt: string; menge: string | null }
  | { typ: 'zaehler'; zaehler: string | null; stand: string | null }
  | { typ: 'test' }
  // Ab 11.3 (Kurzbefehle, Sprache, NFC):
  | { typ: 'einnahme'; betrag: string | null; text: string | null; zweck: string | null }
  | { typ: 'termin'; titel: string; datum: string | null; zeit: string | null }
  | { typ: 'bestellung'; beschreibung: string; haendler: string | null; betrag: string | null }
  | { typ: 'oeffnen'; ziel: OpenTarget }
  | { typ: 'backup' }
  | { typ: 'dokument' }
  | { typ: 'anwesenheit'; status: 'anwesend' | 'abwesend' }
  | { typ: 'szene'; name: string }
  | { typ: 'geraet'; name: string; aktion: 'an' | 'aus' }
  | { typ: 'tag'; id: string }
  | { typ: 'text'; text: string };

export const OPEN_TARGETS = ['uebersicht', 'finanzen', 'einkaufsliste', 'aufgaben', 'kalender', 'vorraete', 'zaehler', 'smarthome', 'assistent', 'backup', 'erinnerungen', 'dokumente', 'waesche', 'putzen'] as const;
export type OpenTarget = typeof OPEN_TARGETS[number];
export const OPEN_TARGET_LABEL: Record<OpenTarget, string> = {
  uebersicht: 'Übersicht', finanzen: 'Finanzübersicht', einkaufsliste: 'Einkaufsliste', aufgaben: 'Aufgaben', kalender: 'Kalender', vorraete: 'Vorräte', zaehler: 'Zähler',
  smarthome: 'Smart Home', assistent: 'Assistent', backup: 'Backup', erinnerungen: 'Erinnerungen', dokumente: 'Dokumente', waesche: 'Wäsche', putzen: 'Putzplan',
};

export const QUICK_TYPES = ['ausgabe', 'einnahme', 'aufgabe', 'termin', 'einkauf', 'vorrat', 'zaehler', 'bestellung', 'oeffnen', 'backup', 'dokument', 'anwesenheit', 'szene', 'geraet', 'tag', 'text', 'test'] as const;
export const QUICK_TYPE_LABEL: Record<QuickIntent['typ'], string> = {
  ausgabe: 'Ausgabe', einnahme: 'Einnahme', aufgabe: 'Aufgabe', termin: 'Termin', einkauf: 'Einkauf', vorrat: 'Vorrat verbraucht', zaehler: 'Zählerstand', bestellung: 'Bestellung',
  oeffnen: 'Öffnen', backup: 'Backup', dokument: 'Dokument hinzufügen', anwesenheit: 'Anwesenheit', szene: 'Szene', geraet: 'Gerät schalten', tag: 'NFC-Tag', text: 'Freitext', test: 'Link-Test',
};
/** Modul, das für den Typ aktiv sein muss. */
export const QUICK_TYPE_MODULE: Record<QuickIntent['typ'], string | null> = {
  ausgabe: 'finance.ledger', einnahme: 'finance.ledger', aufgabe: 'org.tasks', termin: 'org.calendar', einkauf: 'household.shopping', vorrat: 'household.pantry', zaehler: null, bestellung: 'org.orders',
  oeffnen: null, backup: null, dokument: null, anwesenheit: null, szene: 'smarthome.automations', geraet: 'smarthome.devices', tag: null, text: null, test: null,
};

export class QuickLinkError extends Error {}

const MAX = 120;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Text säubern: Steuerzeichen raus, Leerraum zusammenfassen, Länge begrenzen. */
function text(v: string | null): string | null {
  // eslint-disable-next-line no-control-regex
  const s = (v ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, MAX) : null;
}
function amount(v: string | null): string | null {
  const s = text(v);
  if (!s) return null;
  let m;
  try { m = parseEuroInput(s.replace(/^-/, '')); } catch { throw new QuickLinkError('Betrag ungültig'); }
  if (m.minor <= 0n || m.minor > 10_000_000n) throw new QuickLinkError('Betrag ungültig');
  return s.replace(/^-/, '');
}
function qty(v: string | null): string | null {
  const s = text(v);
  if (!s) return null;
  try { return parseQty(s); } catch { throw new QuickLinkError('Menge ungültig'); }
}
function addDays(today: string, n: number) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function due(v: string | null, today: string): string | null {
  const s = text(v)?.toLowerCase() ?? null;
  if (!s) return null;
  if (s === 'heute') return today;
  if (s === 'morgen') return addDays(today, 1);
  if (s === 'übermorgen' || s === 'uebermorgen') return addDays(today, 2);
  if (DATE.test(s) && !Number.isNaN(Date.parse(s))) return s;
  throw new QuickLinkError('Fälligkeit bitte als heute, morgen oder JJJJ-MM-TT');
}

/** Liest `#/neu?…` aus dem Adress-Anker. null = kein Schnellerfassungs-Link. */
export function parseQuickLink(hash: string, today: string): QuickIntent | null {
  const m = /^#\/neu(?:\?(.*))?$/.exec(hash.trim());
  if (!m) return null;
  if ((m[1] ?? '').length > 1000) throw new QuickLinkError('Link zu lang');
  const p = new URLSearchParams(m[1] ?? '');
  const typ = p.get('typ');
  switch (typ) {
    case 'ausgabe': return { typ, betrag: amount(p.get('betrag')), text: text(p.get('text')), zweck: text(p.get('zweck')) };
    case 'aufgabe': {
      const titel = text(p.get('titel'));
      if (!titel) throw new QuickLinkError('Titel fehlt');
      return { typ, titel, faellig: due(p.get('faellig'), today) };
    }
    case 'einkauf': {
      const artikel = text(p.get('artikel'));
      if (!artikel) throw new QuickLinkError('Artikel fehlt');
      const einheit = text(p.get('einheit'));
      return { typ, artikel, menge: qty(p.get('menge')), ...(einheit ? { einheit: einheit.slice(0, 10) } : {}) };
    }
    case 'vorrat': {
      const produkt = text(p.get('produkt'));
      if (!produkt) throw new QuickLinkError('Produkt fehlt');
      return { typ, produkt, menge: qty(p.get('menge')) };
    }
    case 'zaehler': return { typ, zaehler: text(p.get('zaehler')), stand: qty(p.get('stand')) };
    case 'test': return { typ };
    case 'einnahme': return { typ, betrag: amount(p.get('betrag')), text: text(p.get('text')), zweck: text(p.get('zweck')) };
    case 'termin': {
      const titel = text(p.get('titel'));
      if (!titel) throw new QuickLinkError('Titel fehlt');
      const zeit = text(p.get('zeit'));
      if (zeit && !/^([01]\d|2[0-3]):[0-5]\d$/.test(zeit)) throw new QuickLinkError('Uhrzeit bitte als HH:MM');
      return { typ, titel, datum: due(p.get('datum'), today), zeit };
    }
    case 'bestellung': {
      const beschreibung = text(p.get('beschreibung')) ?? text(p.get('titel'));
      if (!beschreibung) throw new QuickLinkError('Beschreibung fehlt');
      return { typ, beschreibung, haendler: text(p.get('haendler')), betrag: amount(p.get('betrag')) };
    }
    case 'oeffnen': {
      const ziel = text(p.get('ziel'))?.toLowerCase() as OpenTarget | undefined;
      if (!ziel || !OPEN_TARGETS.includes(ziel)) throw new QuickLinkError('Unbekanntes Ziel');
      return { typ, ziel };
    }
    case 'backup': return { typ };
    case 'dokument': return { typ };
    case 'anwesenheit': {
      const st = text(p.get('status'))?.toLowerCase();
      if (st !== 'anwesend' && st !== 'abwesend') throw new QuickLinkError('Status bitte anwesend oder abwesend');
      return { typ, status: st };
    }
    case 'szene': {
      const name = text(p.get('name'));
      if (!name) throw new QuickLinkError('Szene fehlt');
      return { typ, name };
    }
    case 'geraet': {
      const name = text(p.get('name'));
      const aktion = text(p.get('aktion'))?.toLowerCase();
      if (!name) throw new QuickLinkError('Gerät fehlt');
      if (aktion !== 'an' && aktion !== 'aus') throw new QuickLinkError('Aktion bitte an oder aus');
      return { typ, name, aktion };
    }
    case 'tag': {
      const id = text(p.get('id'));
      if (!id || !/^[a-z0-9]{6,16}$/.test(id)) throw new QuickLinkError('Tag-Kennung ungültig');
      return { typ, id };
    }
    case 'text': {
      const t = text(p.get('text'));
      if (!t) throw new QuickLinkError('Text fehlt');
      return { typ, text: t };
    }
    default: throw new QuickLinkError('Unbekannter Typ');
  }
}

/**
 * Befehl aus der Zwischenablage (11.3): Kurzbefehle, Safari-Übergabe und NFC-Automationen legen
 * `myhome:typ=…&…` (oder einen MyHome-Link) in die Zwischenablage. Gibt null zurück, wenn der
 * Text kein MyHome-Befehl ist – fremde Inhalte der Zwischenablage werden nicht ausgewertet.
 */
export function parseCommand(raw: string, today: string): QuickIntent | null {
  const s = (raw ?? '').trim();
  if (s.length > 1500) throw new QuickLinkError('Befehl zu lang');
  const m = /^myhome:\/{0,2}(.*)$/i.exec(s);
  if (m) return parseQuickLink(`#/neu?${m[1]!.replace(/^\?/, '')}`, today);
  const h = /#\/neu(\?.*)?$/.exec(s);
  if (h && /^https:\/\/[^\s]+$/.test(s)) return parseQuickLink(`#/neu${h[1] ?? ''}`, today);
  return null;
}

/** Text für die Zwischenablage (Gegenstück zu parseCommand). */
export function buildCommand(params: Record<string, string>): string {
  return `myhome:${new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '')).toString()}`;
}

/** Baut einen Link (für die Kurzbefehle-Vorlagen). */
export function buildQuickLink(base: string, params: Record<string, string>): string {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== ''));
  return `${base.replace(/#.*$/, '')}#/neu?${q.toString()}`;
}

/**
 * Schnellvorlagen (10.2): gespeicherte, geprüfte Link-Parameter, die im +-Menü mit einem Tipp ein
 * vorausgefülltes Formular öffnen. Ersatz für Kurzbefehle, weil iOS Links aus Kurzbefehlen in Safari öffnet.
 */
export interface QuickTemplate { id: string; name: string; query: string }
export const MAX_TEMPLATES = 12;

export function templateIntent(t: QuickTemplate, today: string): QuickIntent {
  const i = parseQuickLink(`#/neu?${t.query}`, today);
  if (!i) throw new QuickLinkError('Vorlage ungültig');
  return i;
}

/** Prüft und normalisiert eine neue Vorlage; wirft bei ungültigen Werten. */
export function makeTemplate(name: string, params: Record<string, string>, existing: QuickTemplate[], today: string, id: string): QuickTemplate {
  const n = text(name);
  if (!n) throw new QuickLinkError('Name fehlt');
  if (n.length > 40) throw new QuickLinkError('Name höchstens 40 Zeichen');
  if (existing.length >= MAX_TEMPLATES) throw new QuickLinkError(`Höchstens ${MAX_TEMPLATES} Vorlagen`);
  if (existing.some((t) => t.name.toLocaleLowerCase('de') === n.toLocaleLowerCase('de'))) throw new QuickLinkError('Name schon vergeben');
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.trim()])).toString();
  const t = { id, name: n, query };
  if (templateIntent(t, today).typ === 'test') throw new QuickLinkError('Link-Test ist keine Vorlage');
  return t;
}

/** Liest gespeicherte Vorlagen und verwirft alles, was nicht (mehr) gültig ist. */
export function validTemplates(raw: unknown, today: string): QuickTemplate[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((t): t is QuickTemplate => {
    if (!t || typeof t !== 'object') return false;
    const o = t as QuickTemplate;
    if (typeof o.id !== 'string' || typeof o.name !== 'string' || typeof o.query !== 'string') return false;
    try { templateIntent(o, today); return true; } catch { return false; }
  }).slice(0, MAX_TEMPLATES);
}
