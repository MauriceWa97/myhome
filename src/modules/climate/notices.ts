import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { Climate } from './climate';

/** Hinweisregeln Raumklima: aktuelle Werte (≤ 24 h) mit hoher Feuchte oder erhöhtem Schimmelrisiko. Schreiben nichts. */
export const CLIMATE_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'energy.climate.feuchte',
    description: 'Warnt, wenn in einem Raum die Luftfeuchte über 60 % liegt oder die Abschätzung ein hohes Schimmelrisiko ergibt.',
    async evaluate({ db, now }) {
      const list = (await new Climate(db, null as unknown as EntityStore).overview(now)).filter((r) => r.assessment && (r.assessment.mould === 'hoch' || r.assessment.humidity === 'feucht' || r.assessment.humidity === 'zu-feucht'));
      return list.map((r) => {
        const a = r.assessment!;
        return {
          dedupeKey: `${r.roomId}:${r.latest!.measured_at.slice(0, 10)}:${a.mould}`,
          severity: a.mould === 'hoch' ? 'warnung' as const : 'info' as const,
          title: a.mould === 'hoch' ? `${r.roomName}: Schimmelrisiko hoch` : `${r.roomName}: Luftfeuchte ${r.latest!.humidity} %`,
          explanation: `${a.mouldReason ?? ''} ${a.ventilateReason}${a.minutes ? ` Empfehlung: ${a.minutes} Minuten Stoßlüften.` : ''}`.trim(),
          sourceId: r.latest!.id,
          facts: [
            { label: 'Luftfeuchte', value: `${r.latest!.humidity} %` },
            ...(r.latest!.temperature != null ? [{ label: 'Temperatur', value: `${String(r.latest!.temperature).replace('.', ',')} °C` }] : []),
            { label: 'Gemessen', value: new Date(r.latest!.measured_at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) },
          ],
          nextStep: a.minutes ? `Jetzt ${a.minutes} Minuten stoßlüften und danach erneut messen.` : 'Stoßlüften und danach erneut messen.',
        };
      });
    },
  },
];
