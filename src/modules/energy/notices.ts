import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { dayNo, Meters, type MeterKind } from '../../core/meters';

/** Hinweisregeln Energie: Erinnerung ans Ablesen. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Meters(db, null as unknown as EntityStore);

export const ENERGY_KINDS: Record<string, MeterKind[]> = {
  'energy.power': ['strom'],
  'energy.water': ['wasser_kalt', 'wasser_warm'],
  'energy.climate': ['gas', 'waerme', 'heizkosten'],
};

export function readingReminder(moduleId: string, days = 31): NoticeRule {
  return {
    id: `${moduleId}.ablesen`,
    description: `Erinnert ans Ablesen, wenn die letzte Ablesung eines aktiven Zählers länger als ${days} Tage her ist.`,
    async evaluate({ db, now }) {
      const today = localDate(now);
      const due = (await reader(db).meters({ kinds: ENERGY_KINDS[moduleId] })).filter((m) => m.last && dayNo(today) - dayNo(m.last.date) > days);
      return due.map((m) => ({
        dedupeKey: `${m.id}:${today.slice(0, 7)}`, severity: 'info' as const,
        title: `${m.label}: Zählerstand ablesen`,
        explanation: `Letzte Ablesung am ${m.last!.date.split('-').reverse().join('.')}. Monatliche Ablesungen machen Verbrauch und Prognose genauer. Regel: Hinweis nach ${days} Tagen ohne Ablesung.`,
        sourceId: m.id,
      }));
    },
  };
}
