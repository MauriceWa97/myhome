import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, parseEuroInput, type Money } from '../../../core/money';
import { REPEAT_UNIT_LABEL, type RepeatUnit } from '../../../core/tasks';
import type { Item } from '../../../modules/inventory/inventory';
import {
  COVERAGE_LABEL, LOG_KIND_LABEL, LOG_STATUS_LABEL, PLAN_SUGGESTIONS,
  type Coverage, type LogEntry, type LogKind, type LogStatus, type Plan,
} from '../../../modules/maintenance/maintenance';
import { moneyInput } from '../finance/forms';
import { Attachments } from '../documents/parts';

function parseAmount(s: string): Money | null | 'fehler' {
  if (!s.trim()) return null;
  try { const m = parseEuroInput(s); return m.minor < 0n ? 'fehler' : m; } catch { return 'fehler'; }
}
const plus = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

let pending: { kind: 'plan' | 'log'; id: string } | null = null;
export function openPlanNext(id: string) { pending = { kind: 'plan', id }; }
export function openLogNext(id: string) { pending = { kind: 'log', id }; }

function dueText(p: Plan): string {
  if (!p.active) return 'pausiert';
  if (p.overdue) return `überfällig seit ${fmtDate(p.next_due)}`;
  if (p.dueIn === 0) return 'heute fällig';
  return `fällig ${fmtDate(p.next_due)}`;
}
const planTitle = (p: Plan, withItem: boolean) => `${p.title}${withItem && p.itemName && !p.title.includes(p.itemName) ? ` (${p.itemName})` : ''}`;
function logSub(l: LogEntry, withItem: boolean): string {
  return [fmtDate(l.date), withItem ? l.itemName : null, l.kind !== 'wartung' ? LOG_STATUS_LABEL[l.status] : null, l.coverage !== 'keine' ? COVERAGE_LABEL[l.coverage] : null, l.provider].filter(Boolean).join(' · ');
}

/** Wartung & Reparaturen (Modul 25). */
export function MaintenanceScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const year = today.slice(0, 4);
  const plans = useAsync(() => app.maintenance.plans(today, { includePaused: true }), [tick]);
  const open = useAsync(() => app.maintenance.logs(today, { open: true }), [tick]);
  const recent = useAsync(() => app.maintenance.logs(today), [tick]);
  const cost = useAsync(() => app.maintenance.costs({ year }), [tick]);
  const [sheet, setSheet] = useState<{ kind: 'plan' | 'log'; id?: string; create?: boolean } | null>(() => { const p = pending; pending = null; return p; });
  const [all, setAll] = useState(false);
  const history = (recent.data ?? []).filter((l) => !l.open);
  return (
    <>
      <TopBar title="Wartung & Reparaturen" onBack={pop} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={() => setSheet({ kind: 'plan', create: true })}>Wartungsplan anlegen</button>
        <button type="button" className="chip" onClick={() => setSheet({ kind: 'log', create: true })}>Reparatur oder Reklamation</button>
      </div>
      {plans.data && plans.data.length === 0 && (recent.data?.length ?? 0) === 0 && <p className="muted">Lege wiederkehrende Wartungen an, z. B. „Trommelreinigung alle 30 Tage“. Die nächste Wartung erscheint als Aufgabe und im Kalender; abhaken geht hier oder in „Aufgaben“.</p>}
      {(plans.data?.length ?? 0) > 0 && (
        <Section title="Wartungen">
          {plans.data!.map((p) => <Row key={p.id} icon="check" title={planTitle(p, true)} sub={<span style={{ color: p.overdue ? 'var(--warn)' : undefined }}>{dueText(p)} · {p.rhythm}</span>} onClick={() => setSheet({ kind: 'plan', id: p.id })} />)}
        </Section>
      )}
      {(open.data?.length ?? 0) > 0 && (
        <Section title="Offene Reparaturen & Reklamationen">
          {open.data!.map((l) => <Row key={l.id} icon="alert" title={l.title} sub={`${logSub(l, true)} · ${l.openDays === 0 ? 'seit heute' : l.openDays === 1 ? 'seit gestern' : `seit ${l.openDays} Tagen`}`} onClick={() => setSheet({ kind: 'log', id: l.id })} />)}
        </Section>
      )}
      {history.length > 0 && (
        <Section title="Verlauf" footer={cost.data && cost.data.minor > 0n ? `Kosten ${year}: ${formatMoney(cost.data)}` : undefined}>
          {(all ? history : history.slice(0, 10)).map((l) => <Row key={l.id} icon={l.kind === 'wartung' ? 'check' : 'edit'} title={`${LOG_KIND_LABEL[l.kind]}: ${l.title}`} sub={logSub(l, true)} right={l.cost ? <span className="num">{formatMoney(l.cost)}</span> : undefined} onClick={() => setSheet({ kind: 'log', id: l.id })} />)}
          {!all && history.length > 10 && <Row title={`Alle ${history.length} anzeigen`} onClick={() => setAll(true)} chevron={false} />}
        </Section>
      )}
      <SheetSwitch sheet={sheet} onClose={() => setSheet(null)} />
    </>
  );
}

