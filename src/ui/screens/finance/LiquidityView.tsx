import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { formatMoney, type Money } from '../../../core/money';
import { LIQUID_KINDS, type LiquidityPoint } from '../../../modules/planning/planning';
import { Amount } from './forms';

const HORIZONS = [
  { days: 30, label: '30 Tage' },
  { days: 90, label: '3 Monate' },
  { days: 180, label: '6 Monate' },
  { days: 365, label: '12 Monate' },
];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** Stand am Ende jedes Monats im Prognosezeitraum (letzter Punkt im Monat). */
function monthEndBalances(points: LiquidityPoint[]) {
  const out: { month: string; balance: Money; min: Money }[] = [];
  for (const p of points) {
    const m = p.date.slice(0, 7);
    const last = out[out.length - 1];
    if (!last || last.month !== m) out.push({ month: m, balance: p.balance, min: p.balance });
    else { last.balance = p.balance; if (p.balance.minor < last.min.minor) last.min = p.balance; }
  }
  return out;
}

/** Liquiditätsprognose: verfügbares Geld aus geplanten Buchungen und wiederkehrenden Terminen. */
export function LiquidityView({ onBack }: { onBack: () => void }) {
  const { app, tick } = useApp();
  const today = localToday();
  const [days, setDays] = useState(90);
  const [withSavings, setWithSavings] = useState(false);
  const kinds = withSavings ? [...LIQUID_KINDS, 'spar' as const] : LIQUID_KINDS;
  const l = useAsync(() => app.planning.liquidity(today, days, { kinds }), [tick, days, withSavings]);
  const d = l.data;
  const months = d ? monthEndBalances(d.points) : [];
  const negative = d && d.lowest.balance.minor < 0n;

  return (
    <>
      <TopBar title="Liquidität" large={false} onBack={onBack} backLabel="Planung" />
      <div className="segmented" role="radiogroup" aria-label="Zeitraum">
        {HORIZONS.map((h) => <button key={h.days} type="button" role="radio" aria-checked={days === h.days} className={days === h.days ? 'on' : ''} onClick={() => setDays(h.days)}>{h.label}</button>)}
      </div>
      <label className="row" style={{ padding: '8px 0' }}>
        <input type="checkbox" className="toggle" checked={withSavings} onChange={(e) => setWithSavings(e.target.checked)} />
        <span className="grow">Sparkonten einbeziehen</span>
      </label>
      {d && d.accounts.length === 0 && <p className="muted">Kein passendes Konto. Die Prognose nutzt Girokonten, Bargeld und Kreditkarten{withSavings ? ' sowie Sparkonten' : ''}.</p>}
      {d && d.accounts.length > 0 && (
        <>
          <div className="tile breit" style={{ minHeight: 0 }}>
            <span className="badge warn" style={{ alignSelf: 'flex-start' }}>Prognose</span>
            <span className="small muted">Tiefster Stand bis {fmtDate(d.until)}</span>
            <b style={{ fontSize: 28, fontVariantNumeric: 'tabular-nums', color: negative ? 'var(--crit)' : undefined }} aria-label="Tiefster Stand">{formatMoney(d.lowest.balance)}</b>
            <span className="small muted">am {fmtDate(d.lowest.date)} · heute {formatMoney(d.start)} · am Ende {formatMoney(d.end)}</span>
            {negative && <span className="small" style={{ color: 'var(--crit)' }}>Laut Prognose reicht das Geld nicht. Prüfe geplante Ausgaben oder plane eine Umbuchung ein.</span>}
          </div>
          <Section title="Monatsende (Prognose)" footer={`Konten: ${d.accounts.map((a) => a.name).join(', ')}. Grundlage: heutiger gebuchter Stand, geplante Buchungen (überfällige ab heute) und künftige Termine wiederkehrender Buchungen. Keine tatsächlichen Werte.`}>
            {months.map((m) => {
              const [y, mm] = m.month.split('-').map(Number) as [number, number];
              return <Row key={m.month} title={`${MONTHS[mm - 1]} ${y}`} sub={m.min.minor < m.balance.minor ? `tiefster Stand ${formatMoney(m.min)}` : undefined}
                right={<span className="num" style={{ color: m.balance.minor < 0n ? 'var(--crit)' : undefined }}>{formatMoney(m.balance)}</span>} chevron={false} />;
            })}
            <Row title="Erwartete Einnahmen" right={<Amount value={d.income} />} chevron={false} />
            <Row title="Erwartete Ausgaben" right={<Amount value={d.expense} />} chevron={false} />
          </Section>
          <Section title={`Erwartete Zahlungen (${d.flows.length})`}>
            {d.flows.length === 0 && <div className="row muted">Keine geplanten Buchungen oder wiederkehrenden Termine im Zeitraum.</div>}
            {d.flows.slice(0, 100).map((f, i) => (
              <Row key={i} title={f.label || (f.amount.minor > 0n ? 'Einnahme' : 'Ausgabe')}
                sub={`${fmtDate(f.date)}${f.overdue ? ' · überfällig' : ''} · ${f.source === 'serie' ? 'wiederkehrend' : 'geplant'}${f.transfer ? ' · Umbuchung' : ''} · ${d.accounts.find((a) => a.id === f.accountId)?.name ?? ''}`}
                right={<Amount value={f.amount} planned />} chevron={false} />
            ))}
          </Section>
          {d.flows.length > 100 && <p className="footnote">Die ersten 100 von {d.flows.length} Zahlungen sind aufgeführt.</p>}
        </>
      )}
    </>
  );
}
