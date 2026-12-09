import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { dayNo, Meters, type MeterKind } from '../../core/meters';
import { EnergyCosts } from '../../core/energyCosts';
import { formatMoney } from '../../core/money';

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
        facts: [{ label: 'Letzte Ablesung', value: m.last!.date.split('-').reverse().join('.') }],
        nextStep: 'Zählerstand ablesen und eintragen.',
      }));
    },
  };
}

const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const prevMonth = (today: string) => { const y = +today.slice(0, 4), m = +today.slice(5, 7); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

/** Auffälliger Verbrauch im letzten vollen Monat und voraussichtliche Nachzahlung über 50 €. */
export function costRules(moduleId: string): NoticeRule[] {
  return [
    {
      id: `${moduleId}.auffaellig`,
      description: 'Meldet den letzten vollen Monat, wenn der Verbrauch 30 % über dem Vorjahresmonat oder 50 % über dem Schnitt der 6 Monate davor liegt.',
      async evaluate({ db, now }) {
        const today = localDate(now);
        const m = reader(db), ec = new EnergyCosts(db, null as unknown as EntityStore, m);
        const out = [];
        for (const meter of await m.meters({ kinds: ENERGY_KINDS[moduleId] })) {
          for (const a of await ec.anomalies(meter.id, prevMonth(today), 1)) {
            out.push({
              dedupeKey: `${meter.id}:${a.month}`, severity: 'info' as const,
              title: `${meter.label}: Verbrauch im ${MONTH_NAMES[+a.month.slice(5, 7) - 1]} deutlich höher`,
              explanation: `${a.quantity.replace('.', ',')} ${meter.unit} statt ${a.compare.replace('.', ',')} ${meter.unit} (${a.against === 'vorjahr' ? 'Vorjahresmonat' : 'Schnitt der Monate davor'}), +${a.percent} %. Werte zwischen Ablesungen sind verteilt, also geschätzt. Neues Gerät, Besuch oder ein Defekt?`,
              sourceId: meter.id,
              facts: [{ label: MONTH_NAMES[+a.month.slice(5, 7) - 1]!, value: `${a.quantity.replace('.', ',')} ${meter.unit}` }, { label: a.against === 'vorjahr' ? 'Vorjahresmonat' : 'Schnitt davor', value: `${a.compare.replace('.', ',')} ${meter.unit}` }, { label: 'Mehr', value: `+${a.percent} %` }],
              nextStep: 'Zählerstand neu ablesen und prüfen, ob ein Gerät dauerhaft läuft.',
            });
          }
        }
        return out;
      },
    },
    {
      id: `${moduleId}.nachzahlung`,
      description: 'Warnt, wenn die Jahresprognose mehr als 50 € über den Abschlägen liegt.',
      async evaluate({ db, now }) {
        const today = localDate(now);
        const m = reader(db), ec = new EnergyCosts(db, null as unknown as EntityStore, m);
        const out = [];
        for (const meter of await m.meters({ kinds: ENERGY_KINDS[moduleId] })) {
          const f = await ec.forecast(meter.id, today);
          if (!f?.balance || f.balance.minor <= 5000n || !f.perDay) continue;
          out.push({
            dedupeKey: `${meter.id}:${f.from}:${today.slice(0, 7)}`, severity: 'warnung' as const,
            title: `${meter.label}: voraussichtlich ${formatMoney(f.balance)} Nachzahlung`,
            explanation: `Prognose für ${f.from.split('-').reverse().join('.')} bis ${f.to.split('-').reverse().join('.')}: ${formatMoney(f.projectedCost)} Kosten bei ${formatMoney(f.advances!)} Abschlägen. ${f.basis} Ein höherer Abschlag oder ein Tarifvergleich kann helfen.`,
            sourceId: meter.id,
            facts: [{ label: 'Prognose Kosten', value: formatMoney(f.projectedCost) }, { label: 'Abschläge', value: formatMoney(f.advances!) }, { label: 'Differenz', value: formatMoney(f.balance) }],
            nextStep: 'Abschlag beim Versorger anpassen oder Tarife vergleichen.',
          });
        }
        return out;
      },
    },
  ];
}
