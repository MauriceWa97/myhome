/**
 * CSV-Import von Kontoumsätzen (Modul 02, ANFORDERUNGEN F-03).
 * Reine Funktionen: Zeichensatz, CSV-Zerlegung, Spaltenerkennung, Beträge, Datumsangaben,
 * Dublettenerkennung. Keine Bankverbindung, alles lokal.
 *
 * Bankprofile sind Erkennungshilfen nach öffentlich dokumentierten Exportformaten
 * [UNVERIFIZIERT – Banken ändern Formate]. Unbekannte Formate werden über
 * Spaltennamen erkannt und lassen sich in der Vorschau manuell zuordnen.
 */
import { normalize } from './categorize';

export type ImportField = 'date' | 'valueDate' | 'amount' | 'debit' | 'credit' | 'sign' | 'counterparty' | 'payer' | 'purpose' | 'bookingText' | 'currency' | 'status';

export const FIELD_LABEL: Record<ImportField, string> = {
  date: 'Buchungsdatum',
  valueDate: 'Wertstellung',
  amount: 'Betrag',
  debit: 'Soll (Ausgang)',
  credit: 'Haben (Eingang)',
  sign: 'Soll/Haben-Kennzeichen',
  counterparty: 'Empfänger/Auftraggeber',
  payer: 'Zahlungspflichtiger (bei Eingängen)',
  purpose: 'Verwendungszweck',
  bookingText: 'Buchungstext',
  currency: 'Währung',
  status: 'Status',
};

export type Mapping = Partial<Record<ImportField, number>>;

/** Spaltennamen (normalisiert) je Feld, in absteigender Eindeutigkeit. */
const SYNONYMS: Record<ImportField, string[]> = {
  date: ['buchungstag', 'buchungsdatum', 'buchung', 'datum', 'booking date', 'date', 'belegdatum'],
  valueDate: ['valutadatum', 'wertstellung', 'valuta', 'wertstellungsdatum', 'value date'],
  amount: ['betrag (eur)', 'betrag (€)', 'betrag in eur', 'betrag', 'umsatz', 'amount', 'betrag (eur)'],
  debit: ['soll', 'ausgang', 'belastung'],
  credit: ['haben', 'eingang', 'gutschrift'],
  sign: ['soll/haben', 's/h'],
  counterparty: ['beguenstigter/zahlungspflichtiger', 'begunstigter/zahlungspflichtiger', 'auftraggeber/empfanger', 'name zahlungsbeteiligter', 'zahlungsempfanger*in', 'zahlungsempfanger', 'empfanger', 'beguenstigter', 'begunstigter', 'auftraggeber', 'payee', 'beschreibung', 'name'],
  payer: ['zahlungspflichtige*r', 'zahlungspflichtiger'],
  purpose: ['verwendungszweck', 'vorgang/verwendungszweck', 'buchungsdetails', 'purpose', 'reference', 'verwendung'],
  bookingText: ['buchungstext', 'umsatztyp', 'umsatzart', 'transaktionstyp', 'vorgang', 'transaction type'],
  currency: ['waehrung', 'wahrung', 'currency'],
  status: ['status'],
};

export interface BankProfile {
  id: string;
  label: string;
  /** Normalisierte Spaltennamen, die alle im Kopf vorkommen müssen. */
  signature: string[];
  dateFormat: 'dmy' | 'ymd';
}

export const PROFILES: BankProfile[] = [
  { id: 'sparkasse-camt-v2', label: 'Sparkasse (CSV-CAMT V2)', signature: ['auftragskonto', 'buchungstag', 'valutadatum', 'beguenstigter/zahlungspflichtiger'], dateFormat: 'dmy' },
  { id: 'ing', label: 'ING', signature: ['buchung', 'valuta', 'auftraggeber/empfanger', 'buchungstext'], dateFormat: 'dmy' },
  { id: 'dkb-2023', label: 'DKB (Format ab 2023)', signature: ['buchungsdatum', 'wertstellung', 'status', 'zahlungsempfanger*in'], dateFormat: 'dmy' },
  { id: 'dkb-alt', label: 'DKB (älteres Format)', signature: ['buchungstag', 'wertstellung', 'beguenstigter / auftraggeber'], dateFormat: 'dmy' },
  { id: 'volksbank', label: 'Volksbank/Raiffeisenbank', signature: ['buchungstag', 'valuta', 'name zahlungsbeteiligter'], dateFormat: 'dmy' },
  { id: 'comdirect', label: 'comdirect', signature: ['buchungstag', 'wertstellung (valuta)', 'vorgang', 'buchungstext'], dateFormat: 'dmy' },
];

// ---------- Zeichensatz und CSV ----------

/** UTF-8 (mit/ohne BOM), sonst Windows-1252 (ältere Bankexporte). */
export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^﻿/, '');
}

export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).slice(0, 30);
  const score = (d: string) => lines.reduce((s, l) => s + (l.split(d).length - 1), 0);
  return [';', ',', '\t'].sort((a, b) => score(b) - score(a))[0]!;
}

/** CSV nach RFC 4180 (Anführungszeichen, verdoppelte Anführungszeichen, Zeilenumbrüche im Feld). */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((f) => f.trim()));
}

