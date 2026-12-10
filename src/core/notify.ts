import { buildIcs, type IcsEntry } from './ics';

/**
 * Erinnerungszentrale (11.2, ADR-046).
 *
 * Eine Web-App auf dem iPhone kann ohne Server keine Mitteilungen bei geschlossener App
 * zeigen (Web Push braucht einen Push-Absender, Notification Triggers und Periodic Sync
 * gibt es in Safari nicht). Zuverlässig ohne Server und ohne Kosten ist nur der
 * iPhone-Kalender: Erinnerungen werden als Kalenderdatei mit Weckern (VALARM) übergeben,
 * die iOS auch bei geschlossener App und nach einem Neustart auslöst.
 * In der App selbst gibt es eine Mitteilungszentrale mit Verlauf.
 */
export type NotifyCategory =
  | 'vertraege' | 'versicherungen' | 'aufgaben' | 'termine' | 'ruecksendungen' | 'erstattungen' | 'garantien' | 'wartung'
  | 'abfall' | 'lebensmittel' | 'budget' | 'zahlungen' | 'backup' | 'energie' | 'smarthome' | 'wohnung' | 'sonstiges';

export const NOTIFY_CATEGORIES: { id: NotifyCategory; label: string; lead: number[] }[] = [
  { id: 'vertraege', label: 'Kündigungsfristen', lead: [30, 7, 1] },
  { id: 'versicherungen', label: 'Versicherungsfristen', lead: [30, 7, 1] },
  { id: 'aufgaben', label: 'Aufgaben', lead: [0] },
  { id: 'termine', label: 'Termine', lead: [1] },
  { id: 'ruecksendungen', label: 'Rücksendefristen', lead: [3, 1] },
  { id: 'erstattungen', label: 'Ausstehende Rückerstattungen', lead: [1] },
  { id: 'garantien', label: 'Garantie und Gewährleistung', lead: [30] },
  { id: 'wartung', label: 'Wartungen', lead: [3] },
  { id: 'abfall', label: 'Abfallkalender', lead: [1] },
  { id: 'lebensmittel', label: 'Lebensmittel mit Ablauf', lead: [1] },
  { id: 'zahlungen', label: 'Fällige Zahlungen', lead: [2] },
  { id: 'wohnung', label: 'Mietwohnung (Fristen)', lead: [14, 3] },
  { id: 'budget', label: 'Budgetüberschreitungen', lead: [0] },
  { id: 'backup', label: 'Backup-Erinnerungen', lead: [0] },
  { id: 'energie', label: 'Auffälliger Energieverbrauch', lead: [0] },
  { id: 'smarthome', label: 'Smart-Home-Ereignisse', lead: [0] },
  { id: 'sonstiges', label: 'Sonstige Hinweise', lead: [0] },
];
const CAT = new Map(NOTIFY_CATEGORIES.map((c) => [c.id, c]));
export const categoryLabel = (c: NotifyCategory) => CAT.get(c)?.label ?? c;

export type Priority = 'info' | 'warnung' | 'kritisch';
const PRIO_RANK: Record<Priority, number> = { info: 0, warnung: 1, kritisch: 2 };

export interface NotifyPrefs {
  enabled: Partial<Record<NotifyCategory, boolean>>;
  leadDays: Partial<Record<NotifyCategory, number[]>>;
  minPriority: Priority;
  /** Uhrzeit der Erinnerungen (HH:MM). */
  time: string;
  /** Ruhezeit; Erinnerungen darin werden an ihr Ende verschoben. */
  quiet: { from: string; to: string } | null;
  daily: { on: boolean; time: string };
  weekly: { on: boolean; weekday: number; time: string };
  /** Namen und Beträge im Kalender/Sperrbildschirm zeigen (Standard: neutral). */
  detailed: boolean;
}

