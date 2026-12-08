import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, negate, parseEuroInput, sum } from '../../../core/money';
import { INTERVAL_LABEL, type Interval } from '../../../modules/finance/recurrence';
import type { Recurrence } from '../../../modules/finance/ledger';
import { Amount, moneyInput } from './forms';

/** Wiederkehrende Buchungen, Daueraufträge, Sparpläne und Fixkosten-Übersicht. */
export function RecurringView({ onBack }: { onBack: () => void }) {
  const { app, tick } = useApp();
  const list = useAsync(() => app.ledger.recurrences(), [tick]);
  const [sheet, setSheet] = useState<{ rec?: Recurrence } | null>(null);
  const all = list.data ?? [];
  const active = all.filter((r) => r.is_active);
  const expenses = active.filter((r) => !r.to_account_id && r.amount.minor < 0n);
  const incomes = active.filter((r) => !r.to_account_id && r.amount.minor > 0n);
  const transfers = active.filter((r) => r.to_account_id);

  const item = (r: Recurrence) => (
    <Row key={r.id} icon={r.to_account_id ? 'swap' : 'finanzen'} color={r.to_account_id ? 'var(--bg-3)' : 'var(--c-finanzen)'}
      title={r.counterparty || (r.to_account_id ? `${r.account_name} → ${r.to_account_name}` : 'Ohne Namen')}
      sub={`${INTERVAL_LABEL[r.interval]}${r.upcoming ? ` · nächster Termin ${fmtDate(r.upcoming)}` : ' · beendet'}${r.is_active ? '' : ' · pausiert'}${r.auto_book ? ' · bucht automatisch' : ''}${r.category_name ? ` · ${r.category_name}` : ''}`}
      right={<Amount value={r.amount} />} onClick={() => setSheet({ rec: r })} chevron={false} />
  );

  return (
    <>
      <TopBar title="Wiederkehrend" large={false} onBack={onBack} backLabel="Haushaltsbuch" right={<button className="iconbtn" onClick={() => setSheet({})}>+ Neu</button>} />
      <Section title="Pro Monat (umgerechnet)" footer="Jährliche, halbjährliche, vierteljährliche und wöchentliche Beträge sind auf einen Monat umgerechnet. Umbuchungen (z. B. Sparpläne) zählen nicht als Ausgabe.">
        <Row title="Fixkosten" right={<Amount value={sum(expenses.map((r) => r.monthly))} />} chevron={false} />
        <Row title="Regelmäßige Einnahmen" right={<Amount value={sum(incomes.map((r) => r.monthly))} />} chevron={false} />
        {transfers.length > 0 && <Row title="Sparpläne und Umbuchungen" right={<span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(sum(transfers.map((r) => r.monthly)))}</span>} chevron={false} />}
      </Section>
      {list.data && all.length === 0 && <p className="muted">Noch keine wiederkehrenden Buchungen. Lege z. B. Miete, Gehalt, Abos oder einen Sparplan an. Die App plant die nächsten Termine (rund zwei Monate im Voraus) als „geplant“ ein.</p>}
      {expenses.length > 0 && <Section title="Ausgaben">{expenses.map(item)}</Section>}
      {incomes.length > 0 && <Section title="Einnahmen">{incomes.map(item)}</Section>}
      {transfers.length > 0 && <Section title="Sparpläne und Umbuchungen">{transfers.map(item)}</Section>}
      {all.some((r) => !r.is_active) && <Section title="Pausiert">{all.filter((r) => !r.is_active).map(item)}</Section>}
      {sheet && <RecurrenceSheet rec={sheet.rec} onClose={() => setSheet(null)} />}
    </>
  );
}