function SheetSwitch({ sheet, item, onClose }: { sheet: { kind: 'plan' | 'log'; id?: string; create?: boolean; logKind?: LogKind } | null; item?: Item; onClose: () => void }) {
  if (!sheet) return null;
  if (sheet.kind === 'plan') return sheet.id ? <PlanView id={sheet.id} onClose={onClose} /> : <PlanSheet item={item} onClose={onClose} />;
  return sheet.id ? <LogView id={sheet.id} onClose={onClose} /> : <LogSheet item={item} kind={sheet.logKind} onClose={onClose} />;
}

/** Abschnitt in der Gegenstandsansicht. */
export function ItemMaintenance({ item }: { item: Item }) {
  const { app, tick } = useApp();
  const today = localToday();
  const plans = useAsync(() => app.maintenance.plans(today, { itemId: item.id, includePaused: true }), [tick, item.id]);
  const logs = useAsync(() => app.maintenance.logs(today, { itemId: item.id }), [tick, item.id]);
  const cost = useAsync(() => app.maintenance.costs({ itemId: item.id }), [tick, item.id]);
  const [sheet, setSheet] = useState<{ kind: 'plan' | 'log'; id?: string; logKind?: LogKind } | null>(null);
  const gone = item.status === 'verkauft' || item.status === 'entsorgt';
  return (
    <Section title="Wartung & Reparaturen" footer={cost.data && cost.data.minor > 0n ? `Kosten bisher: ${formatMoney(cost.data)}` : undefined}>
      {(plans.data ?? []).map((p) => <Row key={p.id} icon="check" title={p.title} sub={<span style={{ color: p.overdue ? 'var(--warn)' : undefined }}>{dueText(p)} · {p.rhythm}</span>} onClick={() => setSheet({ kind: 'plan', id: p.id })} />)}
      {(logs.data ?? []).slice(0, 5).map((l) => <Row key={l.id} icon={l.kind === 'wartung' ? 'check' : 'edit'} title={`${LOG_KIND_LABEL[l.kind]}: ${l.title}`} sub={logSub(l, false)} right={l.cost ? <span className="num">{formatMoney(l.cost)}</span> : undefined} onClick={() => setSheet({ kind: 'log', id: l.id })} />)}
      {!gone && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="chip" onClick={() => setSheet({ kind: 'plan' })}>Wartungsplan</button>
          <button type="button" className="chip" onClick={() => setSheet({ kind: 'log', logKind: 'reparatur' })}>Reparatur</button>
          <button type="button" className="chip" onClick={() => setSheet({ kind: 'log', logKind: 'reklamation' })}>Reklamation</button>
        </div>
      )}
      <SheetSwitch sheet={sheet} item={item} onClose={() => setSheet(null)} />
    </Section>
  );
}

function ItemSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { app, tick } = useApp();
  const items = useAsync(() => app.inventory.items(), [tick]);
  return (
    <div className="field"><label htmlFor="mi">Gegenstand</label>
      <select id="mi" className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Wohnung allgemein</option>
        {(items.data ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}{i.room_name ? ` (${i.room_name})` : ''}</option>)}
      </select></div>
  );
}

