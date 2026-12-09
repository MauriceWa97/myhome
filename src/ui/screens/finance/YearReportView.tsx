import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney } from '../../../core/money';
import { GOAL_KIND_LABEL } from '../../../modules/planning/planning';
import { Amount } from './forms';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/** Finanzieller Jahresbericht (druckbar). */
export function YearReportView({ onBack }: { onBack: () => void }) {
  const { app, tick } = useApp();
  const today = localToday();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const r = useAsync(() => app.planning.yearReport(year, today), [tick, year]);
  const d = r.data;
  const running = d && d.to < `${year}-12-31`;

  return (
    <div className="report">
      <TopBar title="Jahresbericht" large={false} onBack={onBack} backLabel="Planung"
        right={<button className="iconbtn no-print" onClick={() => window.print()} aria-label="Drucken oder als PDF sichern"><Icon name="backup" size={20} /></button>} />
      <div className="period">
        <button className="iconbtn no-print" onClick={() => setYear(year - 1)} aria-label="Vorheriges Jahr"><Icon name="back" size={22} /></button>
        <h3 aria-live="polite">{year}</h3>
        <button className="iconbtn no-print" onClick={() => setYear(year + 1)} aria-label="Nächstes Jahr" style={{ transform: 'scaleX(-1)' }}><Icon name="back" size={22} /></button>
      </div>
      <p className="print-only small">MyHome · Finanzieller Jahresbericht {year} · erstellt am {fmtDate(today)}</p>
      {d && (
        <>
          {running && <p className="footnote">Das Jahr läuft noch: Stand {fmtDate(d.to)}.</p>}
          <Section title="Einnahmen und Ausgaben" footer="Nur gebuchte Beträge, ohne Umbuchungen zwischen eigenen Konten.">
            <Row title="Einnahmen" right={<Amount value={d.totals.income} />} chevron={false} />
            <Row title="Ausgaben" right={<Amount value={d.totals.expense} />} chevron={false} />
            <Row title={<b>Überschuss</b>} right={<b><Amount value={d.totals.net} /></b>} chevron={false} />
            {d.savingsRate !== null && <Row title="Sparquote" right={<span className="num">{d.savingsRate.toLocaleString('de-DE')} %</span>} chevron={false} />}
          </Section>
          <Section title="Nettovermögen" footer="Konten, erfasste Vermögenswerte und offene Forderungen minus Schulden, Restraten und private Schulden.">
            <Row title={`Ende ${year - 1}`} right={<span className="num">{formatMoney(d.netWorthStart.net)}</span>} chevron={false} />
            <Row title={running ? `Stand ${fmtDate(d.to)}` : `Ende ${year}`} right={<span className="num">{formatMoney(d.netWorthEnd.net)}</span>} chevron={false} />
            <Row title={<b>Veränderung</b>} right={<b><Amount value={d.netWorthChange} /></b>} chevron={false} />
          </Section>
          {d.months.some((x) => x.income.minor || x.expense.minor) && (
            <Section title="Monate">
              {d.months.map((x, i) => (x.income.minor || x.expense.minor ? (
                <Row key={x.month} title={MONTHS_SHORT[i]} sub={`Einnahmen ${formatMoney(x.income)} · Ausgaben ${formatMoney(x.expense)}`} right={<Amount value={x.net} />} chevron={false} />
              ) : null))}
            </Section>
          )}
          {d.topExpenses.length > 0 && (
            <Section title="Größte Ausgaben nach Kategorie">
              {d.topExpenses.map((c) => <Row key={c.categoryId ?? 'ohne'} title={c.name} sub={`${c.count} Buchung${c.count === 1 ? '' : 'en'}`} right={<Amount value={c.total} />} chevron={false} />)}
            </Section>
          )}
          {d.budgets.length > 0 && (
            <Section title="Budgets" footer="Gezählt werden die Monate bis heute, in denen das Budget aktiv war.">
              {d.budgets.map((b) => (
                <Row key={b.name} title={b.name} sub={`${b.months} Monate`}
                  right={<span className="num" style={{ color: b.over ? 'var(--crit)' : undefined }}>{b.over ? `${b.over}× überschritten` : 'eingehalten'}{b.warn ? ` · ${b.warn}× knapp` : ''}</span>} chevron={false} />
              ))}
            </Section>
          )}
          {d.goals.length > 0 && (
            <Section title="Sparziele und Rücklagen">
              {d.goals.map((g) => <Row key={g.name} title={g.name} sub={GOAL_KIND_LABEL[g.kind] + (g.withdrawals.minor ? ` · entnommen ${formatMoney({ ...g.withdrawals, minor: -g.withdrawals.minor })}` : '')} right={<span className="num">+{formatMoney(g.deposits)}</span>} chevron={false} />)}
            </Section>
          )}
          <Section title="Steuerlich relevant" footer="Sammlung als Hilfe, keine Steuerberatung.">
            <Row title="Einnahmen" right={<Amount value={d.tax.income} />} chevron={false} />
            <Row title="Ausgaben" sub={`${d.tax.count} Buchung${d.tax.count === 1 ? '' : 'en'}`} right={<Amount value={d.tax.expense} />} chevron={false} />
          </Section>
          <button className="btn secondary no-print" onClick={() => window.print()}><Icon name="backup" size={18} /> Drucken oder als PDF sichern</button>
        </>
      )}
    </div>
  );
}
