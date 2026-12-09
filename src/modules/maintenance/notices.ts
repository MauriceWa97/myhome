import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import type { Tasks } from '../../core/tasks';
import { localDate } from '../core';
import { CLAIM_REMINDER_DAYS, COVERAGE_LABEL, LOG_KIND_LABEL, Maintenance } from './maintenance';

/** Hinweisregeln Wartung & Reparaturen. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Maintenance(db, null as unknown as EntityStore, null as unknown as Tasks, null);
const de = (d: string) => d.split('-').reverse().join('.');

export const MAINTENANCE_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'maintenance.ueberfaellig',
    description: 'Meldet Wartungen, deren Fälligkeit überschritten ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).plans(today)).filter((p) => p.overdue).map((p) => ({
        dedupeKey: `${p.id}:${p.next_due}`,
        severity: 'warnung' as const,
        title: `Wartung fällig: ${p.title}${p.itemName && !p.title.includes(p.itemName) ? ` (${p.itemName})` : ''}`,
        explanation: `Fällig seit ${de(p.next_due)} (${p.rhythm}). Regel: aktiver Wartungsplan mit Fälligkeit vor heute.`,
        sourceId: p.id,
        facts: [{ label: 'Fällig seit', value: de(p.next_due) }, { label: 'Rhythmus', value: p.rhythm }, ...(p.itemName ? [{ label: 'Gerät', value: p.itemName }] : [])],
        nextStep: 'Wartung erledigen und abhaken; der nächste Termin wird dann automatisch geplant.',
      }));
    },
  },
  {
    id: 'maintenance.reklamation-offen',
    description: `Erinnert an Reparaturen oder Reklamationen über Garantie oder Gewährleistung, die seit ${CLAIM_REMINDER_DAYS} Tagen offen sind.`,
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).logs(today, { open: true }))
        .filter((l) => (l.coverage === 'garantie' || l.coverage === 'gewaehrleistung') && l.openDays >= CLAIM_REMINDER_DAYS)
        .map((l) => ({
          dedupeKey: `${l.id}:offen`,
          severity: 'info' as const,
          title: `${LOG_KIND_LABEL[l.kind]} seit ${l.openDays} Tagen offen: ${l.title}`,
          explanation: `${l.itemName ? `${l.itemName}, ` : ''}${COVERAGE_LABEL[l.coverage]}, gemeldet am ${de(l.date)}${l.provider ? ` bei ${l.provider}` : ''}. ${l.coverage === 'gewaehrleistung'
            ? 'Frag nach dem Stand. Bei der Gewährleistung kannst du dem Verkäufer schriftlich eine angemessene Frist zur Reparatur oder Ersatzlieferung setzen; erst danach kommen Rücktritt oder Minderung in Betracht. Das ist eine Orientierung, keine Rechtsberatung.'
            : 'Frag beim Garantiegeber nach dem Stand; was gilt, steht in den Garantiebedingungen.'}`,
          sourceId: l.id,
          facts: [{ label: 'Gemeldet am', value: de(l.date) }, { label: 'Offen seit', value: `${l.openDays} Tagen` }, { label: 'Abdeckung', value: COVERAGE_LABEL[l.coverage] }],
          nextStep: 'Beim Anbieter nach dem Stand fragen und die Antwort im Protokoll eintragen.',
        }));
    },
  },
];
