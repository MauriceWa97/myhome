import type { NoticeRule } from '../../core/modules/types';
import { localDate } from '../core';
import { Ledger } from './ledger';
import { addDays } from './recurrence';
import { categoryRises, eur, frequentSmall, outliers, prevMonth } from './insights';

const de = (d: string) => d.split('-').reverse().join('.');
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** Hinweisregeln des Haushaltsbuchs. */
export const LEDGER_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'finance.kleinausgaben',
    description: 'Zeigt Sparpotenzial: häufige kleine Ausgaben bei derselben Stelle (z. B. Bäcker, Lieferdienst) mit Hochrechnung aufs Jahr.',
    params: [
      { key: 'anzahl', label: 'Ab Anzahl in 30 Tagen', default: 8, min: 3, max: 60 },
      { key: 'hoechstens', label: 'Einzelbetrag höchstens', default: 30, min: 5, max: 200, unit: '€' },
    ],
    async evaluate({ db, now, params }) {
      const today = localDate(now);
      const tx = await Ledger.reader(db).transactions({ from: addDays(today, -40), to: today, kind: 'ausgabe' });
      const list = frequentSmall(tx, today, { days: 30, minCount: params.anzahl ?? 8, maxMinor: BigInt((params.hoechstens ?? 30) * 100) }).slice(0, 3);
      return list.map((f) => ({
        dedupeKey: `${f.key}:${today.slice(0, 7)}`,
        severity: 'info' as const,
        title: `${f.count}× ${f.payee} in 30 Tagen: ${eur(f.totalMinor)}`,
        explanation: `Kleine Beträge fallen einzeln kaum auf. Bei gleichem Verhalten wären das etwa ${eur(f.yearlyMinor)} im Jahr. Regel: mindestens ${params.anzahl ?? 8} Buchungen bis ${params.hoechstens ?? 30} € an dieselbe Gegenpartei in den letzten 30 Tagen; Hochrechnung Summe × 365 / 30. Das ist eine Beobachtung, keine Bewertung.`,
        facts: [{ label: 'Buchungen', value: String(f.count) }, { label: 'Summe 30 Tage', value: eur(f.totalMinor) }, { label: 'Hochgerechnet pro Jahr', value: eur(f.yearlyMinor) }],
        nextStep: 'Wenn du hier sparen willst: ein Monatsbudget für die Kategorie anlegen (Finanzplanung).',
      }));
    },
  },
  {
    id: 'finance.geplant-ueberfaellig',
    description: 'Erinnert an geplante Buchungen, deren Datum vorbei ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const [r] = await db.query<{ n: number; oldest: string | null }>(
        "SELECT COUNT(*) AS n, MIN(booking_date) AS oldest FROM fin_transaction WHERE status = 'geplant' AND deleted_at IS NULL AND booking_date < ? AND (transfer_group_id IS NULL OR amount_minor < 0)", [today]);
      if (!r || r.n === 0) return [];
      return [{
        dedupeKey: 'geplant-ueberfaellig',
        severity: 'info',
        title: r.n === 1 ? '1 geplante Buchung ist fällig' : `${r.n} geplante Buchungen sind fällig`,
        explanation: `Die älteste ist vom ${r.oldest!.split('-').reverse().join('.')}. Bitte im Haushaltsbuch als gebucht markieren oder per CSV-Import übernehmen – importierte Umsätze ersetzen passende geplante Termine automatisch. Regel: geplante Buchung mit Datum vor heute.`,
      }];
    },
  },
  {
    id: 'finance.ausgabe-auffaellig',
    description: 'Meldet einzelne Ausgaben der letzten 14 Tage, die deutlich über dem Üblichen ihrer Kategorie liegen.',
    params: [
      { key: 'faktor', label: 'Mindestens so viel mal der Median', default: 3, min: 2, max: 10, unit: '×' },
      { key: 'mindestbetrag', label: 'Ab Betrag', default: 50, min: 10, max: 1000, unit: '€' },
    ],
    async evaluate({ db, now, params }) {
      const today = localDate(now);
      const since = addDays(today, -13);
      const all = await Ledger.reader(db).transactions({ from: addDays(today, -210), to: today, kind: 'ausgabe' });
      const f = params?.faktor ?? 3, min = params?.mindestbetrag ?? 50;
      return outliers(all, since, f, BigInt(min) * 100n).slice(0, 5).map((o) => ({
        dedupeKey: o.tx.id,
        severity: 'info' as const,
        title: `Ungewöhnlich hohe Ausgabe: ${eur(-o.tx.amount.minor)} bei ${o.tx.counterparty ?? o.categoryName}`,
        explanation: `In „${o.categoryName}“ gibst du pro Buchung üblicherweise etwa ${eur(o.medianMinor)} aus (Median aus ${o.samples} früheren Buchungen). Diese Buchung ist ${String(o.factor).replace('.', ',')}-mal so hoch. Das kann völlig in Ordnung sein, etwa eine Jahresrechnung, oder auf einen Fehler oder eine doppelte Abbuchung hinweisen. Regel: Ausgabe ab ${min} € und mindestens ${f}-mal der Median der Kategorie.`,
        facts: [{ label: 'Datum', value: de(o.tx.booking_date) }, { label: 'Betrag', value: eur(-o.tx.amount.minor) }, { label: 'Üblich (Median)', value: eur(o.medianMinor) }, { label: 'Konto', value: o.tx.account_name ?? '–' }],
        nextStep: 'Buchung prüfen: stimmt Betrag und Kategorie? Bei einer Fehlbuchung beim Anbieter oder der Bank nachfragen.',
        sourceId: o.tx.id,
      }));
    },
  },
  {
    id: 'finance.kategorie-anstieg',
    description: 'Vergleicht den letzten vollen Monat je Kategorie mit dem Durchschnitt der drei Monate davor.',
    params: [
      { key: 'prozent', label: 'Anstieg mindestens', default: 50, min: 20, max: 300, unit: '%' },
      { key: 'mindestbetrag', label: 'und mindestens', default: 30, min: 10, max: 500, unit: '€' },
    ],
    async evaluate({ db, now, params }) {
      const month = prevMonth(localDate(now).slice(0, 7));
      const from = `${prevMonth(month, 3)}-01`;
      const all = await Ledger.reader(db).transactions({ from, to: `${month}-31`, kind: 'ausgabe' });
      const p = params?.prozent ?? 50, min = params?.mindestbetrag ?? 30;
      return categoryRises(all, month, p, BigInt(min) * 100n).slice(0, 4).map((r) => ({
        dedupeKey: `${r.categoryId}:${month}`,
        severity: 'info' as const,
        title: `${r.name}: im ${monthName(month)} ${r.percent} % mehr als üblich`,
        explanation: `Ausgaben in „${r.name}“ im ${monthName(month)}: ${eur(r.totalMinor)}. Durchschnitt der drei Monate davor: ${eur(r.avgMinor)}. Regel: mindestens ${p} % und ${min} € über dem Durchschnitt.`,
        facts: [{ label: monthName(month), value: eur(r.totalMinor) }, { label: 'Durchschnitt davor', value: eur(r.avgMinor) }, { label: 'Mehr', value: eur(r.totalMinor - r.avgMinor) }],
        nextStep: `Im Haushaltsbuch nach Kategorie „${r.name}“ filtern und die größten Posten ansehen.`,
      }));
    },
  },
];