export const DEFAULT_NOTIFY: NotifyPrefs = {
  enabled: {}, leadDays: {}, minPriority: 'info', time: '09:00', quiet: { from: '22:00', to: '07:00' },
  daily: { on: false, time: '07:30' }, weekly: { on: false, weekday: 7, time: '18:00' }, detailed: false,
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeNotifyPrefs(raw: unknown): NotifyPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<NotifyPrefs>;
  const t = (v: unknown, d: string) => (typeof v === 'string' && TIME.test(v) ? v : d);
  const enabled: NotifyPrefs['enabled'] = {};
  const leadDays: NotifyPrefs['leadDays'] = {};
  for (const c of NOTIFY_CATEGORIES) {
    const e = r.enabled?.[c.id];
    if (typeof e === 'boolean') enabled[c.id] = e;
    const l = r.leadDays?.[c.id];
    if (Array.isArray(l)) leadDays[c.id] = [...new Set(l.filter((n) => Number.isInteger(n) && n >= 0 && n <= 90))].sort((a, b) => b - a).slice(0, 3);
  }
  const quiet = r.quiet === null ? null : { from: t(r.quiet?.from, '22:00'), to: t(r.quiet?.to, '07:00') };
  const wd = Number(r.weekly?.weekday);
  return {
    enabled, leadDays,
    minPriority: (['info', 'warnung', 'kritisch'] as Priority[]).includes(r.minPriority as Priority) ? r.minPriority as Priority : 'info',
    time: t(r.time, DEFAULT_NOTIFY.time), quiet,
    daily: { on: r.daily?.on === true, time: t(r.daily?.time, DEFAULT_NOTIFY.daily.time) },
    weekly: { on: r.weekly?.on === true, weekday: Number.isInteger(wd) && wd >= 1 && wd <= 7 ? wd : 7, time: t(r.weekly?.time, DEFAULT_NOTIFY.weekly.time) },
    detailed: r.detailed === true,
  };
}

export const isEnabled = (p: NotifyPrefs, c: NotifyCategory) => p.enabled[c] !== false;
export const leadFor = (p: NotifyPrefs, c: NotifyCategory) => p.leadDays[c] ?? CAT.get(c)?.lead ?? [0];

/** Ein Anlass für eine Erinnerung (aus Fristen, Aufgaben, Terminen, Hinweisen …). */
export interface Reminder {
  key: string;
  category: NotifyCategory;
  priority: Priority;
  title: string;
  /** Text ohne Namen/Beträge für Sperrbildschirm und abgeglichene Kalender. */
  neutral: string;
  date: string;
  time?: string | null;
  sourceType: string;
  sourceId: string;
  sourceModule: string;
}

export interface Alarm { key: string; reminder: Reminder; at: string; leadDays: number }

const pad = (n: number) => String(n).padStart(2, '0');
export const localStamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const addDays = (d: string, n: number) => {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);

/** Verschiebt einen Zeitpunkt (YYYY-MM-DDTHH:MM, Ortszeit) aus der Ruhezeit an deren Ende. */
export function outOfQuiet(at: string, quiet: NotifyPrefs['quiet']): string {
  if (!quiet || quiet.from === quiet.to) return at;
  const date = at.slice(0, 10), m = mins(at.slice(11, 16)), f = mins(quiet.from), t = mins(quiet.to);
  if (f < t) return m >= f && m < t ? `${date}T${quiet.to}` : at; // z. B. 13:00–15:00
  if (m >= f) return `${addDays(date, 1)}T${quiet.to}`; // über Mitternacht, abends
  if (m < t) return `${date}T${quiet.to}`; // über Mitternacht, früh
  return at;
}

/** Wecker einer Erinnerung nach Einstellungen (Vorlauf, Uhrzeit, Ruhezeit). */
export function alarmsFor(r: Reminder, p: NotifyPrefs): Alarm[] {
  if (!isEnabled(p, r.category) || PRIO_RANK[r.priority] < PRIO_RANK[p.minPriority] || !DATE.test(r.date)) return [];
  const out: Alarm[] = [];
  for (const d of leadFor(p, r.category)) {
    const day = addDays(r.date, -d);
    // Termine mit Uhrzeit am selben Tag: eine Stunde vorher statt zur Standardzeit
    const time = d === 0 && r.time && TIME.test(r.time) ? `${pad(Math.floor(Math.max(0, mins(r.time) - 60) / 60))}:${pad(Math.max(0, mins(r.time) - 60) % 60)}` : p.time;
    const at = outOfQuiet(`${day}T${time}`, p.quiet);
    out.push({ key: `${r.key}|${d}`, reminder: r, at, leadDays: d });
  }
  return out;
}

