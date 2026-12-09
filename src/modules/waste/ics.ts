/** Minimaler, toleranter ICS-Leser für Abfuhrkalender der Kommunen (nur VEVENT mit DTSTART und SUMMARY). */

export interface IcsEvent { uid: string | null; date: string; summary: string }

function unescape(s: string) {
  return s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
}

export function parseIcsEvents(text: string, maxEvents = 5000): IcsEvent[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out: IcsEvent[] = [];
  let cur: { uid: string | null; date: string | null; summary: string | null } | null = null;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^BEGIN:VEVENT$/i.test(line)) { cur = { uid: null, date: null, summary: null }; continue; }
    if (/^END:VEVENT$/i.test(line)) {
      if (cur?.date && cur.summary) out.push({ uid: cur.uid, date: cur.date, summary: cur.summary });
      cur = null;
      if (out.length >= maxEvents) break;
      continue;
    }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const name = line.slice(0, i).split(';')[0]!.toUpperCase();
    const value = line.slice(i + 1);
    if (name === 'UID') cur.uid = value.trim().slice(0, 300) || null;
    else if (name === 'SUMMARY') cur.summary = unescape(value).slice(0, 200);
    else if (name === 'DTSTART') {
      const m = /^(\d{4})(\d{2})(\d{2})/.exec(value.trim());
      if (m) cur.date = `${m[1]}-${m[2]}-${m[3]}`;
    }
  }
  return out;
}

const GUESS: [RegExp, string, string][] = [
  [/rest|grau|schwarz/i, 'Restmüll', 'grau'],
  [/bio|grün|kompost/i, 'Biomüll', 'braun'],
  [/papier|pappe|blau|ppk/i, 'Papier', 'blau'],
  [/gelb|wertstoff|verpackung|lvp/i, 'Gelbe Tonne', 'gelb'],
  [/glas/i, 'Glas', 'gruen'],
  [/sperr/i, 'Sperrmüll', 'rot'],
  [/schadstoff|problem/i, 'Schadstoffmobil', 'rot'],
  [/baum|weihnacht/i, 'Weihnachtsbäume', 'gruen'],
];
/** Ordnet eine Termin-Bezeichnung einer Abfallart zu (Vorschlag, im Import änderbar). */
export function guessType(summary: string): { name: string; color: string } {
  for (const [re, name, color] of GUESS) if (re.test(summary)) return { name, color };
  return { name: summary.replace(/\s+/g, ' ').trim().slice(0, 40) || 'Abfuhr', color: 'grau' };
}
