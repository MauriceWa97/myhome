import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { DEADLINE_KIND_LABEL, upcomingDeadlines } from '../../core/deadlines';
import { stepDate, type Repeat, type Tasks } from '../../core/tasks';
import { buildIcs, type IcsEntry } from '../../core/ics';
import type { Money } from '../../core/money';
import type { Ledger } from '../finance/ledger';
import type { Orders } from '../orders/orders';
import type { Waste } from '../waste/waste';

/**
 * Kalender (Modul 08): eigene Termine plus abgeleitete Einträge, die zur Laufzeit über die
 * Modul-APIs gelesen und nie kopiert werden (Fristen, Aufgaben, erwartete Zahlungen, Lieferungen).
 */

export class CalendarError extends Error {}

export type EntryKind = 'termin' | 'frist' | 'aufgabe' | 'zahlung' | 'lieferung' | 'abfuhr';
export const ENTRY_KIND_LABEL: Record<EntryKind, string> = { termin: 'Termin', frist: 'Frist', aufgabe: 'Aufgabe', zahlung: 'Zahlung', lieferung: 'Lieferung', abfuhr: 'Abfuhr' };

export interface CalEntry {
  key: string;
  kind: EntryKind;
  date: string;
  endDate?: string | null;
  time?: string | null;
  endTime?: string | null;
  title: string;
  detail?: string | null;
  amount?: Money | null;
  /** Herkunft: Tabelle und ID des Quell-Eintrags (zum Öffnen). */
  sourceType: string;
  sourceId: string;
  sourceModule: string;
  /** Zahlungen sind Prognosen, keine Buchungen. */
  forecast?: boolean;
}

export interface EventRow {
  id: string; title: string; start_date: string; end_date: string | null; start_time: string | null; end_time: string | null; location: string | null;
  repeat: string | null; repeat_until: string | null; reminder_minutes: number | null; notes: string | null; version: number;
}
export interface CalEvent extends EventRow { rep: Pick<Repeat, 'every' | 'unit' | 'day'> | null }
export interface EventInput {
  title: string; startDate: string; endDate?: string | null; startTime?: string | null; endTime?: string | null; location?: string | null;
  repeat?: { every: number; unit: Repeat['unit'] } | null; repeatUntil?: string | null; reminderMinutes?: number | null; notes?: string | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const dayDiff = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);
function addDays(s: string, n: number) {
  const t = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + n));
  return t.toISOString().slice(0, 10);
}

export function parseEvent(r: EventRow): CalEvent {
  let rep: CalEvent['rep'] = null;
  try { rep = r.repeat ? JSON.parse(r.repeat) : null; } catch { rep = null; }
  return { ...r, rep };
}

/** Beginn-Daten aller Wiederholungen, deren Zeitraum [from, to] berührt (höchstens `limit`). */
export function occurrenceStarts(e: CalEvent, from: string, to: string, limit = 400): string[] {
  const len = e.end_date ? dayDiff(e.start_date, e.end_date) : 0;
  const out: string[] = [];
  let d = e.start_date;
  for (let i = 0; i < 20000 && out.length < limit; i++) {
    if (d > to || (e.repeat_until && d > e.repeat_until)) break;
    if (addDays(d, len) >= from) out.push(d);
    if (!e.rep) break;
    d = stepDate(d, { every: e.rep.every, unit: e.rep.unit, basis: 'faellig', day: e.rep.day });
  }
  return out;
}

export interface CalendarSources { tasks: Tasks | null; ledger: Ledger | null; orders: Orders | null; waste?: Waste | null; activeModules: Set<string> }

const DEADLINE_SOURCE: Record<string, string> = { 'contracts.contracts': 'con_contract', 'org.orders': 'ord_order', 'home.warranty': 'war_coverage', 'home.lease': 'lease_item' };