const headerKey = (s: string) => normalize(s).replace(/"/g, '');

function findColumn(header: string[], field: ImportField, used: Set<number>): number | undefined {
  const keys = header.map(headerKey);
  for (const syn of SYNONYMS[field]) {
    const i = keys.findIndex((k, idx) => !used.has(idx) && k === syn);
    if (i >= 0) return i;
  }
  for (const syn of SYNONYMS[field]) {
    if (syn.length < 5) continue;
    const i = keys.findIndex((k, idx) => !used.has(idx) && k.startsWith(syn));
    if (i >= 0) return i;
  }
  return undefined;
}

export function detectMapping(header: string[]): Mapping {
  const used = new Set<number>();
  const m: Mapping = {};
  const order: ImportField[] = ['valueDate', 'date', 'sign', 'amount', 'debit', 'credit', 'counterparty', 'payer', 'purpose', 'bookingText', 'currency', 'status'];
  for (const f of order) {
    const i = findColumn(header, f, used);
    if (i !== undefined) { m[f] = i; used.add(i); }
  }
  return m;
}

export function detectProfile(header: string[]): BankProfile | null {
  const keys = new Set(header.map(headerKey));
  return PROFILES.find((p) => p.signature.every((s) => keys.has(s))) ?? null;
}

/** Kopfzeile: erste Zeile, in der Datum und Betrag (oder Soll/Haben) erkannt werden. Vorspann wird übersprungen. */
export function findHeaderRow(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const m = detectMapping(rows[i]!);
    if (m.date !== undefined && (m.amount !== undefined || (m.debit !== undefined && m.credit !== undefined))) return i;
  }
  return -1;
}

// ---------- Werte ----------

/** Betrag in Cent. Erkennt 1.234,56 / 1234.56 / 1,234.56 / 12,34- / +12,34 € / (12,34). */
export function parseAmountCents(raw: string): bigint | null {
  let s = raw.replace(/[€\s ]|EUR/gi, '');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let intPart: string;
  let frac = '';
  if (lastComma > lastDot) {
    intPart = s.slice(0, lastComma).replace(/\./g, '');
    frac = s.slice(lastComma + 1);
  } else if (lastDot > lastComma) {
    const after = s.slice(lastDot + 1);
    // "1.234" ohne Komma: Tausenderpunkt, wenn genau 3 Ziffern folgen und mehrere Punkte oder kein Komma-Format
    if (after.length === 3 && lastComma < 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) { intPart = s.replace(/\./g, ''); }
    else { intPart = s.slice(0, lastDot).replace(/,/g, ''); frac = after; }
  } else intPart = s;
  if (!/^\d+$/.test(intPart) || !/^\d{0,2}$/.test(frac)) return null;
  const cents = BigInt(intPart) * 100n + BigInt((frac || '0').padEnd(2, '0'));
  return neg ? -cents : cents;
}

