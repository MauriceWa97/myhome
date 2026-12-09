import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { Pantry } from '../pantry/pantry';
import { Recipes } from './recipes';

/** Hinweisregeln Kochbuch (modulübergreifend mit Vorräten). Schreiben nichts. */
export const RECIPE_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'household.resteverwertung',
    description: 'Schlägt Rezepte vor, die Vorräte verwenden, die in den nächsten Tagen ablaufen (Resteverwertung).',
    needs: ['household.pantry'],
    params: [{ key: 'tage', label: 'Vorlauf', default: 3, min: 1, max: 14, unit: 'Tage' }],
    async evaluate({ db, now, params }) {
      const today = localDate(now);
      const pantry = new Pantry(db, null as unknown as EntityStore);
      const list = (await new Recipes(db, null as unknown as EntityStore, pantry, null).leftovers(today, params?.tage ?? 3)).slice(0, 3);
      if (!list.length) return [];
      const top = list[0]!;
      const products = [...new Set(list.flatMap((l) => l.uses))].sort((a, b) => a.localeCompare(b, 'de'));
      return [{
        dedupeKey: `rest:${list.map((l) => l.recipe.id).join(',')}:${products.join(',')}`,
        severity: 'info' as const,
        title: list.length === 1 ? `Resteverwertung: ${top.recipe.title}` : `Resteverwertung: ${top.recipe.title} und ${list.length - 1} weitere`,
        explanation: `${products.join(', ')} ${products.length === 1 ? 'läuft' : 'laufen'} in den nächsten ${params?.tage ?? 3} Tagen ab. Diese Rezepte verwenden ${products.length === 1 ? 'es' : 'sie'}; sortiert nach Zahl der betroffenen Zutaten und danach, wie viel schon im Vorrat ist.`,
        sourceId: top.recipe.id,
        facts: list.map((l) => ({ label: l.recipe.title, value: `nutzt ${l.uses.join(', ')} · ${l.available} von ${l.total} Zutaten da` })),
        nextStep: `„${top.recipe.title}“ in den Wochenplan legen.`,
      }];
    },
  },
];