export function RecurrenceSheet({ rec, onClose }: { rec?: Recurrence; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const [kind, setKind] = useState<'ausgabe' | 'einnahme' | 'umbuchung'>(rec ? (rec.to_account_id ? 'umbuchung' : rec.amount.minor > 0n ? 'einnahme' : 'ausgabe') : 'ausgabe');
  const categories = useAsync(() => (kind === 'umbuchung' ? Promise.resolve([]) : app.ledger.categories(kind)), [kind]);
  const [amount, setAmount] = useState(rec ? moneyInput(rec.amount) : '');
  const [accountId, setAccountId] = useState(rec?.account_id ?? '');
  const [toId, setToId] = useState(rec?.to_account_id ?? '');
  const [counterparty, setCounterparty] = useState(rec?.counterparty ?? '');
  const [purpose, setPurpose] = useState(rec?.purpose ?? '');
  const [categoryId, setCategoryId] = useState(rec?.category_id ?? '');
  const [interval, setInterval] = useState<Interval>(rec?.interval ?? 'monatlich');
  const [start, setStart] = useState(rec?.start_date ?? localToday());
  const [end, setEnd] = useState(rec?.end_date ?? '');
  const [autoBook, setAutoBook] = useState(!!rec?.auto_book);
  const [active, setActive] = useState(rec ? !!rec.is_active : true);
  const [err, setErr] = useState('');
  const list = accounts.data ?? [];
  const acc = accountId || list[0]?.id || '';
  const to = toId || list.find((a) => a.id !== acc)?.id || '';

  async function save() {
    let m;
    try { m = parseEuroInput(amount); } catch { setErr('Bitte einen Betrag eingeben, z. B. 12,99'); return; }
    if (m.minor < 0n) m = negate(m);
    const input = {
      accountId: acc, toAccountId: kind === 'umbuchung' ? to : null, amount: kind === 'ausgabe' ? negate(m) : m,
      counterparty, purpose, categoryId: kind === 'umbuchung' ? null : categoryId || null, interval, startDate: start, endDate: end || null, autoBook,
    };
    try {
      if (rec) await app.ledger.updateRecurrence(rec.id, input, localToday(), active);
      else await app.ledger.createRecurrence(input, localToday());
      refresh();
      toast(rec ? 'Gespeichert. Künftige geplante Termine wurden angepasst.' : 'Wiederkehrende Buchung angelegt');
      onClose();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Sheet label={rec ? 'Wiederkehrende Buchung bearbeiten' : 'Neue wiederkehrende Buchung'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="segmented" role="radiogroup" aria-label="Art">
          {(['ausgabe', 'einnahme', 'umbuchung'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} disabled={!!rec && (k === 'umbuchung') !== (kind === 'umbuchung')} onClick={() => { setKind(k); setCategoryId(''); }}>
              {k === 'ausgabe' ? 'Ausgabe' : k === 'einnahme' ? 'Einnahme' : 'Umbuchung'}
            </button>
          ))}
        </div>
        <div className="field"><label htmlFor="ra">Betrag in €</label><input id="ra" className="input" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="rn">{kind === 'einnahme' ? 'Auftraggeber' : kind === 'umbuchung' ? 'Bezeichnung (optional)' : 'Empfänger'}</label><input id="rn" className="input" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} /></div>
        <div className="field"><label htmlFor="rz">Verwendungszweck</label><input id="rz" className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></div>
        <div className="field"><label htmlFor="rk">{kind === 'umbuchung' ? 'Von Konto' : 'Konto'}</label>
          <select id="rk" className="input" value={acc} onChange={(e) => setAccountId(e.target.value)}>{list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
        {kind === 'umbuchung' ? (
          <div className="field"><label htmlFor="rt">An Konto</label>
            <select id="rt" className="input" value={to} onChange={(e) => setToId(e.target.value)}>{list.filter((a) => a.id !== acc).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
        ) : (
          <div className="field"><label htmlFor="rc">Kategorie</label>
            <select id="rc" className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Automatisch über Regeln</option>
              {(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></div>
        )}
        <div className="field"><label htmlFor="ri">Rhythmus</label>
          <select id="ri" className="input" value={interval} onChange={(e) => setInterval(e.target.value as Interval)}>{Object.entries(INTERVAL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field"><label htmlFor="rs">Erster Termin</label><input id="rs" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div className="field"><label htmlFor="re">Letzter Termin (optional)</label><input id="re" className="input" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        <label className="row" style={{ padding: '4px 0' }}>
          <input type="checkbox" className="toggle" checked={autoBook} onChange={(e) => setAutoBook(e.target.checked)} />
          <span className="grow small">Am Termin automatisch als gebucht markieren (z. B. Dauerauftrag ohne Kontoauszug-Import)</span>
        </label>
        {rec && (
          <label className="row" style={{ padding: '4px 0' }}>
            <input type="checkbox" className="toggle" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span className="grow">Aktiv</span>
          </label>
        )}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!amount.trim() || !acc || (kind === 'umbuchung' && !to)}>Speichern</button>
      </form>
      {rec && <button className="btn danger" onClick={async () => { await app.ledger.deleteRecurrence(rec.id, localToday()); refresh(); toast('Gelöscht. Bereits gebuchte Termine bleiben erhalten.'); onClose(); }}><Icon name="trash" size={18} /> Löschen</button>}
      <p className="footnote">Termine am Monatsende (z. B. 31.) fallen in kürzeren Monaten auf den letzten Tag. Importierte Kontoumsätze mit gleichem Betrag (±5 Tage) ersetzen den geplanten Termin automatisch.</p>
    </Sheet>
  );
}
