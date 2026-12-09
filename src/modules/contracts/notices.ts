import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { Ledger } from '../finance/ledger';
import { addDays } from '../finance/recurrence';
import { Contracts } from './contracts';

/** Hinweisregeln für Verträge & Abos. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Contracts(db, null as unknown as EntityStore, Ledger.reader(db));
const de = (d: string) => d.split('-').reverse().join('.');

export const CONTRACT_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'contracts.kuendigungsfrist',
    description: 'Erinnert vor Ablauf einer Kündigungsfrist (Vorlauf je Vertrag, dringend ab 7 Tagen).',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const list = await reader(db).list(today);
      return list.flatMap((c) => {
        const due = Contracts.reminderDue(c, today);
        if (!due || !c.deadline) return [];
        return [{
          dedupeKey: `${c.id}:${c.deadline}`,
          severity: due === 'dringend' ? 'warnung' as const : 'info' as const,
          title: c.daysLeft === 0 ? `Heute letzter Kündigungstag: ${c.name}` : `Kündigungsfrist ${c.name}: noch ${c.daysLeft} Tag${c.daysLeft === 1 ? '' : 'e'}`,
          explanation: `Spätestens am ${de(c.deadline)} muss die Kündigung beim Anbieter eingegangen sein, sonst ${c.computed?.status === 'kuendbar' && c.renewal === 'verlaengerung' ? `verlängert sich der Vertrag (nächstes mögliches Ende dann später)` : 'läuft der Vertrag weiter'}. Vertragsende bei rechtzeitiger Kündigung: ${c.endDate ? de(c.endDate) : 'unbekannt'}.${c.isManual ? ' Datum manuell korrigiert.' : ' Berechnet aus den eingetragenen Vertragsdaten – bitte mit dem Vertrag abgleichen.'} Regel: Erinnerung ${c.reminder_days} Tage vorher, Warnung ab 7 Tagen.`,
          sourceId: c.id,
        }];
      });
    },
  },
  {
    id: 'contracts.kuendigung-unbestaetigt',
    description: 'Erinnert, wenn eine Kündigung nach 14 Tagen noch nicht bestätigt ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const list = await reader(db).list(today);
      return list.filter((c) => c.status === 'gekuendigt' && !c.cancellation_confirmed && c.cancelled_on && addDays(c.cancelled_on, 14) <= today).map((c) => ({
        dedupeKey: c.id,
        severity: 'info' as const,
        title: `Kündigungsbestätigung fehlt: ${c.name}`,
        explanation: `Gekündigt am ${de(c.cancelled_on!)}, eine Bestätigung ist noch nicht eingetragen. Ohne Bestätigung lässt sich der Zugang der Kündigung schwer nachweisen. Regel: 14 Tage nach Kündigung ohne Bestätigung.`,
        sourceId: c.id,
      }));
    },
  },
];
