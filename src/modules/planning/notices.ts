import type { NoticeRule } from '../../core/modules/types';
import { formatMoney } from '../../core/money';
import { localDate } from '../core';
import { Ledger } from '../finance/ledger';
import { Planning } from './planning';
import type { EntityStore } from '../../core/repo/entityStore';

/** Hinweisregeln der Finanzplanung. Schreibt nichts; liest Buchungen über die Haushaltsbuch-API. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Planning(db, null as unknown as EntityStore, Ledger.reader(db));

export const PLANNING_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'finance.budget',
    description: 'Warnt, wenn ein Monatsbudget die Warnschwelle erreicht oder überschritten ist.',
    async evaluate({ db, now }) {
      const month = localDate(now).slice(0, 7);
      const budgets = await reader(db).budgets(month);
      return budgets.filter((b) => b.is_active && b.level !== 'ok').map((b) => ({
        dedupeKey: `${b.id}:${month}`,
        severity: b.level === 'ueberschritten' ? 'warnung' as const : 'info' as const,
        title: b.level === 'ueberschritten' ? `Budget „${b.name}“ überschritten` : `Budget „${b.name}“ zu ${b.percent} % verbraucht`,
        explanation: `Diesen Monat ausgegeben: ${formatMoney(b.used)} von ${formatMoney(b.limit)}${b.level === 'ueberschritten' ? ` (${formatMoney({ ...b.left, minor: -b.left.minor })} darüber)` : ` (noch ${formatMoney(b.left)} frei)`}. Regel: Warnung ab ${b.warn_percent} % des Monatsbudgets, nur gebuchte Ausgaben.`,
        sourceId: b.id,
      }));
    },
  },
  {
    id: 'finance.liquiditaet',
    description: 'Warnt, wenn die Prognose das verfügbare Geld im eingestellten Zeitraum unter 0 sieht.',
    params: [{ key: 'tage', label: 'Vorschau', default: 60, min: 14, max: 180, unit: 'Tage' }],
    async evaluate({ db, now, params }) {
      const today = localDate(now);
      const days = params?.tage ?? 60;
      const l = await reader(db).liquidity(today, days);
      if (l.accounts.length === 0 || l.lowest.balance.minor >= 0n) return [];
      return [{
        dedupeKey: 'unter-null',
        severity: 'warnung' as const,
        title: `Prognose: am ${l.lowest.date.split('-').reverse().join('.')} im Minus`,
        explanation: `Verfügbar auf ${l.accounts.map((a) => a.name).join(', ')}: heute ${formatMoney(l.start)}, tiefster Stand laut Prognose ${formatMoney(l.lowest.balance)}. Grundlage sind geplante Buchungen und wiederkehrende Termine, keine tatsächlichen Kontostände. Regel: prognostizierter Stand unter 0 € innerhalb von ${days} Tagen.`,
        facts: [{ label: 'Heute verfügbar', value: formatMoney(l.start) }, { label: 'Tiefster Stand', value: formatMoney(l.lowest.balance) }, { label: 'Am', value: l.lowest.date.split('-').reverse().join('.') }],
        nextStep: 'Geplante Ausgaben verschieben oder Geld auf das Konto umbuchen.',
      }];
    },
  },
  {
    id: 'finance.forderung-faellig',
    description: 'Erinnert an offene Forderungen/Auslagen und private Schulden nach ihrer Fälligkeit.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const list = (await reader(db).receivables(today)).filter((r) => r.overdue);
      return list.map((r) => ({
        dedupeKey: r.id,
        severity: r.direction === 'schuld' ? 'warnung' as const : 'info' as const,
        title: r.direction === 'forderung' ? `${r.counterparty} schuldet dir ${formatMoney(r.open)}` : `Du schuldest ${r.counterparty} ${formatMoney(r.open)}`,
        explanation: `${r.reason ? `${r.reason}. ` : ''}Fällig seit ${r.due_date!.split('-').reverse().join('.')}. Regel: offener Betrag mit Fälligkeitsdatum vor heute.`,
        sourceId: r.id,
      }));
    },
  },
  {
    id: 'finance.toepfe-ungedeckt',
    description: 'Warnt, wenn Sparziele/Rücklagen mehr Geld vorsehen, als auf dem verknüpften Konto liegt.',
    async evaluate({ db, now }) {
      const alloc = await reader(db).allocation(localDate(now));
      return alloc.filter((a) => a.free.minor < 0n).map((a) => ({
        dedupeKey: a.accountId,
        severity: 'warnung' as const,
        title: `Töpfe auf „${a.name}“ nicht gedeckt`,
        explanation: `Auf dem Konto liegen ${formatMoney(a.balance)}, deine Sparziele und Rücklagen dort summieren sich auf ${formatMoney(a.allocated)}. Regel: Summe der Töpfe größer als Kontostand.`,
        sourceId: a.accountId,
      }));
    },
  },
];
