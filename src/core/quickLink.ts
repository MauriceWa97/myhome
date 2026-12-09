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
  | { typ: 'einkauf'; artikel: string; menge: string | null }
  | { typ: 'vorrat'; produkt: string; menge: string | null }
  | { typ: 'zaehler'; zaehler: string | null; stand: string | null }
  | { typ: 'test' };

export const QUICK_TYPES = ['ausgabe', 'aufgabe', 'einkauf', 'vorrat', 'zaehler', 'test'] as const;
export const QUICK_TYPE_LABEL: Record<QuickIntent['typ'], string> = { ausgabe: 'Ausgabe', aufgabe: 'Aufgabe', einkauf: 'Einkauf', vorrat: 'Vorrat verbraucht', zaehler: 'Zählerstand', test: 'Link-Test' };
/** Modul, das für den Typ aktiv sein muss. */
export const QUICK_TYPE_MODULE: Record<QuickIntent['typ'], string | null> = { ausgabe: 'finance.ledger', aufgabe: 'org.tasks', einkauf: 'household.shopping', vorrat: 'household.pantry', zaehler: null, test: null };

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
      return { typ, artikel, menge: qty(p.get('menge')) };
    }
    case 'vorrat': {
      const produkt = text(p.get('produkt'));
      if (!produkt) throw new QuickLinkError('Produkt fehlt');
      return { typ, produkt, menge: qty(p.get('menge')) };
    }
    case 'zaehler': return { typ, zaehler: text(p.get('zaehler')), stand: qty(p.get('stand')) };
    case 'test': return { typ };
    default: throw new QuickLinkError('Unbekannter Typ');
  }
}

/** Baut einen Link (für die Kurzbefehle-Vorlagen). */
export function buildQuickLink(base: string, params: Record<string, string>): string {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== ''));
  return `${base.replace(/#.*$/, '')}#/neu?${q.toString()}`;
}