export class Calendar {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
    private readonly sources: CalendarSources,
  ) {}

  private check(i: EventInput) {
    if (!clean(i.title)) throw new CalendarError('Titel fehlt');
    if (!DATE.test(i.startDate)) throw new CalendarError('Datum fehlt');
    if (i.endDate && (!DATE.test(i.endDate) || i.endDate < i.startDate)) throw new CalendarError('Ende liegt vor dem Beginn');
    if (i.startTime && !TIME.test(i.startTime)) throw new CalendarError('Uhrzeit ungültig');
    if (i.endTime && (!TIME.test(i.endTime) || !i.startTime)) throw new CalendarError('Endzeit nur mit Beginn-Uhrzeit');
    if (i.endTime && i.startTime && (!i.endDate || i.endDate === i.startDate) && i.endTime <= i.startTime) throw new CalendarError('Ende liegt vor dem Beginn');
    if (i.repeat && (!Number.isInteger(i.repeat.every) || i.repeat.every < 1 || i.repeat.every > 365 || !['tage', 'wochen', 'monate', 'jahre'].includes(i.repeat.unit))) throw new CalendarError('Wiederholung ungültig');
    if (i.repeatUntil && (!DATE.test(i.repeatUntil) || i.repeatUntil < i.startDate)) throw new CalendarError('„Wiederholen bis“ ungültig');
    if (i.reminderMinutes != null && (!Number.isInteger(i.reminderMinutes) || i.reminderMinutes < 0 || i.reminderMinutes > 40320)) throw new CalendarError('Erinnerung ungültig');
  }

  private cols(i: EventInput) {
    const rep = i.repeat ? { every: i.repeat.every, unit: i.repeat.unit, ...(i.repeat.unit === 'monate' || i.repeat.unit === 'jahre' ? { day: +i.startDate.slice(8, 10) } : {}) } : null;
    return {
      title: clean(i.title), start_date: i.startDate, end_date: i.endDate && i.endDate !== i.startDate ? i.endDate : null, start_time: i.startTime || null,
      end_time: i.startTime ? i.endTime || null : null, location: clean(i.location), repeat: rep ? JSON.stringify(rep) : null, repeat_until: rep ? i.repeatUntil || null : null,
      reminder_minutes: i.reminderMinutes ?? null, notes: clean(i.notes),
    };
  }

  async create(i: EventInput): Promise<string> {
    this.check(i);
    return this.store.create('cal_event', this.cols(i));
  }

  async update(id: string, i: EventInput, version?: number) {
    this.check(i);
    await this.store.update('cal_event', id, this.cols(i), version);
  }

  async delete(id: string) {
    await this.store.softDelete('cal_event', id);
  }

  async events(): Promise<CalEvent[]> {
    return (await this.db.query<EventRow>('SELECT * FROM cal_event WHERE deleted_at IS NULL ORDER BY start_date, start_time')).map(parseEvent);
  }

  async event(id: string): Promise<CalEvent> {
    const [r] = await this.db.query<EventRow>('SELECT * FROM cal_event WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new CalendarError('Termin nicht gefunden');
    return parseEvent(r);
  }

  /** Alle Einträge im Zeitraum [from, to], sortiert nach Datum, Uhrzeit, Art. `today` steuert Prognosen. */
  async entries(from: string, to: string, today: string, opts: { kinds?: EntryKind[] } = {}): Promise<CalEntry[]> {
    const want = (k: EntryKind) => !opts.kinds || opts.kinds.includes(k);
    const out: CalEntry[] = [];
    if (want('termin')) {
      for (const e of await this.events()) {
        const len = e.end_date ? dayDiff(e.start_date, e.end_date) : 0;
        for (const d of occurrenceStarts(e, from, to)) {
          out.push({ key: `termin:${e.id}:${d}`, kind: 'termin', date: d, endDate: len ? addDays(d, len) : null, time: e.start_time, endTime: e.end_time, title: e.title, detail: e.location, sourceType: 'cal_event', sourceId: e.id, sourceModule: 'org.calendar' });
        }
      }
    }
    if (want('frist')) {
      for (const d of await upcomingDeadlines(this.db, new Set([...this.sources.activeModules, 'core']), from)) {
        if (d.date > to) break;
        out.push({ key: `frist:${d.id}`, kind: 'frist', date: d.date, title: `${DEADLINE_KIND_LABEL[d.kind] ?? 'Frist'}: ${d.title}`, detail: d.basis.split('\n').at(-1) ?? null, sourceType: DEADLINE_SOURCE[d.source_module] ?? 'deadline', sourceId: d.source_id, sourceModule: d.source_module });
      }
    }
    if (want('aufgabe') && this.sources.tasks) {
      for (const t of await this.sources.tasks.list(today)) {
        if (!t.due_date || t.due_date < from || t.due_date > to) continue;
        out.push({ key: `aufgabe:${t.id}`, kind: 'aufgabe', date: t.due_date, title: t.title, detail: t.overdue ? 'überfällig' : null, sourceType: 'task', sourceId: t.id, sourceModule: 'org.tasks' });
      }
    }
    if (want('zahlung') && this.sources.ledger && to >= today) {
      const flows = await this.sources.ledger.projectedFlows(today, to);
      const names = new Map((await this.sources.ledger.accounts({ includeArchived: true })).map((a) => [a.id, a.name]));
      flows.filter((f) => f.date >= from && !f.transfer).forEach((f, n) => out.push({
        key: `zahlung:${f.date}:${n}`, kind: 'zahlung', date: f.date, title: f.label || (f.amount.minor < 0n ? 'Ausgabe' : 'Einnahme'), amount: f.amount, forecast: true,
        detail: `${names.get(f.accountId) ?? ''}${f.overdue ? ' · überfällig, noch nicht gebucht' : f.source === 'serie' ? ' · aus Serie' : ' · geplant'}`, sourceType: 'fin_transaction', sourceId: f.accountId, sourceModule: 'finance.ledger',
      }));
    }
    if (want('lieferung') && this.sources.orders) {
      for (const o of await this.sources.orders.list(today)) {
        if (!['bestellt', 'versendet'].includes(o.delivery_status) || !o.expected_on || o.expected_on < from || o.expected_on > to) continue;
        out.push({ key: `lieferung:${o.id}`, kind: 'lieferung', date: o.expected_on, title: o.description, detail: [o.merchant, o.carrier, o.tracking_no].filter(Boolean).join(' · '), sourceType: 'ord_order', sourceId: o.id, sourceModule: 'org.orders' });
      }
    }
    if (want('abfuhr') && this.sources.waste) {
      for (const p of await this.sources.waste.pickups(from, to)) {
        out.push({ key: `abfuhr:${p.typeId}:${p.date}`, kind: 'abfuhr', date: p.date, title: p.typeName, detail: p.note, sourceType: 'waste_type', sourceId: p.typeId, sourceModule: 'org.waste' });
      }
    }
    const order: Record<EntryKind, number> = { termin: 0, frist: 1, abfuhr: 2, aufgabe: 3, lieferung: 4, zahlung: 5 };
    return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || order[a.kind] - order[b.kind]);
  }

  /**
   * Eigene Termine als Kalenderdatei. Wiederholungen werden für `months` Monate als Einzeltermine
   * ausgeschrieben (gleiche Monatsende-Regel wie in der App; stabile UIDs je Termin und Datum).
   */
  async eventsIcs(today: string, opts: { detailed: boolean; months?: number; now?: Date }): Promise<{ ics: string; count: number }> {
    const until = stepDate(today, { every: opts.months ?? 12, unit: 'monate', basis: 'faellig' });
    const entries: IcsEntry[] = [];
    for (const e of await this.events()) {
      const len = e.end_date ? dayDiff(e.start_date, e.end_date) : 0;
      for (const d of occurrenceStarts(e, today, until)) {
        const timed = !!e.start_time;
        entries.push({
          uid: `${e.id}-${d}@myhome`, date: d, endDate: len ? addDays(d, len) : null, start: e.start_time, end: e.end_time,
          summary: opts.detailed ? e.title : 'MyHome: Termin', location: opts.detailed ? e.location : null, description: opts.detailed ? e.notes ?? undefined : 'Details in MyHome.',
          reminderMinutes: timed && e.reminder_minutes != null ? [e.reminder_minutes] : [],
          reminderDays: !timed && e.reminder_minutes != null ? [Math.floor(e.reminder_minutes / 1440)] : [],
        });
      }
    }
    return { ics: buildIcs(entries, { calendarName: 'MyHome Termine', now: opts.now }), count: entries.length };
  }
}
