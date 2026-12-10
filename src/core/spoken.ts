import { parseEuroInput } from './money';
import { parseQty } from './quantity';
import { OPEN_TARGETS, type OpenTarget, type QuickIntent } from './quickLink';

/**
 * Sprach-/Freitext-Schnellerfassung (11.4, ADR-048). Läuft vollständig lokal und regelbasiert;
 * der Text kommt aus der iOS-Diktierfunktion der Tastatur oder aus einem Siri-Kurzbefehl
 * („Diktierten Text“). Ergebnis ist immer nur ein Vorschlag, der vor dem Speichern bestätigt wird.
 */
export interface SpokenResult {
  intent: QuickIntent;
  /** Sicherheit der Erkennung; unter 0,6 fragt die Oberfläche nach. */
  confidence: number;
  /** Was unklar ist (z. B. „Betrag fehlt“). */
  notes: string[];
  /** Alternative Deutungen bei Mehrdeutigkeit. */
  alternatives: QuickIntent[];
}

const pad = (n: number) => String(n).padStart(2, '0');
const addDays = (d: string, n: number) => {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
const WEEKDAYS = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag'];
const NUMBER_WORDS: Record<string, number> = { ein: 1, eine: 1, einen: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, zwanzig: 20, dreißig: 30, fünfzig: 50, hundert: 100 };
const UNITS: Record<string, string> = { liter: 'l', l: 'l', kilo: 'kg', kilogramm: 'kg', kg: 'kg', gramm: 'g', g: 'g', stück: 'Stk', stk: 'Stk', packung: 'Pkg', packungen: 'Pkg', flasche: 'Fl', flaschen: 'Fl', dose: 'Dose', dosen: 'Dose' };

const clean = (s: string) => s.replace(/[„“"!?]/g, ' ').replace(/[.,;:]+\s*$/, '').replace(/\s+/g, ' ').trim();
/** Wortgrenze, die auch Umlaute kennt (\\b in JavaScript kennt nur ASCII). */
const B = '(?:(?<![\\p{L}\\d])(?=[\\p{L}\\d])|(?<=[\\p{L}\\d])(?![\\p{L}\\d]))';
const R = (src: string, flags = '') => new RegExp(src.replace(/\\b/g, B), `${flags}u`);
const cap = (s: string) => (s ? s[0]!.toLocaleUpperCase('de') + s.slice(1) : s);

/** Datum aus „heute“, „morgen“, „übermorgen“, Wochentag, „am 12.12.“ – sonst null. Entfernt den Teil aus dem Text. */
export function takeDate(text: string, today: string): { date: string | null; rest: string } {
  let rest = text;
  let date: string | null = null;
  const set = (re: RegExp, fn: (m: RegExpExecArray) => string | null) => {
    if (date) return;
    const m = re.exec(rest);
    if (!m) return;
    const d = fn(m);
    if (d) { date = d; rest = (rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length)).trim(); }
  };
  set(R(String.raw`\b(?:für |bis |ab )?übermorgen\b`, 'i'), () => addDays(today, 2));
  set(R(String.raw`\b(?:für |bis |ab )?morgen\b`, 'i'), () => addDays(today, 1));
  set(R(String.raw`\b(?:für |bis |ab )?heute\b`, 'i'), () => today);
  set(R(String.raw`\b(?:am |bis |für )?(\d{1,2})\.(\d{1,2})\.(\d{2,4})?`), (m) => {
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : +today.slice(0, 4);
    const d = `${y}-${pad(+m[2]!)}-${pad(+m[1]!)}`;
    const chk = new Date(Date.UTC(y, +m[2]! - 1, +m[1]!));
    if (chk.getUTCMonth() !== +m[2]! - 1 || chk.getUTCDate() !== +m[1]!) return null;
    return !m[3] && d < today ? `${y + 1}${d.slice(4)}` : d;
  });
  set(R(String.raw`\b(?:am |bis |für |nächsten |kommenden )*(` + WEEKDAYS.join('|') + String.raw`)\b`, 'i'), (m) => {
    const target = WEEKDAYS.indexOf(m[1]!.toLowerCase());
    const cur = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
    let diff = (target - cur + 7) % 7;
    if (diff === 0) diff = 7;
    return addDays(today, diff);
  });
  return { date, rest };
}

/** Uhrzeit aus „um 15 Uhr“, „um 9:30“, „15:00 Uhr“. */
export function takeTime(text: string): { time: string | null; rest: string } {
  const m = R(String.raw`\b(?:um )?([01]?\d|2[0-3])(?:[:.]([0-5]\d))? ?uhr\b|\bum ([01]?\d|2[0-3])[:.]([0-5]\d)\b`, 'i').exec(text);
  if (!m) return { time: null, rest: text };
  const h = m[1] ?? m[3]!, min = m[2] ?? m[4] ?? '00';
  return { time: `${pad(+h)}:${min}`, rest: (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).trim() };
}

/** Betrag aus „25 Euro“, „25,50 €“, „zwölf Euro“, „3 Euro 50“. */
export function takeAmount(text: string): { amount: string | null; rest: string } {
  const re = R(String.raw`(\d{1,6}(?:[.,]\d{1,2})?|[a-zäöüß]+)\s?(?:€|euro|eur)(?![\p{L}])(?:\s?(\d{1,2})\b(?!\s?(?:uhr|liter|kg|stück)))?`, 'i');
  const m = re.exec(text);
  if (!m) return { amount: null, rest: text };
  let base = m[1]!;
  if (!/^\d/.test(base)) {
    const n = NUMBER_WORDS[base.toLowerCase()];
    if (n === undefined) return { amount: null, rest: text };
    base = String(n);
  }
  const cents = m[2] ? `,${m[2].padStart(2, '0')}` : '';
  const amount = base.includes(',') || base.includes('.') ? base.replace('.', ',') : base + cents;
  try { if (parseEuroInput(amount).minor <= 0n) return { amount: null, rest: text }; } catch { return { amount: null, rest: text }; }
  return { amount, rest: (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).trim() };
}

/** Menge mit Einheit am Anfang: „2 Liter Milch“, „drei Äpfel“, „500 g Mehl“. */
export function takeQty(text: string): { qty: string | null; unit: string | null; rest: string } {
  const m = /^(\d+(?:[.,]\d+)?|[a-zäöüß]+)\s+(?:([a-zäöüß]+)\s+)?(.+)$/i.exec(text.trim());
  if (!m) return { qty: null, unit: null, rest: text };
  let n = m[1]!;
  if (!/^\d/.test(n)) {
    const w = NUMBER_WORDS[n.toLowerCase()];
    if (w === undefined) return { qty: null, unit: null, rest: text };
    n = String(w);
  }
  const unitWord = m[2]?.toLowerCase();
  const unit = unitWord && UNITS[unitWord] ? UNITS[unitWord]! : null;
  const rest = unit ? m[3]! : `${m[2] ? m[2] + ' ' : ''}${m[3]}`;
  try { return { qty: parseQty(n.replace(',', '.')), unit, rest: rest.trim() }; } catch { return { qty: null, unit: null, rest: text }; }
}

const OPEN_WORDS: [RegExp, OpenTarget][] = [
  [/einkaufsliste|einkaufszettel/, 'einkaufsliste'], [/finanz|haushaltsbuch|konten|kontostand/, 'finanzen'], [/aufgaben|to-?do/, 'aufgaben'], [/kalender|termine/, 'kalender'],
  [/vorr[äa]te|vorratskammer|kühlschrank/, 'vorraete'], [/zähler/, 'zaehler'], [/smart ?home|geräte/, 'smarthome'], [/assistent|hinweise/, 'assistent'],
  [/backup|sicherung/, 'backup'], [/erinnerungen|mitteilungen/, 'erinnerungen'], [/dokumente/, 'dokumente'], [/wäsche/, 'waesche'], [/putzplan|putzen|reinigung/, 'putzen'], [/übersicht|start/, 'uebersicht'],
];

/** Deutet einen deutschen Satz als Schnellerfassung. null = nicht verstanden. */
export function parseSpoken(input: string, today: string): SpokenResult | null {
  const raw = clean(input).slice(0, 200);
  if (!raw) return null;
  const t = raw.toLowerCase().replace(/^(hey |hallo )?siri,? /, '').replace(/^(bitte |myhome,? )/, '').trim();
  const notes: string[] = [];
  const res = (intent: QuickIntent, confidence: number, alternatives: QuickIntent[] = []): SpokenResult => ({ intent, confidence, notes, alternatives });

  // Öffnen
  let m = /^(?:öffne|zeige?|zeig mir|geh zu|wechsle zu)\s+(?:mir\s+)?(?:die |den |das |meine[nr]? )?(.+)$/.exec(t);
  if (m) {
    const hit = OPEN_WORDS.find(([re]) => re.test(m![1]!));
    if (hit && OPEN_TARGETS.includes(hit[1])) return res({ typ: 'oeffnen', ziel: hit[1] }, 0.9);
  }
  // Backup
  if (R(String.raw`\b(starte|mache?|erstelle)\b.*\b(backup|sicherung)\b|^(backup|sicherung)( starten| jetzt)?$`).test(t)) return res({ typ: 'backup' }, 0.95);
  // Anwesenheit
  if (R(String.raw`abwesenheit(smodus)?\b.*\b(an|ein|aktivier)|aktiviere (den )?abwesenheit|ich (bin|gehe) (jetzt )?(weg|los|unterwegs)|ich verlasse die wohnung`).test(t)) return res({ typ: 'anwesenheit', status: 'abwesend' }, 0.9);
  if (R(String.raw`anwesenheit(smodus)?\b.*\b(an|ein|aktivier)|aktiviere (den )?anwesenheit|ich bin (wieder )?(zu ?hause|daheim|da)\b`).test(t)) return res({ typ: 'anwesenheit', status: 'anwesend' }, 0.9);
  // Szene
  m = /^(?:aktiviere|starte)\s+(?:die\s+)?szene\s+(.+)$|^szene\s+(.+?)(?:\s+(?:aktivieren|starten))?$/.exec(t);
  if (m) return res({ typ: 'szene', name: cap((m[1] ?? m[2])!.trim()) }, 0.85);
  // Gerät schalten: „schalte das Wohnzimmerlicht aus“, „mach das Licht im Bad an“
  m = /^(?:schalte|mach|mache)\s+(?:das |die |den )?(.+?)\s+(an|aus|ein)$/.exec(t);
  if (m) return res({ typ: 'geraet', name: cap(m[1]!.replace(/^(licht im |licht in der )/, 'Licht ')), aktion: m[2] === 'aus' ? 'aus' : 'an' }, 0.8);
  // Einkaufsliste: „füge Milch zur Einkaufsliste hinzu“, „Milch auf die Einkaufsliste“, „kaufe Brot“
  m = /^(?:füge|setze|schreib(?:e)?|pack(?:e)?)\s+(.+?)\s+(?:zur|auf die|in die)\s+einkaufsliste(?:\s+hinzu)?$/.exec(t)
    ?? /^(.+?)\s+(?:zur|auf die)\s+einkaufsliste(?:\s+hinzufügen)?$/.exec(t)
    ?? /^(?:kaufe?|einkauf(?:en)?|einkaufsliste:?)\s+(.+)$/.exec(t);
  if (m) {
    const q = takeQty(m[1]!);
    const name = cap(q.rest.replace(/^(noch |etwas |ein paar )/, '').trim());
    if (!name) return null;
    return res({ typ: 'einkauf', artikel: name, menge: q.qty, ...(q.unit ? { einheit: q.unit } : {}) }, 0.9);
  }
  // Vorrat verbraucht
  m = /^(?:ich habe |habe )?(.+?)\s+(?:verbraucht|aufgebraucht|ist alle|sind alle|leer)$/.exec(t) ?? /^vorrat\s+(.+?)\s+verbraucht$/.exec(t);
  if (m) {
    const q = takeQty(m[1]!.replace(/^(den |die |das )/, ''));
    return res({ typ: 'vorrat', produkt: cap(q.rest), menge: q.qty }, 0.75);
  }
  // Zählerstand
  m = /^(?:erfasse |neuer )?(?:den )?zählerstand\s+(?:für\s+|vom\s+|von\s+)?([a-zäöüß ]+?)\s+([\d.,]+)\s*(?:kwh|m3|m³|kubikmeter)?$/.exec(t) ?? /^(strom|gas|wasser)(?:zähler)?\s+([\d.,]+)\s*(?:kwh|m3|m³)?$/.exec(t);
  if (m) {
    let stand: string | null = null;
    try { stand = parseQty(m[2]!.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); } catch { notes.push('Stand nicht lesbar'); }
    return res({ typ: 'zaehler', zaehler: cap(m[1]!.trim()), stand }, stand ? 0.85 : 0.5);
  }
  // Ausgabe / Einnahme
  const isIncome = R(String.raw`\b(einnahme|eingenommen|bekommen|erhalten|gutschrift|rückerstattung)\b`).test(t);
  const isExpense = R(String.raw`\b(ausgabe|ausgegeben|bezahlt|gekauft|gezahlt|kosten|kostet)\b`).test(t);
  const amt = takeAmount(t);
  if (isIncome || isExpense || (amt.amount && !R(String.raw`\b(aufgabe|termin|einkaufsliste)\b`).test(t))) {
    let rest = amt.rest
      .replace(R(String.raw`\b(erfasse|notiere|buche|trage|ein|eine|einen|neue|ausgabe|einnahme|von|über|in höhe von|ausgegeben|bezahlt|gezahlt|bekommen|erhalten|habe|ich|heute)\b`, 'g'), ' ')
      .replace(/\s+/g, ' ').trim();
    const fm = R(String.raw`\b(?:für|bei|beim|im|an)\s+(.+)$`).exec(rest);
    const zweck = fm ? cap(fm[1]!.trim()) : rest ? cap(rest) : null;
    if (!amt.amount) notes.push('Betrag fehlt');
    const base = { betrag: amt.amount, text: null, zweck };
    const intent: QuickIntent = isIncome ? { typ: 'einnahme', ...base } : { typ: 'ausgabe', ...base };
    const alternatives: QuickIntent[] = !isIncome && !isExpense ? [{ typ: 'einnahme', ...base }] : [];
    return res(intent, amt.amount ? (isIncome || isExpense ? 0.9 : 0.65) : 0.5, alternatives);
  }
  // Termin
  if (R(String.raw`\btermin\b`).test(t)) {
    const d = takeDate(t, today);
    const tm = takeTime(d.rest);
    const titel = cap(tm.rest.replace(R(String.raw`\b(erstelle|neuer|einen|trage|ein|termin|am|um|für)\b`, 'g'), ' ').replace(/[:,]/g, ' ').replace(/\s+/g, ' ').trim());
    if (!d.date) notes.push('Datum fehlt');
    return res({ typ: 'termin', titel: titel || 'Termin', datum: d.date, zeit: tm.time }, titel ? 0.85 : 0.55);
  }
  // Aufgabe: „erstelle eine Aufgabe für morgen: Müll rausbringen“, „erinnere mich morgen an X“
  if (R(String.raw`\b(aufgabe|erinnere mich|to-?do|nicht vergessen)\b`).test(t)) {
    const d = takeDate(t, today);
    const titel = cap(d.rest.replace(R(String.raw`\b(erstelle|neue|eine|aufgabe|erinnere mich|mich|an|daran|to-?do|nicht vergessen|zu|für)\b`, 'g'), ' ').replace(/[:,]/g, ' ').replace(/\s+/g, ' ').trim());
    if (!titel) { notes.push('Was ist zu tun?'); }
    return res({ typ: 'aufgabe', titel: titel || 'Neue Aufgabe', faellig: d.date }, titel ? 0.9 : 0.5);
  }
  // Fallback: kurzer Text ohne Signalwort → Aufgabe oder Einkauf? Nachfragen.
  if (raw.split(' ').length <= 6) {
    const d = takeDate(raw, today);
    return res({ typ: 'aufgabe', titel: cap(d.rest || raw), faellig: d.date }, 0.4, [{ typ: 'einkauf', artikel: cap(raw), menge: null }]);
  }
  return null;
}