/** Text einer Erinnerung je nach Datenschutzeinstellung. */
export function alarmText(a: Alarm, detailed: boolean): string {
  const when = a.leadDays === 0 ? 'heute' : a.leadDays === 1 ? 'morgen' : `in ${a.leadDays} Tagen`;
  return `${detailed ? a.reminder.title : a.reminder.neutral} (${when})`;
}

export interface HistoryEntry { key: string; at: string; shownAt: string; text: string; category: NotifyCategory; priority: Priority; sourceType: string; sourceId: string; sourceModule: string; read: boolean }

/**
 * Fällige Wecker für die Mitteilungszentrale: Zeitpunkt erreicht, noch nicht gezeigt
 * (Doppelte werden über den Schlüssel vermieden), nicht älter als `maxAgeDays`.
 */
export function dueAlarms(reminders: Reminder[], p: NotifyPrefs, now: Date, history: HistoryEntry[], maxAgeDays = 3): Alarm[] {
  const seen = new Set(history.map((h) => h.key));
  const nowS = localStamp(now);
  const oldest = localStamp(new Date(now.getTime() - maxAgeDays * 86_400_000));
  const byKey = new Map<string, Alarm>();
  for (const r of reminders) for (const a of alarmsFor(r, p)) {
    if (a.at > nowS || a.at < oldest || seen.has(a.key)) continue;
    // je Anlass nur der jüngste fällige Wecker (z. B. nicht gleichzeitig „in 7 Tagen“ und „morgen“)
    const prev = byKey.get(r.key);
    if (!prev || a.at > prev.at) byKey.set(r.key, a);
  }
  return [...byKey.values()].sort((a, b) => PRIO_RANK[b.reminder.priority] - PRIO_RANK[a.reminder.priority] || a.at.localeCompare(b.at));
}

/** Anstehende Wecker (Vorschau), zeitlich sortiert. */
export function upcomingAlarms(reminders: Reminder[], p: NotifyPrefs, now: Date, days = 14): Alarm[] {
  const nowS = localStamp(now), until = localStamp(new Date(now.getTime() + days * 86_400_000));
  return reminders.flatMap((r) => alarmsFor(r, p)).filter((a) => a.at >= nowS && a.at <= until).sort((a, b) => a.at.localeCompare(b.at));
}

export function addToHistory(history: HistoryEntry[], alarms: Alarm[], p: NotifyPrefs, now: Date, cap = 200): HistoryEntry[] {
  const fresh = alarms.map((a): HistoryEntry => ({
    key: a.key, at: a.at, shownAt: now.toISOString(), text: alarmText(a, true), category: a.reminder.category, priority: a.reminder.priority,
    sourceType: a.reminder.sourceType, sourceId: a.reminder.sourceId, sourceModule: a.reminder.sourceModule, read: false,
  }));
  void p;
  return [...fresh, ...history].slice(0, cap);
}

/** Wecker relativ zum Tagesbeginn (ganztägiger Termin) im ICS-Format. */
export function relTrigger(eventDate: string, at: string): string {
  const start = Date.UTC(+eventDate.slice(0, 4), +eventDate.slice(5, 7) - 1, +eventDate.slice(8, 10));
  const a = Date.UTC(+at.slice(0, 4), +at.slice(5, 7) - 1, +at.slice(8, 10), +at.slice(11, 13), +at.slice(14, 16));
  const m = Math.round((a - start) / 60_000);
  return m < 0 ? `-PT${-m}M` : `PT${m}M`;
}

/**
 * Kalenderdatei aller Erinnerungen der nächsten `days` Tage mit Weckern, optional tägliche und
 * wöchentliche Zusammenfassung. Stabile UIDs: erneuter Import aktualisiert statt zu verdoppeln.
 */
