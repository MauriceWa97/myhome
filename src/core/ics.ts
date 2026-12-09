/**
 * Kalenderdatei (iCalendar, RFC 5545) für Fristen. Ganztägige Termine mit Erinnerungen;
 * stabile UIDs, damit ein erneuter Import vorhandene Einträge aktualisiert statt verdoppelt.
 */
export interface IcsEntry {
  uid: string;
  date: string; // YYYY-MM-DD
  summary: string;
  description?: string;
  /** Erinnerungen in Tagen vor dem Termin (jeweils 9:00 Uhr Ortszeit), nur ganztägig. */
  reminderDays?: number[];
  /** Letzter Tag (einschließlich) bei mehrtägigen ganztägigen Terminen. */
  endDate?: string | null;
  /** Uhrzeit HH:MM (Ortszeit ohne Zeitzone, „floating“); ohne Angabe ganztägig. */
  start?: string | null;
  end?: string | null;
  location?: string | null;
  /** Erinnerungen in Minuten vor Beginn, nur mit Uhrzeit. */
  reminderMinutes?: number[];
  /** Zusätzliche Auslöser im ICS-Format relativ zum Beginn, z. B. „-PT5H“ (ganztägig: Vorabend 19 Uhr). */
  alarms?: string[];
}
const TIME = /^\d{2}:\d{2}$/;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Zeilen über 75 Byte falten (UTF-8, ohne Zeichen zu zerteilen). */
export function icsFold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const compact = (d: string) => d.replace(/-/g, '');
function nextDay(d: string) {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + 1));
  return t.toISOString().slice(0, 10);
}
function stamp(now: Date) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}
/** Auslöser relativ zum Tagesbeginn: n Tage vorher um 9:00 Uhr. */
export function triggerFor(days: number): string {
  if (days <= 0) return 'PT9H';
  return `-P${days - 1}DT15H`;
}

export function buildIcs(entries: IcsEntry[], opts: { calendarName?: string; now?: Date } = {}): string {
  const now = stamp(opts.now ?? new Date());
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MyHome//Fristen//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (opts.calendarName) lines.push(`X-WR-CALNAME:${icsEscape(opts.calendarName)}`);
  for (const e of entries) {
    if (!DATE.test(e.date)) throw new Error(`Ungültiges Datum: ${e.date}`);
    if (e.endDate && (!DATE.test(e.endDate) || e.endDate < e.date)) throw new Error(`Ungültiges Enddatum: ${e.endDate}`);
    const timed = !!e.start && TIME.test(e.start);
    if (timed) {
      const end = e.end && TIME.test(e.end) ? e.end : null;
      const endDate = e.endDate ?? e.date;
      lines.push('BEGIN:VEVENT', `UID:${icsEscape(e.uid)}`, `DTSTAMP:${now}`, `DTSTART:${compact(e.date)}T${e.start!.replace(':', '')}00`,
        end ? `DTEND:${compact(endDate)}T${end.replace(':', '')}00` : 'DURATION:PT1H', `SUMMARY:${icsEscape(e.summary)}`);
    } else {
      lines.push('BEGIN:VEVENT', `UID:${icsEscape(e.uid)}`, `DTSTAMP:${now}`, `DTSTART;VALUE=DATE:${compact(e.date)}`, `DTEND;VALUE=DATE:${compact(nextDay(e.endDate ?? e.date))}`,
        `SUMMARY:${icsEscape(e.summary)}`, 'TRANSP:TRANSPARENT');
    }
    if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    for (const d of timed ? [] : [...new Set(e.reminderDays ?? [])].sort((a, b) => b - a)) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(e.summary)}`, `TRIGGER:${triggerFor(d)}`, 'END:VALARM');
    }
    for (const m of timed ? [...new Set(e.reminderMinutes ?? [])].filter((x) => Number.isInteger(x) && x >= 0).sort((a, b) => b - a) : []) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(e.summary)}`, `TRIGGER:${m === 0 ? 'PT0M' : `-PT${m}M`}`, 'END:VALARM');
    }
    for (const t of (e.alarms ?? []).filter((x) => /^-?P(T?\d+[DHMS])+$|^-?P\d+DT\d+[HMS]$/.test(x))) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(e.summary)}`, `TRIGGER:${t}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
