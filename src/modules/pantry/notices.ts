import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { fmtQty } from '../../core/quantity';
import { Pantry, STATE_LABEL } from './pantry';

/** Hinweisregeln Vorräte. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Pantry(db, null as unknown as EntityStore);

export const PANTRY_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'pantry.verbrauchsdatum',
    description: 'Warnt bei überschrittenem oder heutigem Verbrauchsdatum (nicht mehr essen).',
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).expiring(today, 0)).filter((s) => s.state === 'nicht-essen' || (s.state === 'verbrauchen' && s.due === s.use_by)).map((s) => ({
        dedupeKey: `${s.id}:${s.state}:${s.due}`, severity: s.state === 'nicht-essen' ? 'kritisch' as const : 'warnung' as const,
        title: `${s.productName}: ${STATE_LABEL[s.state]}`,
        explanation: `${s.reason} Lebensmittel mit Verbrauchsdatum (z. B. Hackfleisch, Geflügel) können danach gesundheitlich bedenklich sein.`,
        sourceId: s.id,
      }));
    },
  },
  {
    id: 'pantry.bald',
    description: 'Erinnert an Lebensmittel, deren MHD, Verbrauchsdatum oder Haltbarkeit nach dem Öffnen in den nächsten Tagen endet.',
    params: [{ key: 'tage', label: 'Vorlauf', default: 2, min: 0, max: 14, unit: 'Tage' }],
    async evaluate({ db, now, params }) {
      const today = localDate(now);
      const list = (await reader(db).expiring(today, params?.tage ?? 2)).filter((s) => s.state === 'bald' || (s.state === 'verbrauchen' && s.due !== s.use_by));
      if (list.length === 0) return [];
      return [{
        dedupeKey: `bald:${today}`, severity: 'info' as const,
        title: list.length === 1 ? `${list[0]!.productName} bald verbrauchen` : `${list.length} Lebensmittel bald verbrauchen`,
        explanation: list.slice(0, 6).map((s) => `${s.productName} (${fmtQty(s.quantity)} ${s.unit}): ${s.reason}`).join(' ') + ' Im Kochbuch findest du später passende Rezepte zur Resteverwertung.',
        sourceId: list[0]!.id,
      }];
    },
  },
  {
    id: 'pantry.mindestbestand',
    description: 'Weist auf Produkte unter Mindestbestand hin.',
    async evaluate({ db }) {
      const list = await reader(db).belowMinimum();
      if (list.length === 0) return [];
      return [{
        dedupeKey: `min:${list.map((p) => p.id).sort().join(',')}`, severity: 'info' as const,
        title: list.length === 1 ? `${list[0]!.name} unter Mindestbestand` : `${list.length} Produkte unter Mindestbestand`,
        explanation: list.slice(0, 8).map((p) => `${p.name}: ${fmtQty(p.total)} von ${fmtQty(p.min_qty!)} ${p.unit}`).join(', ') + '.',
        sourceId: list[0]!.id,
      }];
    },
  },
];
