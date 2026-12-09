import { useState, type ReactNode } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, negate, parseEuroInput, type Money } from '../../../core/money';
import { GOAL_KIND_LABEL, type Budget, type BudgetLevel, type Goal, type GoalEntry, type GoalKind } from '../../../modules/planning/planning';
import { Amount, moneyInput } from './forms';
import { WealthView } from './WealthView';
import { LiquidityView } from './LiquidityView';
import { InstallmentsView } from './InstallmentsView';
import { ReceivablesView } from './ReceivablesView';
import { SimulationsView } from './SimulationsView';
import { YearReportView } from './YearReportView';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const LEVEL_COLOR: Record<BudgetLevel, string> = { ok: 'var(--ok)', warnung: 'var(--warn)', ueberschritten: 'var(--crit)' };

function shiftMonth(month: string, d: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const t = y * 12 + (m - 1) + d;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

function Progress({ percent, color, label }: { percent: number; color: string; label: string }) {
  return (
    <div className="bar" role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${Math.min(100, percent)}%`, background: color }} />
    </div>
  );
}

function parseMoney(s: string): Money | null {
  try { const m = parseEuroInput(s); return m.minor < 0n ? negate(m) : m; } catch { return null; }
}

/** Finanzplanung: Budgets, Sparziele, Rücklagen. */
export function PlanningScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const budgets = useAsync(() => app.planning.budgets(month), [tick, month]);
  const goals = useAsync(() => app.planning.goals(today, { includeArchived: true }), [tick]);
  const alloc = useAsync(() => app.planning.allocation(today), [tick]);
  const [budgetSheet, setBudgetSheet] = useState<{ budget?: Budget } | null>(null);
  const [goalSheet, setGoalSheet] = useState<{ goal?: Goal; kind?: GoalKind } | null>(null);
  const [goalId, setGoalId] = useState<string | null>(null);
  const [view, setView] = useState<'vermoegen' | 'liquiditaet' | 'raten' | 'forderungen' | 'simulation' | 'jahr' | null>(null);
  const nw = useAsync(() => app.planning.netWorth(today), [tick]);
  const liq = useAsync(() => app.planning.liquidity(today, 90), [tick]);
  const [y, m] = month.split('-').map(Number) as [number, number];
  const isCurrent = month === today.slice(0, 7);

  const list = goals.data ?? [];
  const goal = goalId ? list.find((g) => g.id === goalId) : undefined;
  if (goalId && goal) return <GoalView goal={goal} onBack={() => setGoalId(null)} onEdit={() => setGoalSheet({ goal })} sheet={goalSheet && <GoalSheet goal={goalSheet.goal} kind={goalSheet.kind} onClose={() => setGoalSheet(null)} onDeleted={() => { setGoalSheet(null); setGoalId(null); }} />} />;

  if (view === 'vermoegen') return <WealthView onBack={() => setView(null)} />;
  if (view === 'liquiditaet') return <LiquidityView onBack={() => setView(null)} />;
  if (view === 'raten') return <InstallmentsView onBack={() => setView(null)} />;
  if (view === 'forderungen') return <ReceivablesView onBack={() => setView(null)} />;
  if (view === 'simulation') return <SimulationsView onBack={() => setView(null)} />;
  if (view === 'jahr') return <YearReportView onBack={() => setView(null)} />;
  const active = list.filter((g) => !g.is_archived);
  const goalRow = (g: Goal) => {
    const p = g.progress;
    const parts = [`${formatMoney(g.saved)} von ${formatMoney(g.target)}`];
    if (g.target_date) parts.push(`bis ${fmtDate(g.target_date)}`);
    if (p.neededMonthly) parts.push(`nötig ${formatMoney(p.neededMonthly)}/Monat`);
    return (
      <button key={g.id} className="row cat-row" onClick={() => setGoalId(g.id)}>
        <span className="grow">
          <div className="title">{g.name} {p.status === 'erreicht' && <span className="badge ok">erreicht</span>}{p.status === 'hinter-plan' && <span className="badge warn">Rate zu niedrig</span>}{p.status === 'termin-vorbei' && <span className="badge crit">Termin vorbei</span>}{g.is_archived ? <span className="badge">archiviert</span> : null}</div>
          <Progress percent={p.percent} color={p.status === 'erreicht' ? 'var(--ok)' : 'var(--accent)'} label={`${g.name}: ${p.percent} %`} />
          <div className="sub">{parts.join(' · ')}</div>
        </span>
        <span className="num small">{p.percent} %</span>
      </button>
    );
  };

  return (
    <>
      <TopBar title="Finanzplanung" large={false} onBack={pop} />
      <Section>
        <Row icon="finanzen" color="var(--c-finanzen)" title="Vermögen" sub={nw.data ? `Nettovermögen ${formatMoney(nw.data.net)}` : undefined} onClick={() => setView('vermoegen')} />
        <Row icon="swap" color="var(--c-finanzen)" title="Liquiditätsprognose"
          sub={liq.data && liq.data.accounts.length ? <>Tiefster Stand in 3 Monaten: <span style={{ color: liq.data.lowest.balance.minor < 0n ? 'var(--crit)' : undefined }}>{formatMoney(liq.data.lowest.balance)}</span> (Prognose)</> : 'Prognose aus geplanten und wiederkehrenden Buchungen'}
          onClick={() => setView('liquiditaet')} />
        <Row icon="list" color="var(--c-finanzen)" title="Ratenpläne" onClick={() => setView('raten')} />
        <Row icon="plus" color="var(--c-finanzen)" title="Forderungen & Auslagen" onClick={() => setView('forderungen')} />
        <Row icon="finanzen" color="var(--bg-3)" title="Simulationen (Anschaffung, Wohnkosten)" onClick={() => setView('simulation')} />
        <Row icon="finanzen" color="var(--bg-3)" title="Jahresbericht" onClick={() => setView('jahr')} />
      </Section>
      <div className="period">
        <button className="iconbtn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Vorheriger Monat"><Icon name="back" size={22} /></button>
        <h3 aria-live="polite">{MONTHS[m - 1]} {y}</h3>
        <button className="iconbtn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Nächster Monat" style={{ transform: 'scaleX(-1)' }}><Icon name="back" size={22} /></button>
      </div>
      <Section title="Budgets" footer={<>Verbrauch aus gebuchten Ausgaben im Haushaltsbuch. <b>Prognose</b> = zusätzlich die geplanten Ausgaben dieses Monats.</>}>
        {budgets.data && budgets.data.length === 0 && <div className="row muted">Noch keine Budgets. Lege z. B. ein Monatsbudget für Lebensmittel an.</div>}
        {(budgets.data ?? []).map((b) => (
          <button key={b.id} className="row cat-row" onClick={() => setBudgetSheet({ budget: b })} style={{ opacity: b.is_active ? 1 : 0.5 }}>
            <span className="grow">
              <div className="title">{b.name}{!b.is_active && <span className="badge" style={{ marginLeft: 6 }}>pausiert</span>}</div>
              <Progress percent={b.percent} color={LEVEL_COLOR[b.level]} label={`${b.name}: ${b.percent} % verbraucht`} />
              <div className="sub">
                {formatMoney(b.used)} von {formatMoney(b.limit)} · {b.left.minor >= 0n ? `noch ${formatMoney(b.left)}` : `${formatMoney(negate(b.left))} darüber`}
                {b.planned.minor !== 0n && ` · Prognose mit geplanten ${formatMoney(negate(b.planned))}${b.forecastLevel === 'ueberschritten' && b.level !== 'ueberschritten' ? ': wird überschritten' : ''}`}
              </div>
            </span>
            <span className="num small" style={{ color: b.level === 'ok' ? undefined : LEVEL_COLOR[b.level] }}>{b.percent} %</span>
          </button>
        ))}
        <Row icon="plus" color="var(--c-finanzen)" title="Budget hinzufügen" onClick={() => setBudgetSheet({})} />
      </Section>
      {!isCurrent && <p className="footnote">Budgets gelten für jeden Monat gleich. Hier siehst du den Verbrauch im {MONTHS[m - 1]} {y}.</p>}

      <Section title="Sparziele" footer="Töpfe sind gedankliche Aufteilungen deines Geldes. Es wird nichts zwischen Konten bewegt.">
        {active.filter((g) => g.kind === 'sparziel').map(goalRow)}
        <Row icon="plus" color="var(--c-finanzen)" title="Sparziel hinzufügen" onClick={() => setGoalSheet({ kind: 'sparziel' })} />
      </Section>
      <Section title="Rücklagen" footer="Für unregelmäßige Kosten, z. B. Jahresbeiträge, Reparaturen, Nebenkostennachzahlung.">
        {active.filter((g) => g.kind === 'ruecklage').map(goalRow)}
        <Row icon="plus" color="var(--c-finanzen)" title="Rücklage hinzufügen" onClick={() => setGoalSheet({ kind: 'ruecklage' })} />
      </Section>
      {(alloc.data ?? []).length > 0 && (
        <Section title="Deckung durch Konten" footer="Kontostand minus Summe der Töpfe, die diesem Konto zugeordnet sind.">
          {(alloc.data ?? []).map((a) => (
            <Row key={a.accountId} title={a.name} sub={`Kontostand ${formatMoney(a.balance)} · in Töpfen ${formatMoney(a.allocated)}`}
              right={<span className="num" style={{ color: a.free.minor < 0n ? 'var(--crit)' : undefined }}>{a.free.minor < 0n ? 'fehlen ' + formatMoney(negate(a.free)) : 'frei ' + formatMoney(a.free)}</span>} chevron={false} />
          ))}
        </Section>
      )}
      {list.some((g) => g.is_archived) && <Section title="Archiv">{list.filter((g) => g.is_archived).map(goalRow)}</Section>}
      {budgetSheet && <BudgetSheet budget={budgetSheet.budget} onClose={() => setBudgetSheet(null)} />}
      {goalSheet && <GoalSheet goal={goalSheet.goal} kind={goalSheet.kind} onClose={() => setGoalSheet(null)} />}
    </>
  );
}

function BudgetSheet({ budget, onClose }: { budget?: Budget; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const cats = useAsync(() => app.ledger.categories('ausgabe'), []);
  const [categoryId, setCategoryId] = useState(budget ? budget.category_id ?? '' : '');
  const [amount, setAmount] = useState(budget ? moneyInput(budget.limit) : '');
  const [warn, setWarn] = useState(String(budget?.warn_percent ?? 80));
  const [active, setActive] = useState(budget ? !!budget.is_active : true);
  const [err, setErr] = useState('');

  async function save() {
    const m = parseMoney(amount);
    if (!m) { setErr('Bitte einen Betrag eingeben, z. B. 300'); return; }
    const input = { categoryId: categoryId || null, amount: m, warnPercent: Number(warn) };
    try {
      if (budget) await app.planning.updateBudget(budget.id, { ...input, active }, budget.version);
      else await app.planning.createBudget(input);
      refresh(); toast('Budget gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Sheet label={budget ? 'Budget bearbeiten' : 'Neues Budget'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="bc">Kategorie</label>
          <select id="bc" className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Gesamtbudget (alle Ausgaben)</option>
            {(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <div className="field"><label htmlFor="ba">Betrag pro Monat in €</label><input id="ba" className="input" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="bw">Warnen ab (% verbraucht)</label><input id="bw" className="input" inputMode="numeric" value={warn} onChange={(e) => setWarn(e.target.value.replace(/\D/g, ''))} /></div>
        {budget && (
          <label className="row" style={{ padding: '4px 0' }}>
            <input type="checkbox" className="toggle" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span className="grow">Aktiv (Hinweise bei Überschreitung)</span>
          </label>
        )}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!amount.trim()}>Speichern</button>
      </form>
      {budget && <button className="btn danger" onClick={async () => { await app.planning.deleteBudget(budget.id); refresh(); toast('Budget gelöscht (Papierkorb)'); onClose(); }}><Icon name="trash" size={18} /> Löschen</button>}
    </Sheet>
  );
}

function GoalSheet({ goal, kind, onClose, onDeleted }: { goal?: Goal; kind?: GoalKind; onClose: () => void; onDeleted?: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const k: GoalKind = goal?.kind ?? kind ?? 'sparziel';
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? moneyInput(goal.target) : '');
  const [date, setDate] = useState(goal?.target_date ?? '');
  const [monthly, setMonthly] = useState(goal?.monthly ? moneyInput(goal.monthly) : '');
  const [accountId, setAccountId] = useState(goal?.account_id ?? '');
  const [archived, setArchived] = useState(!!goal?.is_archived);
  const [err, setErr] = useState('');

  async function save() {
    const t = parseMoney(target);
    if (!t) { setErr('Bitte einen Zielbetrag eingeben'); return; }
    const mo = monthly.trim() ? parseMoney(monthly) : null;
    if (monthly.trim() && !mo) { setErr('Monatsrate ungültig'); return; }
    const input = { name, kind: k, target: t, targetDate: date || null, monthly: mo, accountId: accountId || null };
    try {
      if (goal) await app.planning.updateGoal(goal.id, { ...input, archived }, goal.version);
      else await app.planning.createGoal(input);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Sheet label={goal ? `${GOAL_KIND_LABEL[k]} bearbeiten` : `Neue ${GOAL_KIND_LABEL[k] === 'Sparziel' ? 'Sparziel' : 'Rücklage'}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="gn">Name</label><input id="gn" className="input" placeholder={k === 'sparziel' ? 'z. B. Urlaub, Notgroschen' : 'z. B. Kfz-Versicherung, Reparaturen'} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="gt">Zielbetrag in €</label><input id="gt" className="input" inputMode="decimal" placeholder="0,00" value={target} onChange={(e) => setTarget(e.target.value)} /></div>
        <div className="field"><label htmlFor="gd">{k === 'ruecklage' ? 'Fällig am (optional)' : 'Zieldatum (optional)'}</label><input id="gd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="gm">Geplante Monatsrate in € (optional)</label><input id="gm" className="input" inputMode="decimal" placeholder="0,00" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></div>
        <div className="field"><label htmlFor="gk">Liegt auf Konto (optional)</label>
          <select id="gk" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Keinem Konto zugeordnet</option>
            {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></div>
        {goal && (
          <label className="row" style={{ padding: '4px 0' }}>
            <input type="checkbox" className="toggle" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            <span className="grow">Archiviert</span>
          </label>
        )}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim() || !target.trim()}>Speichern</button>
      </form>
      {goal && <button className="btn danger" onClick={async () => { await app.planning.deleteGoal(goal.id); refresh(); toast('Gelöscht (Papierkorb)'); (onDeleted ?? onClose)(); }}><Icon name="trash" size={18} /> Löschen</button>}
    </Sheet>
  );
}

function GoalView({ goal, onBack, onEdit, sheet }: { goal: Goal; onBack: () => void; onEdit: () => void; sheet: ReactNode }) {
  const { app, tick, refresh, toast } = useApp();
  const entries = useAsync(() => app.planning.goalEntries(goal.id), [tick, goal.id]);
  const [entry, setEntry] = useState<'ein' | 'aus' | null>(null);
  const [selected, setSelected] = useState<GoalEntry | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(localToday());
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const p = goal.progress;

  async function book() {
    const m = parseMoney(amount);
    if (!m) { setErr('Bitte einen Betrag eingeben'); return; }
    try {
      await app.planning.addGoalEntry(goal.id, date, entry === 'aus' ? negate(m) : m, notes);
      refresh(); toast(entry === 'aus' ? 'Entnahme eingetragen' : 'Einzahlung eingetragen');
      setEntry(null); setAmount(''); setNotes(''); setErr('');
    } catch (e) { setErr((e as Error).message); }
  }

  const statusText: Record<typeof p.status, string> = {
    'erreicht': 'Ziel erreicht.',
    'im-plan': p.neededMonthly ? `Noch ${formatMoney(p.remaining)} in ${p.monthsLeft} Monat${p.monthsLeft === 1 ? '' : 'en'}: ${formatMoney(p.neededMonthly)} pro Monat.` : '',
    'hinter-plan': `Deine Rate von ${goal.monthly ? formatMoney(goal.monthly) : ''} reicht nicht. Nötig: ${p.neededMonthly ? formatMoney(p.neededMonthly) : ''} pro Monat.`,
    'ohne-termin': `Noch ${formatMoney(p.remaining)}.${p.reachMonths ? ` Mit deiner Rate in etwa ${p.reachMonths} Monat${p.reachMonths === 1 ? '' : 'en'} erreicht (Prognose).` : ''}`,
    'termin-vorbei': `Der Termin ist vorbei. Es fehlen ${formatMoney(p.remaining)}.`,
  };

  return (
    <>
      <TopBar title={goal.name} large={false} onBack={onBack} backLabel="Planung" right={<button className="iconbtn" onClick={onEdit}>Bearbeiten</button>} />
      <div className="tile breit" style={{ minHeight: 0 }}>
        <span className="small muted">{GOAL_KIND_LABEL[goal.kind]}{goal.target_date ? ` · bis ${fmtDate(goal.target_date)}` : ''}{goal.account_name ? ` · auf ${goal.account_name}` : ''}</span>
        <b style={{ fontSize: 28, fontVariantNumeric: 'tabular-nums' }} aria-label="Stand">{formatMoney(goal.saved)}</b>
        <Progress percent={p.percent} color={p.status === 'erreicht' ? 'var(--ok)' : 'var(--accent)'} label={`${p.percent} % von ${formatMoney(goal.target)}`} />
        <span className="small muted">{p.percent} % von {formatMoney(goal.target)}</span>
        <span className="small">{statusText[p.status]}</span>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn" onClick={() => setEntry('ein')}><Icon name="plus" size={18} /> Einzahlen</button>
        <button className="btn secondary" onClick={() => setEntry('aus')} disabled={goal.saved.minor <= 0n}>Entnehmen</button>
      </div>
      <Section title="Verlauf">
        {entries.data && entries.data.length === 0 && <div className="row muted">Noch keine Einzahlungen.</div>}
        {(entries.data ?? []).map((e) => (
          <Row key={e.id} title={e.notes || (e.amount.minor > 0n ? 'Einzahlung' : 'Entnahme')} sub={fmtDate(e.entry_date)} right={<Amount value={e.amount} />} chevron={false}
            onClick={() => setSelected(e)} />
        ))}
      </Section>
      {selected && (
        <Sheet label="Eintrag" onClose={() => setSelected(null)}>
          <p>{selected.amount.minor > 0n ? 'Einzahlung' : 'Entnahme'} vom {fmtDate(selected.entry_date)}: <Amount value={selected.amount} />{selected.notes ? ` · ${selected.notes}` : ''}</p>
          <button className="btn danger" onClick={async () => { try { await app.planning.deleteGoalEntry(selected.id); refresh(); toast('Eintrag gelöscht (Papierkorb)'); setSelected(null); } catch (x) { toast((x as Error).message); } }}><Icon name="trash" size={18} /> Eintrag löschen</button>
        </Sheet>
      )}
      {entry && (
        <Sheet label={entry === 'ein' ? 'Einzahlung' : 'Entnahme'} onClose={() => setEntry(null)}>
          <form onSubmit={(e) => { e.preventDefault(); void book(); }}>
            <div className="field"><label htmlFor="ea">Betrag in €</label><input id="ea" className="input" inputMode="decimal" autoFocus placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="field"><label htmlFor="ed">Datum</label><input id="ed" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="field"><label htmlFor="en">Notiz (optional)</label><input id="en" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            {err && <div className="error" role="alert">{err}</div>}
            <button className="btn" disabled={!amount.trim()}>Eintragen</button>
          </form>
        </Sheet>
      )}
      {sheet}
    </>
  );
}

