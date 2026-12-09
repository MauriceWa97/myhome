import type { SqlDatabase } from './db/types';
import { formatMoney, money, type Money } from './money';
import { DEADLINE_KIND_LABEL, upcomingDeadlines } from './deadlines';
import { fmtQty } from './quantity';

/**
 * Wochenrückblick des Assistenten: fasst die letzten 7 Tage aus den aktiven Modulen zusammen.
 * Liest nur über Modul-APIs bzw. Kern-Tabellen und speichert nichts. Fehlt ein Modul, fehlt sein Abschnitt.
 */
export interface ReviewLine { label: string; value: string; hint?: string }
export interface ReviewSection { id: string; title: string; module: string; lines: ReviewLine[]; empty?: string }
export interface WeeklyReview { from: string; to: string; sections: ReviewSection[] }

export interface ReviewSources {
  db: SqlDatabase;
  activeModules: Set<string>;
  ledger?: {
    totals(from: string, to: string): Promise<{ expense: Money; income: Money }>;
    totalsByCategory(from: string, to: string): Promise<{ name: string; kind: 'ausgabe' | 'einnahme'; total: Money }[]>;
  } | null;
  tasks?: { list(today: string, o: { includeDone?: boolean }): Promise<{ title: string; status: string; due_date: string | null; completed_at: string | null; overdue: boolean }[]> } | null;
  pantry?: {
    wasted(from: string, to: string): Promise<{ list: { name: string }[]; totalMinor: bigint }>;
    expiring(today: string, days: number): Promise<{ productName: string; state: string }[]>;
  } | null;
  meters?: {
    meters(): Promise<{ id: string; label: string; unit: string }[]>;
    consumption(id: string, from: string, to: string): Promise<{ quantity: string; estimated: boolean } | null>;
  } | null;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const de = (d: string) => d.split('-').reverse().join('.');
const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const abs = (v: bigint) => (v < 0n ? -v : v);

export async function weeklyReview(src: ReviewSources, today: string): Promise<WeeklyReview> {
  const from = addDays(today, -6), prevFrom = addDays(today, -13), prevTo = addDays(today, -7);
  const sections: ReviewSection[] = [];

  if (src.ledger) {
    const cur = await src.ledger.totals(from, today), prev = await src.ledger.totals(prevFrom, prevTo);
    const spent = abs(cur.expense.minor), before = abs(prev.expense.minor);
    const diff = spent - before;
    const cats = (await src.ledger.totalsByCategory(from, today)).filter((c) => c.kind === 'ausgabe').slice(0, 3);
    sections.push({
      id: 'finanzen', title: 'Geld', module: 'finance.ledger',
      lines: [
        { label: 'Ausgaben', value: formatMoney(money(spent)), hint: before > 0n || spent > 0n ? `Vorwoche ${formatMoney(money(before))} (${diff > 0n ? '+' : diff < 0n ? '−' : '±'}${formatMoney(money(abs(diff)))})` : undefined },
        { label: 'Einnahmen', value: formatMoney(cur.income) },
        ...cats.map((c) => ({ label: c.name, value: formatMoney(money(abs(c.total.minor))) })),
      ],
    });
  }

  if (src.tasks) {
    const all = await src.tasks.list(today, { includeDone: true });
    const done = all.filter((t) => t.status === 'erledigt' && t.completed_at && localDay(t.completed_at) >= from && localDay(t.completed_at) <= today);
    const overdue = all.filter((t) => t.overdue);
    const next = all.filter((t) => t.status === 'offen' && t.due_date && t.due_date >= today && t.due_date <= addDays(today, 7));
    sections.push({
      id: 'aufgaben', title: 'Aufgaben', module: 'org.tasks',
      lines: [
        { label: 'Erledigt', value: String(done.length), hint: done.slice(0, 3).map((t) => t.title).join(', ') || undefined },
        { label: 'Überfällig', value: String(overdue.length), hint: overdue.slice(0, 3).map((t) => t.title).join(', ') || undefined },
        { label: 'Nächste 7 Tage', value: String(next.length), hint: next.slice(0, 3).map((t) => `${t.title} (${dm(t.due_date!)})`).join(', ') || undefined },
      ],
    });
  }

  const deadlines = (await upcomingDeadlines(src.db, src.activeModules, today)).filter((d) => d.date <= addDays(today, 14));
  sections.push({
    id: 'fristen', title: 'Fristen in 14 Tagen', module: 'org.calendar',
    lines: deadlines.slice(0, 6).map((d) => ({ label: `${DEADLINE_KIND_LABEL[d.kind] ?? 'Frist'}${d.title ? `: ${d.title}` : ''}`, value: de(d.date) })),
    empty: 'Keine Fristen in den nächsten 14 Tagen.',
  });

  if (src.pantry) {
    const w = await src.pantry.wasted(from, today);
    const soon = (await src.pantry.expiring(today, 3)).filter((s) => s.state !== 'nicht-essen');
    sections.push({
      id: 'vorraete', title: 'Vorräte', module: 'household.pantry',
      lines: [
        { label: 'Weggeworfen', value: w.list.length ? `${w.list.length} · etwa ${formatMoney(money(w.totalMinor))}` : 'nichts', hint: w.list.slice(0, 3).map((x) => x.name).join(', ') || undefined },
        { label: 'Bald verbrauchen', value: String(soon.length), hint: soon.slice(0, 4).map((s) => s.productName).join(', ') || undefined },
      ],
    });
  }

  if (src.meters) {
    const lines: ReviewLine[] = [];
    for (const m of await src.meters.meters()) {
      // Zählerstände gelten je Tag: 7 Tage = vom Tag vor dem Zeitraum bis heute.
      const c = await src.meters.consumption(m.id, addDays(today, -7), today);
      if (!c) continue;
      const p = await src.meters.consumption(m.id, addDays(today, -14), addDays(today, -7));
      lines.push({ label: m.label, value: `${fmtQty(c.quantity)} ${m.unit}${c.estimated ? ' (geschätzt)' : ''}`, hint: p ? `Vorwoche ${fmtQty(p.quantity)} ${m.unit}` : undefined });
    }
    sections.push({ id: 'verbrauch', title: 'Verbrauch', module: 'energy.power', lines, empty: 'Zu wenige Zählerstände für diese Woche.' });
  }

  const [n] = await src.db.query<{ neu: number; offen: number; erledigt: number }>(
    `SELECT SUM(CASE WHEN substr(created_at, 1, 10) >= ? THEN 1 ELSE 0 END) AS neu,
            SUM(CASE WHEN status IN ('neu', 'gesehen') THEN 1 ELSE 0 END) AS offen,
            SUM(CASE WHEN status = 'erledigt' AND substr(updated_at, 1, 10) >= ? THEN 1 ELSE 0 END) AS erledigt
     FROM notice WHERE deleted_at IS NULL`, [from, from]);
  sections.push({
    id: 'hinweise', title: 'Hinweise', module: 'core.assistant',
    lines: [{ label: 'Neu diese Woche', value: String(n?.neu ?? 0) }, { label: 'Erledigt', value: String(n?.erledigt ?? 0) }, { label: 'Noch offen', value: String(n?.offen ?? 0) }],
  });

  return { from, to: today, sections };
}
