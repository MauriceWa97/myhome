import { addDays } from '../finance/recurrence';

/**
 * Kündigungsfristen (Modul 04). Reine Datumslogik mit nachvollziehbarer Herleitung.
 * Fristberechnung angelehnt an §§ 187, 188 BGB: Monatsfristen enden am Tag mit derselben Zahl,
 * fehlt dieser Tag im Monat, am letzten Tag des Monats.
 * Ergebnis ist eine Berechnungshilfe, keine Rechtsberatung; maßgeblich ist der Vertrag.
 */

export type NoticeUnit = 'tage' | 'wochen' | 'monate';
export type Renewal = 'verlaengerung' | 'unbefristet' | 'keine';

export interface ContractTerms {
  /** Vertragsbeginn YYYY-MM-DD. */
  start: string;
  /** Mindest- bzw. Erstlaufzeit in Monaten (0 = keine). */
  minTermMonths: number;
  renewal: Renewal;
  /** Bei „verlaengerung“: Dauer jeder Verlängerung in Monaten. */
  renewalMonths?: number | null;
  noticeValue: number;
  noticeUnit: NoticeUnit;
  /** Kündigung nur zum Monatsende (bei unbefristeten Verträgen). */
  toMonthEnd?: boolean;
  /** Verbrauchervertrag (für den Hinweis zu § 309 Nr. 9 BGB). */
  consumer?: boolean;
}

export interface NoticeResult {
  status: 'kuendbar' | 'endet-automatisch' | 'beendet';
  /** Nächstmögliches Vertragsende (letzter Tag). */
  endDate: string | null;
  /** Spätester Tag, an dem die Kündigung zugehen muss. */
  deadline: string | null;
  steps: string[];
}

export class NoticeError extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, '0');
const de = (iso: string) => iso.split('-').reverse().join('.');
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Monate addieren (auch negativ); fehlt der Tag im Zielmonat, gilt der Monatsletzte. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const t = y * 12 + (m - 1) + n;
  const yy = Math.floor(t / 12);
  const mm = (t % 12) + 1;
  return `${yy}-${pad(mm)}-${pad(Math.min(d, daysInMonth(yy, mm)))}`;
}

export function monthEnd(iso: string): string {
  const [y, m] = iso.split('-').map(Number) as [number, number];
  return `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`;
}

function addPeriod(iso: string, value: number, unit: NoticeUnit): string {
  if (unit === 'tage') return addDays(iso, value);
  if (unit === 'wochen') return addDays(iso, 7 * value);
  return addMonths(iso, value);
}

export function periodLabel(value: number, unit: NoticeUnit): string {
  const one = { tage: 'Tag', wochen: 'Woche', monate: 'Monat' }[unit];
  const many = { tage: 'Tage', wochen: 'Wochen', monate: 'Monate' }[unit];
  return `${value} ${value === 1 ? one : many}`;
}

/** Spätester Zugang der Kündigung für ein Vertragsende: (Ende + 1 Tag) − Frist − 1 Tag. */
export function deadlineFor(end: string, value: number, unit: NoticeUnit): string {
  return addDays(addPeriod(addDays(end, 1), -value, unit), -1);
}

/** Frühestes Vertragsende bei Zugang der Kündigung am Tag `received`. */
export function earliestEnd(received: string, value: number, unit: NoticeUnit): string {
  return addDays(addPeriod(addDays(received, 1), value, unit), -1);
}

/** Ende der k-ten Laufzeit (k = 0: Erstlaufzeit). */
function termEnd(t: ContractTerms, k: number): string {
  return addDays(addMonths(t.start, t.minTermMonths + k * (t.renewalMonths ?? 0)), -1);
}

export function validateTerms(t: ContractTerms) {
  if (!DATE.test(t.start)) throw new NoticeError('Vertragsbeginn fehlt oder ist ungültig');
  if (!Number.isInteger(t.minTermMonths) || t.minTermMonths < 0 || t.minTermMonths > 600) throw new NoticeError('Mindestlaufzeit 0 bis 600 Monate');
  if (!Number.isInteger(t.noticeValue) || t.noticeValue < 0 || t.noticeValue > 730) throw new NoticeError('Kündigungsfrist ungültig');
  if (!['tage', 'wochen', 'monate'].includes(t.noticeUnit)) throw new NoticeError('Einheit der Kündigungsfrist ungültig');
  if (!['verlaengerung', 'unbefristet', 'keine'].includes(t.renewal)) throw new NoticeError('Art der Verlängerung ungültig');
  if (t.renewal === 'verlaengerung') {
    if (!t.renewalMonths || !Number.isInteger(t.renewalMonths) || t.renewalMonths < 1 || t.renewalMonths > 120) throw new NoticeError('Verlängerung 1 bis 120 Monate');
    if (t.minTermMonths < 1) throw new NoticeError('Bei automatischer Verlängerung bitte eine Laufzeit angeben');
  }
}