/** Datum → YYYY-MM-DD. Unterstützt TT.MM.JJJJ, TT.MM.JJ, JJJJ-MM-TT, TT/MM/JJJJ. */
export function parseDateDe(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(s);
  if (r) {
    d = +r[1]!; m = +r[2]!; y = +r[3]!;
    if (r[3]!.length === 2) y += 2000;
  } else if ((r = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) {
    y = +r[1]!; m = +r[2]!; d = +r[3]!;
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ---------- Zeilen ----------

export type RowState = 'neu' | 'dublette' | 'moeglich' | 'vorgemerkt' | 'fehler';

export interface ImportRow {
  line: number; // Zeile in der Datei (1-basiert)
  date: string;
  valueDate: string | null;
  amountMinor: bigint;
  counterparty: string | null;
  purpose: string | null;
  hash: string;
  state: RowState;
  note: string;
  /** Vom Nutzer gewählt: importieren ja/nein. */
  selected: boolean;
}

export interface ParsedFile {
  delimiter: string;
  headerRow: number;
  header: string[];
  profile: BankProfile | null;
  mapping: Mapping;
  rows: string[][]; // Datenzeilen nach dem Kopf
}

export function analyzeFile(bytes: Uint8Array): ParsedFile {
  const text = decodeText(bytes);
  const delimiter = detectDelimiter(text);
  const all = parseCsv(text, delimiter);
  const headerRow = findHeaderRow(all);
  if (headerRow < 0) throw new Error('Keine Kopfzeile mit Datum und Betrag gefunden. Ist das ein Umsatz-Export im CSV-Format?');
  const header = all[headerRow]!;
  return { delimiter, headerRow, header, profile: detectProfile(header), mapping: detectMapping(header), rows: all.slice(headerRow + 1) };
}

const cell = (r: string[], i: number | undefined) => (i === undefined ? '' : (r[i] ?? '').trim());

/** Wandelt Datenzeilen anhand der Zuordnung um. Zeilen mit Fehlern bleiben sichtbar (state 'fehler'). */
export function mapRows(file: ParsedFile, mapping: Mapping): RowDraft[] {
  const out: RowDraft[] = [];
  file.rows.forEach((r, idx) => {
    const line = file.headerRow + idx + 2;
    const date = parseDateDe(cell(r, mapping.date));
    let amount: bigint | null = null;
    if (mapping.amount !== undefined) amount = parseAmountCents(cell(r, mapping.amount));
    else {
      const debit = parseAmountCents(cell(r, mapping.debit));
      const credit = parseAmountCents(cell(r, mapping.credit));
      if (debit !== null && debit !== 0n) amount = debit > 0n ? -debit : debit;
      else if (credit !== null) amount = credit < 0n ? -credit : credit;
    }
    if (amount !== null && mapping.sign !== undefined) {
      const s = normalize(cell(r, mapping.sign));
      if (s.startsWith('s') && amount > 0n) amount = -amount;
      if (s.startsWith('h') && amount < 0n) amount = -amount;
    }
    const currency = cell(r, mapping.currency).toUpperCase();
    const status = normalize(cell(r, mapping.status));
    const purposeParts = [cell(r, mapping.purpose)];
    const bookingText = cell(r, mapping.bookingText);
    const draft: RowDraft = {
      line,
      date: date ?? '',
      valueDate: parseDateDe(cell(r, mapping.valueDate)),
      amountMinor: amount ?? 0n,
      counterparty: ((amount ?? 0n) > 0n && cell(r, mapping.payer)) || cell(r, mapping.counterparty) || bookingText || null,
      purpose: purposeParts.filter(Boolean).join(' ') || null,
    };
    if (!date) draft.error = 'Datum nicht lesbar';
    else if (amount === null) draft.error = 'Betrag nicht lesbar';
    else if (amount === 0n) draft.error = 'Betrag ist 0';
    else if (currency && currency !== 'EUR' && currency !== '€') draft.error = `Währung ${currency} wird nicht unterstützt`;
    if (/vorgemerkt|pending|ausstehend/.test(status)) draft.pending = true;
    out.push(draft);
  });
  return out;
}

export interface RowDraft {
  line: number;
  date: string;
  valueDate: string | null;
  amountMinor: bigint;
  counterparty: string | null;
  purpose: string | null;
  error?: string;
  pending?: boolean;
}

/** Fingerabdruck einer Buchung: Konto, Datum, Betrag, Texte (normalisiert) und laufende Nummer gleicher Buchungen. */
export async function rowHash(accountId: string, d: RowDraft, occurrence: number): Promise<string> {
  const key = [accountId, d.date, d.amountMinor.toString(), normalize(d.counterparty), normalize(d.purpose), occurrence].join('|');
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key) as BufferSource));
  return Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ExistingTx {
  booking_date: string;
  amount_minor: number;
  import_hash: string | null;
  counterparty: string | null;
}

const DAY = 86_400_000;

/**
 * Prüft Zeilen gegen vorhandene Buchungen.
 * - dublette: gleicher Fingerabdruck wurde schon importiert → nicht importieren.
 * - moeglich: manuell erfasste Buchung (ohne Fingerabdruck) mit gleichem Betrag ±2 Tage → standardmäßig nicht importieren.
 * - Gleiche Beträge am gleichen Tag mit anderer Gegenpartei sind KEINE Dubletten.
 * - Identische Zeilen innerhalb der Datei werden durchgezählt und beide importiert.
 */
export async function classifyRows(accountId: string, drafts: RowDraft[], existing: ExistingTx[]): Promise<ImportRow[]> {
  const known = new Set(existing.map((e) => e.import_hash).filter((h): h is string => !!h));
  const manual = existing.filter((e) => !e.import_hash);
  const usedManual = new Set<ExistingTx>();
  const seen = new Map<string, number>();
  const out: ImportRow[] = [];
  for (const d of drafts) {
    const base = [d.date, d.amountMinor, normalize(d.counterparty), normalize(d.purpose)].join('|');
    const occ = seen.get(base) ?? 0;
    seen.set(base, occ + 1);
    const hash = await rowHash(accountId, d, occ);
    const row: ImportRow = { line: d.line, date: d.date, valueDate: d.valueDate, amountMinor: d.amountMinor, counterparty: d.counterparty, purpose: d.purpose, hash, state: 'neu', note: '', selected: true };
    if (d.error) Object.assign(row, { state: 'fehler', note: d.error, selected: false });
    else if (d.pending) Object.assign(row, { state: 'vorgemerkt', note: 'Vorgemerkt, noch nicht gebucht – beim nächsten Import übernehmen', selected: false });
    else if (known.has(hash)) Object.assign(row, { state: 'dublette', note: 'Bereits importiert', selected: false });
    else {
      const t = Date.parse(d.date);
      const twin = manual.find((e) => !usedManual.has(e) && BigInt(e.amount_minor) === d.amountMinor && Math.abs(Date.parse(e.booking_date) - t) <= 2 * DAY);
      if (twin) {
        usedManual.add(twin);
        Object.assign(row, { state: 'moeglich', note: `Ähnlich zu manuell erfasster Buchung am ${twin.booking_date.split('-').reverse().join('.')}${twin.counterparty ? ` (${twin.counterparty})` : ''}`, selected: false });
      }
    }
    out.push(row);
  }
  return out;
}
