import type { SqlDatabase } from './db/types';
import { registeredTables } from './repo/entityStore';
import { buildIcs, type IcsEntry } from './ics';

export const DEADLINE_KIND_LABEL: Record<string, string> = { kuendigung: 'Kündigungsfrist', rueckgabe: 'Rückgabefrist', garantie: 'Garantieende', gewaehrleistung: 'Gewährleistungsende', einwendung: 'Einwendungsfrist Nebenkosten', mangel: 'Frist Mängelbeseitigung', antwort: 'Antwortfrist' };

export interface DeadlineEntry { id: string; kind: string; date: string; basis: string; is_manual_override: number; reminder_offsets: string | null; source_module: string; source_id: string; title: string }

/** Offene Fristen (ab `from`) aktiver Module, mit Titel des Quell-Eintrags. */
export async function upcomingDeadlines(db: SqlDatabase, activeModules: Set<string>, from: string): Promise<DeadlineEntry[]> {
  const rows = await db.query<Omit<DeadlineEntry, 'title'>>(
    'SELECT id, kind, date, basis, is_manual_override, reminder_offsets, source_module, source_id FROM deadline WHERE deleted_at IS NULL AND date >= ? ORDER BY date', [from]);
  const out: DeadlineEntry[] = [];
  for (const r of rows) {
    if (!activeModules.has(r.source_module)) continue;
    let title = '';
    for (const [table, spec] of registeredTables()) {
      if (spec.module !== r.source_module) continue;
      const [hit] = await db.query<Record<string, unknown>>(`SELECT ${spec.titleField} AS t FROM ${table} WHERE id = ? AND deleted_at IS NULL`, [r.source_id]);
      if (hit) { title = String(hit.t ?? ''); break; }
    }
    out.push({ ...r, title });
  }
  return out;
}

/**
 * Kalenderdatei aller offenen Fristen. `detailed = false` schreibt nur „MyHome: Frist“ ohne Namen
 * und Herleitung (für Kalender, die mit einem Cloud-Dienst abgeglichen werden).
 */
export function deadlinesIcs(list: DeadlineEntry[], opts: { detailed: boolean; now?: Date }): string {
  const entries: IcsEntry[] = list.map((d) => {
    let reminders: number[] = [];
    try { reminders = (JSON.parse(d.reminder_offsets ?? '[]') as unknown[]).filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 365); } catch { reminders = []; }
    const label = DEADLINE_KIND_LABEL[d.kind] ?? 'Frist';
    return {
      uid: `${d.id}@myhome`,
      date: d.date,
      summary: opts.detailed ? `${label}: ${d.title || 'ohne Titel'}` : 'MyHome: Frist',
      description: opts.detailed ? `${d.basis}${d.is_manual_override ? '\n(manuell korrigiert)' : ''}\nDetails in MyHome.` : 'Details in MyHome.',
      reminderDays: reminders,
    };
  });
  return buildIcs(entries, { calendarName: 'MyHome Fristen', now: opts.now });
}