export function remindersIcs(reminders: Reminder[], p: NotifyPrefs, today: string, opts: { days?: number; now?: Date } = {}): { ics: string; count: number } {
  const until = addDays(today, opts.days ?? 60);
  const entries: IcsEntry[] = [];
  for (const r of reminders) {
    if (r.date < today || r.date > until) continue;
    const alarms = alarmsFor(r, p);
    if (!alarms.length) continue;
    entries.push({
      uid: `erinnerung-${r.key.replace(/[^A-Za-z0-9:._-]/g, '_')}@myhome`,
      date: r.date,
      summary: p.detailed ? r.title : `MyHome: ${r.neutral}`,
      description: `${categoryLabel(r.category)} · Details in MyHome.`,
      alarms: alarms.map((a) => relTrigger(r.date, a.at)),
    });
  }
  const summaryText = (d: string) => {
    const list = reminders.filter((r) => r.date === d && isEnabled(p, r.category));
    return list.length ? list.map((r) => `• ${p.detailed ? r.title : r.neutral}`).join('\n') : 'Nichts Besonderes geplant.';
  };
  if (p.daily.on) {
    for (let i = 0; i <= Math.min(opts.days ?? 60, 30); i++) {
      const d = addDays(today, i);
      entries.push({ uid: `tagesueberblick-${d}@myhome`, date: d, summary: 'MyHome: Tagesüberblick', description: summaryText(d), alarms: [relTrigger(d, outOfQuiet(`${d}T${p.daily.time}`, p.quiet))] });
    }
  }
  if (p.weekly.on) {
    for (let i = 0; i <= Math.min(opts.days ?? 60, 56); i++) {
      const d = addDays(today, i);
      const wd = ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
      if (wd !== p.weekly.weekday) continue;
      const week = Array.from({ length: 7 }, (_, k) => addDays(d, k + 1));
      const n = reminders.filter((r) => week.includes(r.date) && isEnabled(p, r.category)).length;
      entries.push({ uid: `wochenueberblick-${d}@myhome`, date: d, summary: 'MyHome: Wochenrückblick und Vorschau', description: `${n} Erinnerung${n === 1 ? '' : 'en'} in den nächsten 7 Tagen. Wochenrückblick im Assistenten.`, alarms: [relTrigger(d, outOfQuiet(`${d}T${p.weekly.time}`, p.quiet))] });
    }
  }
  return { ics: buildIcs(entries, { calendarName: 'MyHome Erinnerungen', now: opts.now }), count: entries.length };
}

// ---------- Quellen → Erinnerungen ----------

const FRIST_CAT: Record<string, NotifyCategory> = {
  'contracts.contracts': 'vertraege', 'contracts.insurance': 'versicherungen', 'org.orders': 'ruecksendungen', 'home.warranty': 'garantien', 'home.lease': 'wohnung',
};
const NEUTRAL_FRIST: Partial<Record<NotifyCategory, string>> = {
  vertraege: 'Vertragsfrist', versicherungen: 'Versicherungsfrist', ruecksendungen: 'Rücksendefrist', garantien: 'Garantie/Gewährleistung endet', wohnung: 'Frist Mietwohnung',
};

export interface CalLike { key: string; kind: string; date: string; time?: string | null; title: string; sourceType: string; sourceId: string; sourceModule: string; forecast?: boolean }
export interface NoticeLike { id: string; rule_id: string; severity: Priority; title: string; source_module: string | null }

const DAY_MS = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);

