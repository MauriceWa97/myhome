import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { fmtQty } from '../../core/quantity';
import { Pantry, STATE_LABEL } from './pantry';
import { formatMoney, money } from '../../core/money';

const de = (d: string) => d.split('-').reverse().join('.');
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** Erster und letzter Tag des letzten vollen Monats. */
export function lastFullMonth(today: string): { from: string; to: string; label: string } {
  let y = +today.slice(0, 4), m = +today.slice(5, 7) - 1;
  if (m === 0) { y--; m = 12; }
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}`, label: `${MONTHS[m - 1]} ${y}` };
}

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
        facts: [{ label: 'Produkt', value: s.productName }, { label: 'Menge', value: `${fmtQty(s.quantity)} ${s.unit}` }, { label: 'Verbrauchsdatum', value: de(s.due!) }],
        nextStep: s.state === 'nicht-essen' ? 'Nicht mehr essen. Im Vorrat als „weggeworfen“ austragen.' : 'Heute verbrauchen oder einfrieren (sofern geeignet).',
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
        explanation: list.slice(0, 6).map((s) => `${s.productName} (${fmtQty(s.quantity)} ${s.unit}): ${s.reason}`).join(' '),
        sourceId: list[0]!.id,
        facts: list.slice(0, 6).map((s) => ({ label: s.productName, value: s.due ? `bis ${de(s.due)}` : STATE_LABEL[s.state] })),
        nextStep: 'Zuerst verbrauchen. Im Kochbuch schlägt die Resteverwertung passende Rezepte vor.',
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
        facts: list.slice(0, 6).map((p) => ({ label: p.name, value: `${fmtQty(p.total)} von ${fmtQty(p.min_qty!)} ${p.unit}` })),
        nextStep: 'Auf die Einkaufsliste setzen: dort gibt es „Unter Mindestbestand übernehmen“.',
        actionModule: 'household.shopping',
      }];
    },
  },
  {
    id: 'pantry.weggeworfen',
    description: 'Monatsrückblick: meldet, wenn im letzten vollen Monat Lebensmittel im geschätzten Wert ab der Schwelle oder viele Produkte weggeworfen wurden.',
    params: [
      { key: 'betrag', label: 'Ab geschätztem Wert', default: 5, min: 1, max: 200, unit: '€' },
      { key: 'anzahl', label: 'Oder ab so vielen Produkten', default: 3, min: 1, max: 50 },
    ],
    async evaluate({ db, now, params }) {
      const month = lastFullMonth(localDate(now));
      const w = await reader(db).wasted(month.from, month.to);
      if (!w.list.length) return [];
      if (w.totalMinor < BigInt((params?.betrag ?? 5) * 100) && w.list.length < (params?.anzahl ?? 3)) return [];
      const value = formatMoney(money(w.totalMinor));
      return [{
        dedupeKey: `weg:${month.from.slice(0, 7)}`, severity: 'info' as const,
        title: `${month.label}: ${w.list.length === 1 ? '1 Lebensmittel' : `${w.list.length} Lebensmittel`} weggeworfen${w.totalMinor > 0n ? ` (etwa ${value})` : ''}`,
        explanation: `Ausgetragen als „weggeworfen“ zwischen ${de(month.from)} und ${de(month.to)}. Der Wert ist geschätzt aus dem zuletzt eingetragenen Preis je Menge${w.unpriced ? `; ${w.unpriced} ohne Preis sind nicht eingerechnet` : ''}.`,
        sourceId: w.list[0]!.productId,
        facts: [
          ...w.list.slice(0, 5).map((x) => ({ label: x.name, value: `${fmtQty(x.wasted)} ${x.unit}${x.valueMinor != null ? `, ${formatMoney(money(x.valueMinor))}` : ''}` })),
          { label: 'Geschätzt gesamt', value: value },
        ],
        nextStep: 'Kleinere Mengen kaufen, Angebrochenes nach vorne stellen und den Wochenplan mit der Resteverwertung planen.',
      }];
    },
  },
];
