import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { Tasks } from '../../core/tasks';

/** Hinweisregeln Aufgaben. Schreiben nichts. */
const de = (d: string) => d.split('-').reverse().join('.');

export const TASK_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'tasks.ueberfaellig',
    description: 'Meldet Aufgaben mit hoher Priorität, deren Fälligkeit überschritten ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await new Tasks(db, null as unknown as EntityStore).list(today)).filter((t) => t.overdue && t.priority === 1).map((t) => ({
        dedupeKey: `${t.id}:${t.due_date}`,
        severity: 'warnung' as const,
        title: `Überfällig: ${t.title}`,
        explanation: `Fällig war die Aufgabe am ${de(t.due_date!)} (Priorität hoch).${t.items.length ? ` Checkliste: ${t.items.filter((i) => i.d).length} von ${t.items.length} erledigt.` : ''} Nur Aufgaben mit hoher Priorität erzeugen einen Hinweis.`,
        sourceId: t.id,
      }));
    },
  },
];
