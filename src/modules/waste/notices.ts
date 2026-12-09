import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { Waste } from './waste';

function addDays(s: string, n: number) {
  const t = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + n));
  return t.toISOString().slice(0, 10);
}

/** Hinweisregeln Abfallkalender. Schreiben nichts. */
export const WASTE_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'waste.morgen',
    description: 'Erinnert am Vortag an die Abfuhr (nur Abfallarten mit Erinnerung).',
    async evaluate({ db, now }) {
      const tomorrow = addDays(localDate(now), 1);
      const w = new Waste(db, null as unknown as EntityStore);
      const remind = new Set((await w.types()).filter((t) => t.remind).map((t) => t.id));
      const list = (await w.pickups(tomorrow, tomorrow)).filter((p) => remind.has(p.typeId));
      if (!list.length) return [];
      const names = list.map((p) => p.typeName).join(', ');
      return [{
        dedupeKey: tomorrow,
        severity: 'info' as const,
        title: `Morgen Abfuhr: ${names}`,
        explanation: `Laut Abfallkalender wird morgen (${tomorrow.split('-').reverse().join('.')}) abgeholt: ${names}. Tonne am Vorabend oder bis 6 Uhr bereitstellen (Zeit laut Satzung deiner Kommune).`,
      }];
    },
  },
];