/** Nächstmöglicher Kündigungstermin ab `today` mit Herleitung. */
export function computeNotice(t: ContractTerms, today: string): NoticeResult {
  validateTerms(t);
  const steps: string[] = [];
  const frist = periodLabel(t.noticeValue, t.noticeUnit);
  const first = t.minTermMonths > 0 ? termEnd(t, 0) : null;
  if (first) steps.push(`Vertragsbeginn ${de(t.start)}, Laufzeit ${t.minTermMonths} Monate → erste Laufzeit endet am ${de(first)}.`);
  else steps.push(`Vertragsbeginn ${de(t.start)}, keine Mindestlaufzeit.`);

  if (t.renewal === 'keine') {
    if (!first) return { status: 'kuendbar', ...anyDay(t, today, null, steps, frist) };
    steps.push('Keine automatische Verlängerung: Der Vertrag endet von selbst.');
    return { status: first < today ? 'beendet' : 'endet-automatisch', endDate: first, deadline: null, steps };
  }

  if (t.renewal === 'verlaengerung') {
    steps.push(`Ohne Kündigung verlängert er sich um jeweils ${t.renewalMonths} Monate.`);
    let k = 0;
    while (deadlineFor(termEnd(t, k), t.noticeValue, t.noticeUnit) < today && k < 2000) k++;
    const end = termEnd(t, k);
    const deadline = deadlineFor(end, t.noticeValue, t.noticeUnit);
    if (k > 0) steps.push(`Frühere Kündigungstermine sind verstrichen; aktuelle Laufzeit endet am ${de(end)}.`);
    steps.push(`Kündigungsfrist ${frist} zum Laufzeitende → Kündigung muss spätestens am ${de(deadline)} zugehen.`);
    steps.push(`Nächstmögliches Vertragsende: ${de(end)}.`);
    return { status: 'kuendbar', endDate: end, deadline, steps };
  }

  // unbefristet (nach Mindestlaufzeit jederzeit mit Frist kündbar)
  return { status: 'kuendbar', ...anyDay(t, today, first, steps, frist) };
}

function anyDay(t: ContractTerms, today: string, first: string | null, steps: string[], frist: string) {
  let end = earliestEnd(today, t.noticeValue, t.noticeUnit);
  if (first && end < first) {
    end = first;
    steps.push(`Kündigung frühestens zum Ende der Mindestlaufzeit (${de(first)}).`);
  } else steps.push(`Danach jederzeit kündbar mit ${frist} Frist${t.toMonthEnd ? ' zum Monatsende' : ''}.`);
  if (t.toMonthEnd) end = monthEnd(end);
  const deadline = deadlineFor(end, t.noticeValue, t.noticeUnit);
  // Bei Monatsende-Regel liegt der späteste Zugang ggf. nach heute
  steps.push(`Kündigung muss spätestens am ${de(deadline < today ? today : deadline)} zugehen.`);
  steps.push(`Nächstmögliches Vertragsende: ${de(end)}.`);
  return { endDate: end, deadline: deadline < today ? today : deadline, steps };
}

/**
 * Hinweis zum Gesetz für faire Verbraucherverträge (seit 01.03.2022, § 309 Nr. 9 BGB):
 * Bei Verbraucherverträgen ab diesem Datum darf eine stillschweigende Verlängerung in AGB nur
 * auf unbestimmte Zeit erfolgen, danach jederzeit mit höchstens einem Monat Frist kündbar.
 * Liefert die so mögliche Alternative nach Ablauf der Erstlaufzeit. [UNVERIFIZIERT im Einzelfall]
 */
export function consumerAlternative(t: ContractTerms, today: string): NoticeResult | null {
  if (t.renewal !== 'verlaengerung' || t.consumer === false || t.start < '2022-03-01') return null;
  const first = termEnd(t, 0);
  if (today < deadlineFor(first, t.noticeValue, t.noticeUnit)) return null;
  const shorter = (t.noticeUnit === 'tage' && t.noticeValue <= 28) || (t.noticeUnit === 'wochen' && t.noticeValue <= 4) || (t.noticeUnit === 'monate' && t.noticeValue <= 1);
  return computeNotice({ ...t, renewal: 'unbefristet', renewalMonths: null, noticeValue: shorter ? t.noticeValue : 1, noticeUnit: shorter ? t.noticeUnit : 'monate', toMonthEnd: false }, today);
}