function AccountSelect({ value, onChange, label = 'Im Haushaltsbuch buchen' }: { value: string; onChange: (v: string) => void; label?: string }) {
  const { app } = useApp();
  const on = app.registry.isEnabled('finance.ledger');
  const accounts = useAsync(() => (on ? app.ledger.accounts() : Promise.resolve([])), []);
  if (!on || (accounts.data?.length ?? 0) === 0) return null;
  return (
    <div className="field"><label htmlFor="ma">{label}</label>
      <select id="ma" className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Nicht buchen</option>
        {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>Ausgabe von {a.name}</option>)}
      </select></div>
  );
}

function PlanSheet({ plan, item, onClose }: { plan?: Plan; item?: Item; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [itemId, setItemId] = useState(plan?.item_id ?? item?.id ?? '');
  const [title, setTitle] = useState(plan?.title ?? '');
  const [every, setEvery] = useState(String(plan?.every ?? 1));
  const [unit, setUnit] = useState<RepeatUnit>(plan?.unit ?? 'monate');
  const [basis, setBasis] = useState<'erledigt' | 'faellig'>(plan?.basis ?? 'erledigt');
  const [due, setDue] = useState(plan?.next_due ?? plus(1));
  const [instructions, setInstructions] = useState(plan?.instructions ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const input = { itemId: itemId || null, title, every: Number(every), unit, basis, firstDue: due, instructions };
    try {
      if (plan) await app.maintenance.updatePlan(plan.id, input, plan.version); else await app.maintenance.createPlan(input);
      refresh(); toast(plan ? 'Gespeichert' : 'Wartungsplan angelegt'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={plan ? 'Wartungsplan bearbeiten' : 'Neuer Wartungsplan'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {!plan && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }} aria-label="Vorschläge">
            {PLAN_SUGGESTIONS.map((s) => <button key={s.title} type="button" className="chip" onClick={() => { setTitle(s.title); setEvery(String(s.every)); setUnit(s.unit); if (s.hint && !instructions) setInstructions(s.hint); }}>{s.title}</button>)}
          </div>
        )}
        {!item && <ItemSelect value={itemId} onChange={setItemId} />}
        <div className="field"><label htmlFor="pt">Was ist zu tun?</label><input id="pt" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="pe">Alle</label><input id="pe" className="input" inputMode="numeric" value={every} onChange={(e) => setEvery(e.target.value)} /></div>
          <div className="field" style={{ flex: 2 }}><label htmlFor="pu">Einheit</label>
            <select id="pu" className="input" value={unit} onChange={(e) => setUnit(e.target.value as RepeatUnit)}>
              {Object.entries(REPEAT_UNIT_LABEL).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}
            </select></div>
        </div>
        <div className="field"><label htmlFor="pb">Nächster Termin danach</label>
          <select id="pb" className="input" value={basis} onChange={(e) => setBasis(e.target.value as 'erledigt' | 'faellig')}>
            <option value="erledigt">ab dem Tag der Erledigung</option>
            <option value="faellig">fester Rhythmus ab Fälligkeit</option>
          </select></div>
        <div className="field"><label htmlFor="pd">{plan ? 'Nächste Fälligkeit' : 'Erste Fälligkeit'}</label><input id="pd" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
        <div className="field"><label htmlFor="pi">Anleitung (kurz)</label><textarea id="pi" className="input" rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></div>
        <p className="small muted">Die nächste Wartung erscheint als Aufgabe und im Kalender.</p>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!title.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

function PlanView({ id, onClose }: { id: string; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const q = useAsync(() => app.maintenance.plan(id, today), [tick, id]);
  const history = useAsync(() => app.maintenance.logs(today, { planId: id }), [tick, id]);
  const [mode, setMode] = useState<'view' | 'edit' | 'done' | 'delete'>('view');
  const [date, setDate] = useState(today);
  const [cost, setCost] = useState('');
  const [provider, setProvider] = useState('');
  const [note, setNote] = useState('');
  const [account, setAccount] = useState('');
  const [err, setErr] = useState('');
  const p = q.data;
  if (q.error) return <Sheet label="Nicht gefunden" onClose={onClose}><p className="muted">Der Wartungsplan wurde gelöscht.</p></Sheet>;
  if (!p) return null;
  if (mode === 'edit') return <PlanSheet plan={p} onClose={onClose} />;
  async function done() {
    const c = parseAmount(cost);
    if (c === 'fehler') { setErr('Kosten bitte als Euro-Betrag eingeben'); return; }
    try { await app.maintenance.completePlan(id, { date, cost: c, provider, note, accountId: account || null }); refresh(); toast('Erledigt, nächster Termin geplant'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={planTitle(p, true)} onClose={onClose}>
      <div className="card">
        <div style={{ fontSize: 18, fontWeight: 600, color: p.overdue ? 'var(--warn)' : undefined }} data-testid="wartung-faellig">{dueText(p)}</div>
        <div className="small muted">{p.rhythm}{p.last_done ? ` · zuletzt ${fmtDate(p.last_done)}` : ''}</div>
        {p.instructions && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{p.instructions}</p>}
      </div>
      {mode === 'done' ? (
        <form onSubmit={(e) => { e.preventDefault(); void done(); }}>
          <div className="field"><label htmlFor="dd">Erledigt am</label><input id="dd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="dc">Kosten in € (optional)</label><input id="dc" className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="dp">Firma (optional)</label><input id="dp" className="input" value={provider} onChange={(e) => setProvider(e.target.value)} /></div>
          </div>
          {cost.trim() && <AccountSelect value={account} onChange={setAccount} />}
          <div className="field"><label htmlFor="dn">Notiz</label><input id="dn" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
          {err && <div className="error" role="alert">{err}</div>}
          <button className="btn">Als erledigt speichern</button>
        </form>
      ) : (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {p.active ? <button type="button" className="chip on" onClick={() => setMode('done')}>Erledigt</button> : null}
          <button type="button" className="chip" onClick={() => setMode('edit')}>Bearbeiten</button>
          {p.active
            ? <button type="button" className="chip" onClick={async () => { await app.maintenance.pausePlan(id); refresh(); toast('Pausiert'); }}>Pausieren</button>
            : <button type="button" className="chip" onClick={async () => { await app.maintenance.resumePlan(id, today); refresh(); toast('Wieder aktiv, heute fällig'); }}>Fortsetzen</button>}
        </div>
      )}
      <Section title={`Verlauf${history.data?.length ? ` (${history.data.length})` : ''}`}>
        {(history.data ?? []).map((l) => <Row key={l.id} title={fmtDate(l.date)} sub={[l.provider, l.notes].filter(Boolean).join(' · ') || undefined} right={l.cost ? <span className="num">{formatMoney(l.cost)}</span> : undefined} chevron={false} />)}
        {history.data?.length === 0 && <Row title={<span className="muted">Noch nicht erledigt</span>} chevron={false} />}
      </Section>
      {mode === 'delete'
        ? <button className="btn danger" onClick={async () => { await app.maintenance.deletePlan(id); refresh(); toast('Gelöscht (Papierkorb)'); onClose(); }}>Wirklich löschen</button>
        : <button className="btn secondary" onClick={() => setMode('delete')}><Icon name="trash" size={18} /> Plan löschen</button>}
    </Sheet>
  );
}

function CoverageHint({ itemId }: { itemId: string }) {
  const { app, tick } = useApp();
  const today = localToday();
  const on = app.registry.isEnabled('home.warranty');
  const data = useAsync(() => (on && itemId ? app.warranty.forItem(itemId, today) : Promise.resolve(null)), [tick, itemId]);
  if (!data.data) return null;
  const s = data.data.statutory.find((x) => x.state !== 'abgelaufen' && x.state !== 'beginnt');
  const g = data.data.guarantees.find((x) => x.state !== 'abgelaufen' && x.state !== 'beginnt');
  if (!s && !g) return null;
  return (
    <p className="small" style={{ color: 'var(--ok)' }}>
      {s && <>Gewährleistung läuft bis {fmtDate(s.end)}{s.seller ? ` (Verkäufer: ${s.seller})` : ''}{s.reversalActive ? '; Beweislastumkehr gilt noch' : ''}. </>}
      {g && <>Garantie läuft bis {fmtDate(g.end)}{g.provider ? ` (${g.provider})` : ''}.</>}
    </p>
  );
}

function LogSheet({ log, item, kind: initialKind, onClose }: { log?: LogEntry; item?: Item; kind?: LogKind; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const [itemId, setItemId] = useState(log?.item_id ?? item?.id ?? '');
  const [kind, setKind] = useState<LogKind>(log?.kind ?? initialKind ?? 'reparatur');
  const [title, setTitle] = useState(log?.title ?? '');
  const [date, setDate] = useState(log?.date ?? today);
  const [provider, setProvider] = useState(log?.provider ?? '');
  const [coverage, setCoverage] = useState<Coverage>(log?.coverage ?? 'keine');
  const [status, setStatus] = useState<LogStatus>(log?.status ?? (kind === 'wartung' ? 'erledigt' : 'offen'));
  const [cost, setCost] = useState(log?.cost ? moneyInput(log.cost) : '');
  const [account, setAccount] = useState('');
  const [description, setDescription] = useState(log?.description ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const c = parseAmount(cost);
    if (c === 'fehler') { setErr('Kosten bitte als Euro-Betrag eingeben'); return; }
    const input = { itemId: itemId || null, kind, title, date, provider, coverage, status: kind === 'wartung' ? 'erledigt' as const : status, cost: c, description, resolvedOn: log?.resolved_on ?? (status === 'erledigt' || status === 'abgelehnt' ? today : null) };
    try {
      if (log) await app.maintenance.updateLog(log.id, input, log.version); else await app.maintenance.addLog(input, account || null);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={log ? 'Eintrag bearbeiten' : 'Reparatur oder Reklamation'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="row" style={{ gap: 8 }} role="group" aria-label="Art">
          {(['reparatur', 'reklamation', 'wartung'] as LogKind[]).map((k) => <button key={k} type="button" className={`chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); if (k === 'wartung') setStatus('erledigt'); }}>{LOG_KIND_LABEL[k]}</button>)}
        </div>
        {!item && <ItemSelect value={itemId} onChange={setItemId} />}
        {itemId && kind !== 'wartung' && <CoverageHint itemId={itemId} />}
        <div className="field"><label htmlFor="lt">Worum geht es?</label><input id="lt" className="input" placeholder="z. B. Pumpe defekt, Tür schließt nicht" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ld">{kind === 'wartung' ? 'Datum' : 'Gemeldet am'}</label><input id="ld" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="lp">{kind === 'reklamation' ? 'Bei wem?' : 'Firma'}</label><input id="lp" className="input" value={provider} onChange={(e) => setProvider(e.target.value)} /></div>
        </div>
        {kind !== 'wartung' && (
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="lc">Abwicklung</label>
              <select id="lc" className="input" value={coverage} onChange={(e) => setCoverage(e.target.value as Coverage)}>
                {Object.entries(COVERAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="ls">Stand</label>
              <select id="ls" className="input" value={status} onChange={(e) => setStatus(e.target.value as LogStatus)}>
                {Object.entries(LOG_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></div>
          </div>
        )}
        <div className="field"><label htmlFor="lk">Kosten in € (optional)</label><input id="lk" className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
        {!log && cost.trim() && <AccountSelect value={account} onChange={setAccount} />}
        <div className="field"><label htmlFor="lb">Beschreibung</label><textarea id="lb" className="input" rows={3} placeholder="Was ist passiert, was wurde vereinbart?" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!title.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

function LogView({ id, onClose }: { id: string; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const q = useAsync(() => app.maintenance.log(id, today), [tick, id]);
  const [mode, setMode] = useState<'view' | 'edit' | 'book' | 'delete'>('view');
  const [account, setAccount] = useState('');
  const l = q.data;
  if (q.error) return <Sheet label="Nicht gefunden" onClose={onClose}><p className="muted">Der Eintrag wurde gelöscht.</p></Sheet>;
  if (!l) return null;
  if (mode === 'edit') return <LogSheet log={l} onClose={onClose} />;
  const act = async (f: () => Promise<unknown>, msg: string) => { try { await f(); refresh(); toast(msg); } catch (e) { toast((e as Error).message); } };
  return (
    <Sheet label={`${LOG_KIND_LABEL[l.kind]}: ${l.title}`} onClose={onClose}>
      <div className="card">
        <div className="small muted">{l.itemName ?? 'Wohnung allgemein'}</div>
        <div style={{ fontSize: 18, fontWeight: 600 }} data-testid="eintrag-stand">{l.kind === 'wartung' ? 'erledigt' : LOG_STATUS_LABEL[l.status]}</div>
        <div className="small muted">{[l.kind === 'wartung' ? fmtDate(l.date) : `gemeldet ${fmtDate(l.date)}`, l.resolved_on && l.kind !== 'wartung' ? `abgeschlossen ${fmtDate(l.resolved_on)}` : null, l.open && l.openDays > 0 ? `seit ${l.openDays} ${l.openDays === 1 ? 'Tag' : 'Tagen'} offen` : null].filter(Boolean).join(' · ')}</div>
      </div>
      {l.open && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {l.status === 'offen' && <button type="button" className="chip" onClick={() => act(() => app.maintenance.setStatus(l.id, 'in-bearbeitung', today), 'In Bearbeitung')}>In Bearbeitung</button>}
          <button type="button" className="chip on" onClick={() => act(() => app.maintenance.setStatus(l.id, 'erledigt', today), 'Erledigt')}>Erledigt</button>
          <button type="button" className="chip" onClick={() => act(() => app.maintenance.setStatus(l.id, 'abgelehnt', today), 'Als abgelehnt markiert')}>Abgelehnt</button>
        </div>
      )}
      <Section title="Angaben">
        {l.coverage !== 'keine' && <Row title="Abwicklung" right={COVERAGE_LABEL[l.coverage]} chevron={false} />}
        {l.provider && <Row title="Firma" right={l.provider} chevron={false} />}
        {l.cost && <Row title="Kosten" right={<span className="num">{formatMoney(l.cost)}</span>} sub={l.tx_id ? 'im Haushaltsbuch gebucht' : undefined} chevron={false} />}
        {l.description && <Row title="Beschreibung" sub={<span style={{ whiteSpace: 'pre-wrap' }}>{l.description}</span>} chevron={false} />}
        {l.notes && <Row title="Notiz" sub={l.notes} chevron={false} />}
      </Section>
      {l.cost && !l.tx_id && app.registry.isEnabled('finance.ledger') && (mode === 'book' ? (
        <form onSubmit={(e) => { e.preventDefault(); if (account) void act(() => app.maintenance.book(l.id, account), 'Im Haushaltsbuch gebucht').then(() => setMode('view')); }}>
          <AccountSelect value={account} onChange={setAccount} label="Konto" />
          <button className="btn" disabled={!account}>Buchen</button>
        </form>
      ) : <button className="btn secondary" onClick={() => setMode('book')}>Kosten im Haushaltsbuch buchen</button>)}
      <Attachments entityType="mnt_log" entityId={l.id} title="Rechnung, Fotos, Schriftverkehr" defaultCategory="rechnung" />
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="chip" onClick={() => setMode('edit')}>Bearbeiten</button>
        {mode === 'delete'
          ? <button type="button" className="chip" style={{ color: 'var(--crit)' }} onClick={async () => { await app.maintenance.deleteLog(l.id); refresh(); toast('Gelöscht (Papierkorb)'); onClose(); }}>Wirklich löschen</button>
          : <button type="button" className="chip" onClick={() => setMode('delete')}>Löschen</button>}
      </div>
    </Sheet>
  );
}