/** Kalender-Einträge (Fristen, Aufgaben, Termine, Zahlungen, Abfuhr) als Erinnerungen. */
export function fromCalendar(entries: CalLike[], today: string, maintenanceTaskIds: Set<string> = new Set()): Reminder[] {
  const out: Reminder[] = [];
  for (const e of entries) {
    const soon = daysBetween(today, e.date) <= 3;
    if (e.kind === 'frist') {
      const cat = FRIST_CAT[e.sourceModule] ?? 'sonstiges';
      out.push({ key: e.key, category: cat, priority: soon ? 'kritisch' : 'warnung', title: e.title, neutral: NEUTRAL_FRIST[cat] ?? 'Frist', date: e.date, sourceType: e.sourceType, sourceId: e.sourceId, sourceModule: e.sourceModule });
    } else if (e.kind === 'aufgabe') {
      const maint = maintenanceTaskIds.has(e.sourceId);
      out.push({ key: e.key, category: maint ? 'wartung' : 'aufgaben', priority: e.date < today ? 'warnung' : 'info', title: e.title, neutral: maint ? 'Wartung fällig' : 'Aufgabe fällig', date: e.date, sourceType: e.sourceType, sourceId: e.sourceId, sourceModule: e.sourceModule });
    } else if (e.kind === 'termin') {
      out.push({ key: e.key, category: 'termine', priority: 'info', title: e.time ? `${e.time} ${e.title}` : e.title, neutral: 'Termin', date: e.date, time: e.time ?? null, sourceType: e.sourceType, sourceId: e.sourceId, sourceModule: e.sourceModule });
    } else if (e.kind === 'zahlung') {
      out.push({ key: e.key, category: 'zahlungen', priority: e.date < today ? 'warnung' : 'info', title: `Zahlung: ${e.title}`, neutral: 'Zahlung fällig', date: e.date, sourceType: e.sourceType, sourceId: e.sourceId, sourceModule: e.sourceModule });
    } else if (e.kind === 'abfuhr') {
      out.push({ key: e.key, category: 'abfall', priority: 'info', title: `Abfuhr: ${e.title}`, neutral: 'Abfuhr', date: e.date, sourceType: e.sourceType, sourceId: e.sourceId, sourceModule: e.sourceModule });
    }
  }
  return out;
}

export function fromPantry(list: { id: string; productName: string; due: string | null; state: string }[], today: string): Reminder[] {
  return list.filter((s) => s.due && DATE.test(s.due)).map((s) => ({
    key: `vorrat:${s.id}:${s.due}`, category: 'lebensmittel' as const, priority: (s.due! <= today ? 'warnung' : 'info') as Priority,
    title: `Läuft ab: ${s.productName}`, neutral: 'Lebensmittel läuft ab', date: s.due! < today ? today : s.due!, sourceType: 'pan_stock', sourceId: s.id, sourceModule: 'household.pantry',
  }));
}

export function fromReceivables(list: { id: string; direction: string; counterparty: string; due_date: string | null; overdue: boolean }[], today: string): Reminder[] {
  return list.filter((r) => r.due_date && DATE.test(r.due_date)).map((r) => ({
    key: `forderung:${r.id}:${r.due_date}`, category: 'erstattungen' as const, priority: (r.overdue ? 'warnung' : 'info') as Priority,
    title: r.direction === 'forderung' ? `Erstattung fällig: ${r.counterparty}` : `Rückzahlung fällig: ${r.counterparty}`, neutral: 'Erstattung fällig',
    date: r.due_date! < today ? today : r.due_date!, sourceType: 'fin_receivable', sourceId: r.id, sourceModule: 'finance.planning',
  }));
}

/** Offene Hinweise des Assistenten (Budget, Energie, Backup, Smart Home …) als Erinnerung für heute. */
export function fromNotices(list: NoticeLike[], today: string): Reminder[] {
  const cat = (n: NoticeLike): NotifyCategory | null => {
    const r = n.rule_id;
    if (r.startsWith('core.backup') || r.startsWith('core.autobackup')) return 'backup';
    if (r.startsWith('finance.budget') || r.startsWith('planning.') || r === 'finance.ausgabe-auffaellig' || r === 'finance.kategorie-anstieg') return 'budget';
    if (r.startsWith('energy.') || n.source_module?.startsWith('energy.')) return 'energie';
    if (r.startsWith('smarthome.') || n.source_module?.startsWith('smarthome.')) return 'smarthome';
    if (r.startsWith('core.aufgaben')) return null; // Aufgaben kommen bereits einzeln
    return 'sonstiges';
  };
  const neutral: Record<NotifyCategory, string> = { backup: 'Backup prüfen', budget: 'Hinweis zu deinen Finanzen', energie: 'Hinweis zum Energieverbrauch', smarthome: 'Smart-Home-Hinweis', sonstiges: 'Neuer Hinweis' } as Record<NotifyCategory, string>;
  const out: Reminder[] = [];
  for (const n of list) {
    const c = cat(n);
    if (!c) continue;
    out.push({ key: `hinweis:${n.id}`, category: c, priority: n.severity, title: n.title, neutral: neutral[c] ?? 'Neuer Hinweis', date: today, sourceType: 'notice', sourceId: n.id, sourceModule: n.source_module ?? 'core.assistant' });
  }
  return out;
}
