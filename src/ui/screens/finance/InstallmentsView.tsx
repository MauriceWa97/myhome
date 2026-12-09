import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, parseEuroInput, type Money } from '../../../core/money';
import { INTERVAL_LABEL, type Interval } from '../../../modules/finance/recurrence';
import type { Installment } from '../../../modules/planning/planning';

function parsePos(s: string): Money | null {
  try { const m = parseEuroInput(s); return m.minor > 0n ? m : null; } catch { return null; }
}

/** Ratenpläne (Ratenkauf, Finanzierung, Ratenzahlung). */
export function InstallmentsView({ onBack }: { onBack: () => void }) {
  const { app, tick } = useApp();
  const today = localToday();
  const list = useAsync(() => app.planning.installments(today), [tick]);
  const [create, setCreate] = useState(false);
  const [open, setOpen] = useState<Installment | null>(null);
  const all = list.data ?? [];
  const running = all.filter((i) => !i.status.done && !i.is_archived);
  const done = all.filter((i) => i.status.done || i.is_archived);
  const rest = running.reduce((s, i) => s + i.status.remaining.minor, 0n);

  const row = (i: Installment) => (
    <button key={i.id} className="row cat-row" onClick={() => setOpen(i)}>
      <span className="grow">
        <div className="title">{i.name}{i.status.done && <span className="badge ok" style={{ marginLeft: 6 }}>abbezahlt</span>}</div>
        <div className="bar" aria-hidden="true"><span style={{ width: `${(i.status.paidCount * 100) / i.rate_count}%`, background: 'var(--c-finanzen)' }} /></div>
        <div className="sub">{i.status.paidCount} von {i.rate_count} Raten · {formatMoney(i.rate)} {INTERVAL_LABEL[i.interval]}{i.status.next ? ` · nächste ${fmtDate(i.status.next)}` : ''}</div>
      </span>
      <span className="num small">{i.status.done ? '' : `noch ${formatMoney(i.status.remaining)}`}</span>
    </button>
  );

  return (
    <>
      <TopBar title="Ratenpläne" large={false} onBack={onBack} backLabel="Planung" right={<button className="iconbtn" onClick={() => setCreate(true)}>+ Neu</button>} />
      {list.data && all.length === 0 && <p className="muted">Hier behältst du Ratenkäufe und Finanzierungen im Blick, z. B. „Waschmaschine, 12 × 49 €“. Auf Wunsch plant die App die Raten im Haushaltsbuch ein.</p>}
      {running.length > 0 && (
        <Section title="Laufend" footer={`Offene Raten gesamt: ${formatMoney({ minor: rest, currency: 'EUR' })}. Fällige Raten gelten laut Plan als bezahlt; die Restschuld zählt im Vermögen als Schuld.`}>
          {running.map(row)}
        </Section>
      )}
      {done.length > 0 && <Section title="Abgeschlossen">{done.map(row)}</Section>}
      {create && <InstallmentSheet onClose={() => setCreate(false)} />}
      {open && <InstallmentDetail inst={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function InstallmentSheet({ onClose }: { onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const cats = useAsync(() => app.ledger.categories('ausgabe'), []);
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [count, setCount] = useState('12');
  const [last, setLast] = useState('');
  const [interval, setInterval] = useState<Interval>('monatlich');
  const [first, setFirst] = useState(localToday());
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [err, setErr] = useState('');
  const r = parsePos(rate);
  const n = Number(count);
  const l = last.trim() ? parsePos(last) : null;
  const total = r && Number.isInteger(n) && n > 0 ? r.minor * BigInt(n - 1) + (l ?? r).minor : null;

  async function save() {
    if (!r) { setErr('Bitte die Rate eingeben, z. B. 49,90'); return; }
    if (last.trim() && !l) { setErr('Letzte Rate ungültig'); return; }
    try {
      await app.planning.createInstallment({ name, rate: r, count: n, lastRate: l, interval, firstDate: first, accountId: accountId || null, categoryId: categoryId || null }, localToday());
      refresh(); toast(accountId ? 'Ratenplan angelegt und im Haushaltsbuch eingeplant' : 'Ratenplan angelegt'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Sheet label="Neuer Ratenplan" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="in">Wofür?</label><input id="in" className="input" placeholder="z. B. Waschmaschine" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ir">Rate in €</label><input id="ir" className="input" inputMode="decimal" placeholder="0,00" value={rate} onChange={(e) => setRate(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ic">Anzahl Raten</label><input id="ic" className="input" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} /></div>
        </div>
        <div className="field"><label htmlFor="il">Letzte Rate in €, falls abweichend (optional)</label><input id="il" className="input" inputMode="decimal" placeholder="wie die anderen" value={last} onChange={(e) => setLast(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ii">Rhythmus</label>
            <select id="ii" className="input" value={interval} onChange={(e) => setInterval(e.target.value as Interval)}>{Object.entries(INTERVAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="if">Erste Rate am</label><input id="if" className="input" type="date" value={first} onChange={(e) => setFirst(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="ia">Im Haushaltsbuch einplanen (Konto)</label>
          <select id="ia" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Nicht einplanen</option>
            {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></div>
        {accountId && (
          <div className="field"><label htmlFor="ik">Kategorie</label>
            <select id="ik" className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Automatisch über Regeln</option>
              {(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></div>
        )}
        {total !== null && <p className="small muted">Gesamt: {formatMoney({ minor: total, currency: 'EUR' })} in {n} Raten.</p>}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim() || !rate.trim() || !count}>Speichern</button>
      </form>
      <p className="footnote">Die Raten erscheinen dann als geplante Buchungen; importierte Kontoumsätze ersetzen sie automatisch. Rate oder Laufzeit lassen sich später nicht ändern: dafür den Plan löschen und neu anlegen.</p>
    </Sheet>
  );
}

function InstallmentDetail({ inst, onClose }: { inst: Installment; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(inst.name);
  const [archived, setArchived] = useState(!!inst.is_archived);
  const s = inst.status;
  return (
    <Sheet label={inst.name} onClose={onClose}>
      <Section>
        <Row title="Gesamt" right={<span className="num">{formatMoney(s.total)}</span>} chevron={false} />
        <Row title="Bezahlt laut Plan" sub={`${s.paidCount} von ${inst.rate_count} Raten`} right={<span className="num">{formatMoney(s.paid)}</span>} chevron={false} />
        <Row title="Offen" sub={s.next ? `nächste Rate ${fmtDate(s.next)}, letzte ${fmtDate(s.last)}` : `letzte Rate war am ${fmtDate(s.last)}`} right={<span className="num">{formatMoney(s.remaining)}</span>} chevron={false} />
        {inst.account_name && <Row title="Eingeplant auf" right={<span>{inst.account_name}</span>} chevron={false} />}
      </Section>
      <form onSubmit={async (e) => { e.preventDefault(); await app.planning.updateInstallment(inst.id, { name, notes: inst.notes, archived }, inst.version); refresh(); toast('Gespeichert'); onClose(); }}>
        <div className="field"><label htmlFor="dn">Name</label><input id="dn" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <label className="row" style={{ padding: '4px 0' }}>
          <input type="checkbox" className="toggle" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
          <span className="grow">Archiviert</span>
        </label>
        <button className="btn" disabled={!name.trim()}>Speichern</button>
      </form>
      <button className="btn danger" onClick={async () => { await app.planning.deleteInstallment(inst.id, localToday()); refresh(); toast('Gelöscht. Künftige geplante Raten wurden entfernt, gebuchte bleiben.'); onClose(); }}><Icon name="trash" size={18} /> Löschen</button>
    </Sheet>
  );
}
