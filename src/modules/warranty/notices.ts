import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { GUARANTEE_KIND_LABEL, SOON_DAYS, Warranty } from './warranty';

/** Hinweisregeln Garantie & Gewährleistung. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Warranty(db, null as unknown as EntityStore);
const de = (d: string) => d.split('-').reverse().join('.');
const inDays = (today: string, d: string) => Math.round((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))) / 86_400_000);

export const WARRANTY_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'warranty.endet-bald',
    description: `Erinnert ${SOON_DAYS} Tage vor dem Ende einer Garantie oder Gewährleistung.`,
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).list(today)).filter((c) => c.state === 'endet-bald').map((c) => ({
        dedupeKey: `${c.id}:ende:${c.end}`,
        severity: 'info' as const,
        title: `${c.type === 'garantie' ? GUARANTEE_KIND_LABEL[c.kind] : 'Gewährleistung'} für ${c.itemName} endet am ${de(c.end)}`,
        explanation: `Prüfe jetzt, ob alles einwandfrei funktioniert, und melde Mängel vor dem ${de(c.end)}. ${c.steps.join(' ')}`,
        sourceId: c.id,
      }));
    },
  },
  {
    id: 'warranty.beweislast',
    description: `Erinnert ${SOON_DAYS} Tage vor dem Ende der Beweislastumkehr (1 Jahr nach Übergabe).`,
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).list(today)).flatMap((c) => {
        if (c.type !== 'gewaehrleistung' || !c.reversalActive) return [];
        const left = inDays(today, c.reversalEnd);
        if (left > SOON_DAYS || c.reversalEnd >= c.end) return [];
        return [{
          dedupeKey: `${c.id}:beweislast:${c.reversalEnd}`,
          severity: 'info' as const,
          title: `${c.itemName}: Mängel bis ${de(c.reversalEnd)} am einfachsten melden`,
          explanation: `Bis zum ${de(c.reversalEnd)} wird vermutet, dass ein Mangel schon bei Übergabe bestand (§ 477 BGB). Danach gilt die Gewährleistung noch bis ${de(c.end)}, aber du musst den Mangel bei Übergabe im Streitfall nachweisen.`,
          sourceId: c.id,
        }];
      });
    },
  },
  {
    id: 'warranty.registrieren',
    description: 'Erinnert an Garantien, die eine Registrierung verlangen, solange keine eingetragen ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).list(today)).filter((c) => c.type === 'garantie' && c.registration_required && !c.registered_on && c.state !== 'abgelaufen').map((c) => ({
        dedupeKey: `${c.id}:registrieren`,
        severity: 'warnung' as const,
        title: `Garantie für ${c.itemName} registrieren`,
        explanation: 'Laut deinen Angaben gilt die Garantie nur nach Registrierung beim Hersteller. Trage das Datum ein, sobald du registriert hast; Fristen dafür stehen in den Garantiebedingungen.',
        sourceId: c.id,
      }));
    },
  },
];
