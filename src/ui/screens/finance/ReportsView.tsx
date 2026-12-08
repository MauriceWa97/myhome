import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, negate, subtract, sum, type Money } from '../../../core/money';
import { Amount } from './forms';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

export function monthBounds(year: number, month: number) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}

const signed = (m: Money) => (m.minor > 0n ? '+' : '') + formatMoney(m);

/** Balkenbreite in Prozent (nur Darstellung; Rechnung in ganzzahligen Cent). */
function pct(part: Money, max: Money): number {
  const p = part.minor < 0n ? -part.minor : part.minor;
  const m = max.minor < 0n ? -max.minor : max.minor;
  if (m === 0n) return 0;
  return Number((p * 1000n) / m) / 10;
}

function Bar({ value, max, color }: { value: Money; max: Money; color: string }) {
  return (
    <div className="bar" aria-hidden="true"><span style={{ width: `${pct(value, max)}%`, background: color }} /></div>
  );
}

/** Zuletzt angesehener Zeitraum (bleibt beim Wechsel in die Buchungsliste und zurück erhalten). */
let lastPeriod: { mode: 'monat' | 'jahr'; year: number; month: number } | null = null;

/** Monats- und Jahresberichte, steuerlich relevante Summen, Druck/PDF. */
export function ReportsView({ onBack, onShowTransactions }: { onBack: () => void; onShowTransactions: (f: { from: string; to: string; categoryId?: string; taxOnly?: boolean }) => void }) {
  const { app, tick } = useApp();
  const today = localToday();
  const [mode, setMode] = useState<'monat' | 'jahr'>(lastPeriod?.mode ?? 'monat');
  const [year, setYear] = useState(lastPeriod?.year ?? Number(today.slice(0, 4)));
  const [month, setMonth] = useState(lastPeriod?.month ?? Number(today.slice(5, 7)));
  lastPeriod = { mode, year, month };

  const range = mode === 'monat' ? monthBounds(year, month) : { from: `${year}-01-01`, to: `${year}-12-31` };
  const prev = mode === 'monat' ? monthBounds(month === 1 ? year - 1 : year, month === 1 ? 12 : month - 1) : { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  const totals = useAsync(() => app.ledger.totals(range.from, range.to), [tick, range.from, range.to]);
  const prevTotals = useAsync(() => app.ledger.totals(prev.from, prev.to), [tick, prev.from]);
  const byCat = useAsync(() => app.ledger.totalsByCategory(range.from, range.to), [tick, range.from, range.to]);
  const monthly = useAsync(() => (mode === 'jahr' ? app.ledger.monthlyTotals(year) : Promise.resolve([])), [tick, mode, year]);
  const tax = useAsync(() => app.ledger.taxRelevantTotals(range.from, range.to), [tick, range.from, range.to]);

  function step(d: number) {
    if (mode === 'jahr') { setYear(year + d); return; }
    let m = month + d;
    let y = year;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    setMonth(m);
    setYear(y);
  }

  const label = mode === 'monat' ? `${MONTHS[month - 1]} ${year}` : String(year);
  const expenses = (byCat.data ?? []).filter((c) => c.kind === 'ausgabe');
  const incomes = (byCat.data ?? []).filter((c) => c.kind === 'einnahme');
  const maxExp = expenses[0]?.total ?? { minor: 0n, currency: 'EUR' as const };
  const maxInc = incomes.reduce((m, c) => (c.total.minor > m.minor ? c.total : m), { minor: 0n, currency: 'EUR' as const } as Money);
  const t = totals.data;
  const p = prevTotals.data;
  const months = monthly.data ?? [];
  const maxMonth = months.reduce((m, x) => {
    const e = negate(x.expense);
    const big = x.income.minor > e.minor ? x.income : e;
    return big.minor > m.minor ? big : m;
  }, { minor: 0n, currency: 'EUR' as const } as Money);
  const withData = months.filter((x) => x.income.minor !== 0n || x.expense.minor !== 0n);

  return (
    <div className="report">
      <TopBar title="Berichte" large={false} onBack={onBack} backLabel="Haushaltsbuch"
        right={<button className="iconbtn no-print" onClick={() => window.print()} aria-label="Drucken oder als PDF sichern"><Icon name="backup" size={20} /></button>} />
      <div className="segmented no-print" role="radiogroup" aria-label="Zeitraum">
        <button type="button" role="radio" aria-checked={mode === 'monat'} className={mode === 'monat' ? 'on' : ''} onClick={() => setMode('monat')}>Monat</button>
        <button type="button" role="radio" aria-checked={mode === 'jahr'} className={mode === 'jahr' ? 'on' : ''} onClick={() => setMode('jahr')}>Jahr</button>
      </div>
      <div className="period">
        <button className="iconbtn no-print" onClick={() => step(-1)} aria-label="Vorheriger Zeitraum"><Icon name="back" size={22} /></button>
        <h3 aria-live="polite">{label}</h3>
        <button className="iconbtn no-print" onClick={() => step(1)} aria-label="Nächster Zeitraum" style={{ transform: 'scaleX(-1)' }}><Icon name="back" size={22} /></button>
      </div>
      <p className="print-only small">MyHome · Haushaltsbuch · Bericht {label} ({fmtDate(range.from)} – {fmtDate(range.to)}) · erstellt am {fmtDate(today)}</p>

      <Section title="Übersicht" footer={`Nur gebuchte Beträge, ohne Umbuchungen zwischen eigenen Konten. Vergleich mit ${mode === 'monat' ? 'dem Vormonat' : 'dem Vorjahr'}.`}>
        <Row title="Einnahmen" sub={p ? `${mode === 'monat' ? 'Vormonat' : 'Vorjahr'}: ${formatMoney(p.income)}` : undefined} right={t ? <Amount value={t.income} /> : null} chevron={false} />
        <Row title="Ausgaben" sub={p ? `${mode === 'monat' ? 'Vormonat' : 'Vorjahr'}: ${formatMoney(p.expense)}` : undefined} right={t ? <Amount value={t.expense} /> : null} chevron={false} />
        <Row title={<b>Saldo</b>} sub={t && p ? `Veränderung zum ${mode === 'monat' ? 'Vormonat' : 'Vorjahr'}: ${signed(subtract(t.net, p.net))}` : undefined} right={t ? <b><Amount value={t.net} /></b> : null} chevron={false} />
        {t && t.income.minor > 0n && (
          <Row title="Sparquote" sub="Saldo im Verhältnis zu den Einnahmen" right={<span className="num">{(Number((t.net.minor * 1000n) / t.income.minor) / 10).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %</span>} chevron={false} />
        )}
      </Section>

      {mode === 'jahr' && withData.length > 0 && (
        <Section title="Monatsverlauf">
          {months.map((x, i) => (
            <div className="row month-row" key={x.month}>
              <button className="month-label" onClick={() => { setMode('monat'); setMonth(i + 1); }} aria-label={`${MONTHS[i]} ${year} öffnen`}>{MONTHS_SHORT[i]}</button>
              <span className="grow">
                <Bar value={x.income} max={maxMonth} color="var(--ok)" />
                <Bar value={x.expense} max={maxMonth} color="var(--crit)" />
              </span>
              <span className="num small" style={{ minWidth: 92, textAlign: 'right' }}>{x.income.minor || x.expense.minor ? formatMoney(x.net) : '–'}</span>
            </div>
          ))}
          <Row title={<b>Summe {year}</b>} right={<b><Amount value={sum(months.map((x) => x.net))} /></b>} chevron={false} />
        </Section>
      )}

      {expenses.length > 0 && (
        <Section title="Ausgaben nach Kategorie">
          {expenses.map((c) => (
            <button className="row cat-row" key={c.categoryId ?? 'ohne'} onClick={() => onShowTransactions({ ...range, categoryId: c.categoryId ?? 'ohne' })}>
              <span className="grow">
                <div className="title">{c.name}</div>
                <Bar value={c.total} max={maxExp} color="var(--c-finanzen)" />
                <div className="sub">{c.count} Buchung{c.count > 1 ? 'en' : ''}{t && t.expense.minor !== 0n ? ` · ${(Number((c.total.minor * 1000n) / t.expense.minor) / 10).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %` : ''}</div>
              </span>
              <Amount value={c.total} />
            </button>
          ))}
        </Section>
      )}
      {incomes.length > 0 && (
        <Section title="Einnahmen nach Kategorie">
          {incomes.map((c) => (
            <button className="row cat-row" key={c.categoryId ?? 'ohne'} onClick={() => onShowTransactions({ ...range, categoryId: c.categoryId ?? 'ohne' })}>
              <span className="grow">
                <div className="title">{c.name}</div>
                <Bar value={c.total} max={maxInc} color="var(--ok)" />
                <div className="sub">{c.count} Buchung{c.count > 1 ? 'en' : ''}</div>
              </span>
              <Amount value={c.total} />
            </button>
          ))}
        </Section>
      )}
      {byCat.data && byCat.data.length === 0 && <p className="muted">Keine gebuchten Umsätze in diesem Zeitraum.</p>}

      <Section title="Steuerlich relevant" footer="Buchungen, die selbst oder über ihre Kategorie als steuerlich relevant markiert sind. Hilfe zur Sammlung, keine Steuerberatung.">
        <Row title="Einnahmen" right={tax.data ? <Amount value={tax.data.income} /> : null} chevron={false} />
        <Row title="Ausgaben" right={tax.data ? <Amount value={tax.data.expense} /> : null} chevron={false} />
        <Row title="Buchungen anzeigen" sub={tax.data ? `${tax.data.count} Buchung${tax.data.count === 1 ? '' : 'en'}` : undefined} onClick={() => onShowTransactions({ ...range, taxOnly: true })} />
      </Section>

      <button className="btn secondary no-print" onClick={() => window.print()}><Icon name="backup" size={18} /> Drucken oder als PDF sichern</button>
      <p className="footnote no-print">Auf dem iPhone öffnet sich die Druckansicht. Dort über „Teilen“ → „In Dateien sichern“ als PDF ablegen.</p>
    </div>
  );
}

export function resetReportPeriod() { lastPeriod = null; }
