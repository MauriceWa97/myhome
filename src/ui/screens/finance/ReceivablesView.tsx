import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, parseEuroInput, sum, type Money } from '../../../core/money';
import type { Receivable, ReceivableDirection } from '../../../modules/planning/planning';
import { moneyInput } from './forms';

function parsePos(s: string): Money | null {
  try { const m = parseEuroInput(s); return m.minor > 0n ? m : null; } catch { return null; }
}

/** Forderungen/Auslagen (jemand schuldet mir Geld) und private Schulden. */
export function ReceivablesView({ onBack }: { onBack: () => void }) {
  const { app, tick } = useApp();
  const today = localToday();
  const list = useAsync(() => app.planning.receivables(today, { includeSettled: true }), [tick]);
  const [edit, setEdit] = useState<{ rec?: Receivable; direction?: ReceivableDirection } | null>(null);
  const [pay, setPay] = useState<Receivable | null>(null);
  const all = list.data ?? [];
  const open = all.filter((r) => !r.settled_date);
  const claims = open.filter((r) => r.direction === 'forderung');
  const debts = open.filter((r) => r.direction === 'schuld');

  const row = (r: Receivable) => (
    <Row key={r.id} icon={r.direction === 'forderung' ? 'plus' : 'finanzen'} color={r.direction === 'forderung' ? 'var(--ok)' : 'var(--crit)'}
      title={<>{r.counterparty}{r.overdue && <span className="badge warn" style={{ marginLeft: 6 }}>fällig</span>}{r.settled_date && <span className="badge ok" style={{ marginLeft: 6 }}>erledigt</span>}</>}
      sub={[r.reason, fmtDate(r.entry_date), r.due_date && !r.settled_date ? `fällig ${fmtDate(r.due_date)}` : null, r.paid.minor > 0n && !r.settled_date ? `${formatMoney(r.paid)} bezahlt` : null, r.settled_date ? `erledigt ${fmtDate(r.settled_date)}` : null].filter(Boolean).join(' · ')}
      right={<span className="num">{formatMoney(r.settled_date ? r.amount : r.open)}</span>}
      onClick={() => (r.settled_date ? setEdit({ rec: r }) : setPay(r))} />
  );

  return (
    <>
      <TopBar title="Forderungen" large={false} onBack={onBack} backLabel="Planung" />
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn" onClick={() => setEdit({ direction: 'forderung' })}><Icon name="plus" size={18} /> Jemand schuldet mir</button>
        <button className="btn secondary" onClick={() => setEdit({ direction: 'schuld' })}>Ich schulde</button>
      </div>
      {list.data && all.length === 0 && <p className="muted">Für Auslagen (z. B. Konzertkarten für Freunde), Erstattungen (Krankenkasse, Arbeitgeber) oder geliehenes Geld.</p>}
      {claims.length > 0 && <Section title={`Bekomme ich (${formatMoney(sum(claims.map((r) => r.open)))})`}>{claims.map(row)}</Section>}
      {debts.length > 0 && <Section title={`Schulde ich (${formatMoney(sum(debts.map((r) => r.open)))})`}>{debts.map(row)}</Section>}
      {all.some((r) => r.settled_date) && <Section title="Erledigt">{all.filter((r) => r.settled_date).slice(0, 30).map(row)}</Section>}
      <p className="footnote">Offene Beträge zählen im Vermögen mit. Antippen, um eine Zahlung einzutragen.</p>
      {edit && <ReceivableSheet rec={edit.rec} direction={edit.direction} onClose={() => setEdit(null)} />}
      {pay && <PaySheet rec={pay} onClose={() => setPay(null)} onEdit={() => { setEdit({ rec: pay }); setPay(null); }} />}
    </>
  );
}

function ReceivableSheet({ rec, direction, onClose }: { rec?: Receivable; direction?: ReceivableDirection; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const dir: ReceivableDirection = rec?.direction ?? direction ?? 'forderung';
  const [who, setWho] = useState(rec?.counterparty ?? '');
  const [amount, setAmount] = useState(rec ? moneyInput(rec.amount) : '');
  const [reason, setReason] = useState(rec?.reason ?? '');
  const [date, setDate] = useState(rec?.entry_date ?? localToday());
  const [due, setDue] = useState(rec?.due_date ?? '');
  const [err, setErr] = useState('');

  async function save() {
    const m = parsePos(amount);
    if (!m) { setErr('Bitte einen Betrag eingeben'); return; }
    const input = { direction: dir, counterparty: who, amount: m, reason, entryDate: date, dueDate: due || null };
    try {
      if (rec) await app.planning.updateReceivable(rec.id, input, rec.version);
      else await app.planning.createReceivable(input);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Sheet label={dir === 'forderung' ? 'Jemand schuldet mir' : 'Ich schulde'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="rw">{dir === 'forderung' ? 'Wer?' : 'Wem?'}</label><input id="rw" className="input" placeholder="z. B. Name, Krankenkasse, Arbeitgeber" value={who} onChange={(e) => setWho(e.target.value)} /></div>
        <div className="field"><label htmlFor="rb">Betrag in €</label><input id="rb" className="input" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="rg">Wofür? (optional)</label><input id="rg" className="input" placeholder="z. B. Konzertkarten, Arztrechnung" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="rd">Datum</label><input id="rd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="rf">Fällig bis (optional)</label><input id="rf" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
        </div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!who.trim() || !amount.trim()}>Speichern</button>
      </form>
      {rec && <button className="btn danger" onClick={async () => { await app.planning.deleteReceivable(rec.id); refresh(); toast('Gelöscht (Papierkorb)'); onClose(); }}><Icon name="trash" size={18} /> Löschen</button>}
    </Sheet>
  );
}

function PaySheet({ rec, onClose, onEdit }: { rec: Receivable; onClose: () => void; onEdit: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const [amount, setAmount] = useState(moneyInput(rec.open));
  const [date, setDate] = useState(localToday());
  const [accountId, setAccountId] = useState('');
  const [err, setErr] = useState('');

  async function save() {
    const m = parsePos(amount);
    if (!m) { setErr('Bitte einen Betrag eingeben'); return; }
    try {
      const r = await app.planning.payReceivable(rec.id, m, date, accountId || null);
      refresh(); toast(r.settled ? 'Erledigt' : 'Teilzahlung eingetragen'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Sheet label={rec.direction === 'forderung' ? 'Zahlung erhalten' : 'Zahlung geleistet'} onClose={onClose}>
      <p className="small muted">{rec.counterparty}{rec.reason ? ` · ${rec.reason}` : ''} · offen {formatMoney(rec.open)} von {formatMoney(rec.amount)}</p>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="pa">Betrag in €</label><input id="pa" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="pd">Datum</label><input id="pd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="pk">Im Haushaltsbuch buchen</label>
          <select id="pk" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Nicht buchen (z. B. schon per Import erfasst)</option>
            {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{rec.direction === 'forderung' ? 'Eingang auf ' : 'Zahlung von '}{a.name}</option>)}
          </select></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!amount.trim()}>{rec.direction === 'forderung' ? 'Zahlung erhalten' : 'Zahlung eintragen'}</button>
      </form>
      <button className="btn secondary" onClick={onEdit}>Bearbeiten</button>
    </Sheet>
  );
}
