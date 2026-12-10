import { useEffect, useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Sheet, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, negate, parseEuroInput, money, type Money } from '../../../core/money';
import { Attachments } from '../documents/parts';
import { ACCOUNT_KIND_LABEL, type Account, type AccountKind, type Transaction, type TxStatus } from '../../../modules/finance/ledger';

/** Betrag für Eingabefelder: 1234,5 → "1234,50" (ohne Vorzeichen, ohne Tausenderpunkte). */
export function moneyInput(m: Money): string {
  const abs = m.minor < 0n ? -m.minor : m.minor;
  return `${abs / 100n},${(abs % 100n).toString().padStart(2, '0')}`;
}

export function Amount({ value, planned }: { value: Money; planned?: boolean }) {
  const color = value.minor > 0n ? 'var(--ok)' : undefined;
  return <span style={{ fontVariantNumeric: 'tabular-nums', color, opacity: planned ? 0.6 : 1, whiteSpace: 'nowrap' }}>{value.minor > 0n ? '+' : ''}{formatMoney(value)}</span>;
}

function parseAmount(s: string): Money | null {
  try {
    const m = parseEuroInput(s);
    return m.minor === 0n ? null : m;
  } catch {
    return null;
  }
}

function AccountSelect({ id, label, value, onChange, accounts }: { id: string; label: string; value: string; onChange: (v: string) => void; accounts: Account[] }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </div>
  );
}

function StatusSwitch({ value, onChange }: { value: TxStatus; onChange: (s: TxStatus) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Status" style={{ marginTop: 12 }}>
      <button type="button" role="radio" aria-checked={value === 'tatsaechlich'} className={value === 'tatsaechlich' ? 'on' : ''} onClick={() => onChange('tatsaechlich')}>Gebucht</button>
      <button type="button" role="radio" aria-checked={value === 'geplant'} className={value === 'geplant' ? 'on' : ''} onClick={() => onChange('geplant')}>Geplant</button>
    </div>
  );
}

/** Neue Buchung oder Bearbeitung einer bestehenden (keine Umbuchung). */
export function TransactionSheet({ tx, defaultAccountId, prefill, onClose }: { tx?: Transaction; defaultAccountId?: string; prefill?: { amount?: string | null; counterparty?: string | null; purpose?: string | null; kind?: 'ausgabe' | 'einnahme'; category?: string | null }; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const [kind, setKind] = useState<'ausgabe' | 'einnahme'>(tx ? (tx.amount.minor > 0n ? 'einnahme' : 'ausgabe') : prefill?.kind ?? 'ausgabe');
  const [amount, setAmount] = useState(tx ? moneyInput(tx.amount) : prefill?.amount ?? '');
  const [date, setDate] = useState(tx?.booking_date ?? localToday());
  const [accountId, setAccountId] = useState(tx?.account_id ?? defaultAccountId ?? '');
  const [counterparty, setCounterparty] = useState(tx?.counterparty ?? prefill?.counterparty ?? '');
  const [purpose, setPurpose] = useState(tx?.purpose ?? prefill?.purpose ?? '');
  const [status, setStatus] = useState<TxStatus>(tx?.status ?? 'tatsaechlich');
  const [tax, setTax] = useState(!!tx?.is_tax_relevant);
  const [notes, setNotes] = useState(tx?.notes ?? '');
  const [categoryId, setCategoryId] = useState(tx?.category_source === 'manuell' ? tx.category_id ?? '' : '');
  const [learn, setLearn] = useState(false);
  const [err, setErr] = useState('');
  const list = accounts.data ?? [];
  const acc = accountId || list[0]?.id || '';
  const parsed = parseAmount(amount);
  const categories = useAsync(() => app.ledger.categories(kind), [kind]);
  // Vorbelegung aus Sprache/Kurzbefehl (11.4): passender Kategoriename wird übernommen
  useEffect(() => {
    const want = prefill?.category?.trim().toLocaleLowerCase('de');
    if (!want || categoryId || !categories.data) return;
    const hit = categories.data.find((c) => c.name.toLocaleLowerCase('de') === want);
    if (hit) setCategoryId(hit.id);
  }, [categories.data, prefill?.category, categoryId]);
  const sign = kind === 'ausgabe' ? -1 : 1;
  const [preview, setPreview] = useState<{ name: string; reason: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      const m = await app.ledger.match({ counterparty: counterparty || null, purpose: purpose || null, amountMinor: sign });
      const name = m ? (await app.ledger.categories()).find((c) => c.id === m.categoryId)?.name : undefined;
      if (alive) setPreview(m && name ? { name, reason: m.reason } : null);
    }, 200);
    return () => { alive = false; clearTimeout(t); };
  }, [app, counterparty, purpose, sign]);

  async function save() {
    if (!parsed) { setErr('Bitte einen Betrag eingeben, z. B. 12,99'); return; }
    const abs = parsed.minor < 0n ? negate(parsed) : parsed;
    const value = kind === 'ausgabe' ? negate(abs) : abs;
    try {
      const manual = categoryId || null;
      const data = { accountId: acc, date, amount: value, counterparty, purpose, status, isTaxRelevant: tax, notes };
      if (tx) {
        // Kategorie nur ändern, wenn sich die manuelle Auswahl geändert hat
        const before = tx.category_source === 'manuell' ? tx.category_id : null;
        await app.ledger.updateTransaction(tx.id, manual !== before ? { ...data, categoryId: manual } : data, tx.version);
      } else await app.ledger.addTransaction({ ...data, categoryId: manual });
      if (learn && manual && counterparty.trim()) {
        await app.ledger.createRule({ field: 'gegenpartei', op: 'enthaelt', value: counterparty.trim(), direction: kind, categoryId: manual, priority: 100 });
      }
      refresh();
      toast(tx ? 'Buchung geändert' : 'Buchung gespeichert');
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  if (accounts.data && list.length === 0) {
    return <Sheet label="Buchung" onClose={onClose}><p className="muted">Lege zuerst ein Konto an.</p><button className="btn" onClick={onClose}>OK</button></Sheet>;
  }

  return (
    <Sheet label={tx ? 'Buchung bearbeiten' : 'Neue Buchung'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="segmented" role="radiogroup" aria-label="Art">
          <button type="button" role="radio" aria-checked={kind === 'ausgabe'} className={kind === 'ausgabe' ? 'on' : ''} onClick={() => setKind('ausgabe')}>Ausgabe</button>
          <button type="button" role="radio" aria-checked={kind === 'einnahme'} className={kind === 'einnahme' ? 'on' : ''} onClick={() => setKind('einnahme')}>Einnahme</button>
        </div>
        <div className="field"><label htmlFor="fa">Betrag in €</label><input id="fa" className="input" inputMode="decimal" autoFocus={!tx} placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="fc">{kind === 'ausgabe' ? 'Empfänger' : 'Auftraggeber'}</label><input id="fc" className="input" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} /></div>
        <div className="field"><label htmlFor="fp">Verwendungszweck</label><input id="fp" className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></div>
        <div className="field"><label htmlFor="fd">Datum</label><input id="fd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <AccountSelect id="fk" label="Konto" value={acc} onChange={setAccountId} accounts={list} />
        <div className="field">
          <label htmlFor="fkat">Kategorie</label>
          <select id="fkat" className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">{preview ? `Automatisch: ${preview.name}` : 'Automatisch (keine Regel passt)'}</option>
            {(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {!categoryId && preview && <span className="small muted">Warum? {preview.reason}</span>}
          {tx && !categoryId && tx.category_source === 'regel' && !preview && <span className="small muted">Bisher: {tx.category_name} – {tx.category_reason}</span>}
        </div>
        {categoryId && counterparty.trim().length >= 2 && (
          <label className="row" style={{ padding: '4px 0' }}>
            <input type="checkbox" className="toggle" checked={learn} onChange={(e) => setLearn(e.target.checked)} />
            <span className="grow small">Künftig „{counterparty.trim()}“ automatisch so zuordnen</span>
          </label>
        )}
        <StatusSwitch value={status} onChange={setStatus} />
        <label className="row" style={{ padding: '8px 0' }}>
          <input type="checkbox" className="toggle" checked={tax} onChange={(e) => setTax(e.target.checked)} />
          <span className="grow">Steuerlich relevant</span>
        </label>
        <div className="field"><label htmlFor="fn">Notiz</label><textarea id="fn" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!amount.trim() || !acc}>Speichern</button>
      </form>
      {tx && <Attachments entityType="fin_transaction" entityId={tx.id} />}
      {tx && (
        <>
          {tx.status === 'geplant' && <button className="btn secondary" onClick={async () => { await app.ledger.markActual(tx.id); refresh(); toast('Als gebucht markiert'); onClose(); }}>Als gebucht markieren</button>}
          <button className="btn danger" onClick={async () => { await app.ledger.deleteTransaction(tx.id); refresh(); toast('In den Papierkorb verschoben'); onClose(); }}><Icon name="trash" size={18} /> Löschen</button>
        </>
      )}
    </Sheet>
  );
}

/** Umbuchung zwischen eigenen Konten (neu oder bearbeiten). */
export function TransferSheet({ tx, defaultFromId, onClose }: { tx?: Transaction; defaultFromId?: string; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const list = accounts.data ?? [];
  const isOut = tx ? tx.amount.minor < 0n : true;
  const [fromId, setFrom] = useState(tx ? (isOut ? tx.account_id : tx.counter_account_id ?? '') : defaultFromId ?? '');
  const [toId, setTo] = useState(tx ? (isOut ? tx.counter_account_id ?? '' : tx.account_id) : '');
  const [amount, setAmount] = useState(tx ? moneyInput(tx.amount) : '');
  const [date, setDate] = useState(tx?.booking_date ?? localToday());
  const [purpose, setPurpose] = useState(tx?.purpose ?? '');
  const [status, setStatus] = useState<TxStatus>(tx?.status ?? 'tatsaechlich');
  const [err, setErr] = useState('');
  const from = fromId || list[0]?.id || '';
  const to = toId || list.find((a) => a.id !== from)?.id || '';

  async function save() {
    const parsed = parseAmount(amount);
    if (!parsed) { setErr('Bitte einen Betrag eingeben'); return; }
    const abs = parsed.minor < 0n ? negate(parsed) : parsed;
    try {
      if (tx?.transfer_group_id) await app.ledger.updateTransfer(tx.transfer_group_id, { amount: abs, date, purpose, status });
      else await app.ledger.addTransfer({ fromAccountId: from, toAccountId: to, amount: abs, date, purpose, status });
      refresh();
      toast(tx ? 'Umbuchung geändert' : 'Umbuchung gespeichert');
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  if (accounts.data && list.length < 2) {
    return <Sheet label="Umbuchung" onClose={onClose}><p className="muted">Für eine Umbuchung brauchst du mindestens zwei Konten.</p><button className="btn" onClick={onClose}>OK</button></Sheet>;
  }
  return (
    <Sheet label={tx ? 'Umbuchung bearbeiten' : 'Neue Umbuchung'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {tx ? (
          <p className="small muted">Von {list.find((a) => a.id === from)?.name} an {list.find((a) => a.id === to)?.name}</p>
        ) : (
          <>
            <AccountSelect id="tf" label="Von Konto" value={from} onChange={setFrom} accounts={list} />
            <AccountSelect id="tt" label="An Konto" value={to} onChange={setTo} accounts={list.filter((a) => a.id !== from)} />
          </>
        )}
        <div className="field"><label htmlFor="ta">Betrag in €</label><input id="ta" className="input" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="td">Datum</label><input id="td" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="tp">Verwendungszweck</label><input id="tp" className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></div>
        <StatusSwitch value={status} onChange={setStatus} />
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!amount.trim()}>Speichern</button>
      </form>
      {tx && (
        <>
          {tx.status === 'geplant' && <button className="btn secondary" onClick={async () => { await app.ledger.markActual(tx.id); refresh(); onClose(); }}>Als gebucht markieren</button>}
          <button className="btn danger" onClick={async () => { await app.ledger.deleteTransaction(tx.id); refresh(); toast('Umbuchung in den Papierkorb verschoben'); onClose(); }}><Icon name="trash" size={18} /> Löschen</button>
        </>
      )}
      <p className="footnote">Umbuchungen zählen weder als Einnahme noch als Ausgabe.</p>
    </Sheet>
  );
}

/** Konto anlegen oder bearbeiten. */
export function AccountSheet({ account, onClose }: { account?: Account; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(account?.name ?? '');
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? 'giro');
  const [opening, setOpening] = useState(account ? moneyInput(money(account.opening_balance_minor)) : '');
  const [negative, setNegative] = useState(account ? account.opening_balance_minor < 0 : false);
  const [openingDate, setOpeningDate] = useState(account?.opening_date ?? localToday());
  const [institution, setInstitution] = useState(account?.institution ?? '');
  const [last4, setLast4] = useState(account?.iban_last4 ?? '');
  const [err, setErr] = useState('');

  async function save() {
    let ob = money(0);
    if (opening.trim()) {
      try { ob = parseEuroInput(opening); } catch { setErr('Anfangssaldo ist ungültig'); return; }
      if (ob.minor < 0n) ob = negate(ob);
      if (negative) ob = negate(ob);
    }
    try {
      const data = { name, kind, openingBalance: ob, openingDate, institution, ibanLast4: last4 };
      if (account) await app.ledger.updateAccount(account.id, data, account.version);
      else await app.ledger.createAccount(data);
      refresh();
      toast(account ? 'Konto geändert' : 'Konto angelegt');
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <Sheet label={account ? 'Konto bearbeiten' : 'Neues Konto'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="an">Name</label><input id="an" className="input" autoFocus={!account} placeholder="z. B. Girokonto" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field">
          <label htmlFor="ak">Kontoart</label>
          <select id="ak" className="input" value={kind} onChange={(e) => setKind(e.target.value as AccountKind)}>
            {Object.entries(ACCOUNT_KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="ao">Anfangssaldo in €</label><input id="ao" className="input" inputMode="decimal" placeholder="0,00" value={opening} onChange={(e) => setOpening(e.target.value)} /></div>
        <label className="row" style={{ padding: '4px 0' }}>
          <input type="checkbox" className="toggle" checked={negative} onChange={(e) => setNegative(e.target.checked)} />
          <span className="grow small">Anfangssaldo ist negativ (z. B. Kreditkarte, Dispo)</span>
        </label>
        <div className="field"><label htmlFor="ad">Saldo zum Datum</label><input id="ad" className="input" type="date" value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="ai">Bank (optional)</label><input id="ai" className="input" value={institution} onChange={(e) => setInstitution(e.target.value)} /></div>
        <div className="field"><label htmlFor="al">Letzte 4 Ziffern der IBAN (optional)</label><input id="al" className="input" inputMode="numeric" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim()}>Speichern</button>
      </form>
      {account && (
        <button className="btn secondary" onClick={async () => { await app.ledger.updateAccount(account.id, { archived: !account.is_archived }); refresh(); toast(account.is_archived ? 'Konto wieder aktiv' : 'Konto archiviert'); onClose(); }}>
          {account.is_archived ? 'Archivierung aufheben' : 'Konto archivieren'}
        </button>
      )}
      <p className="footnote">Es wird keine Verbindung zur Bank hergestellt. Die vollständige IBAN wird bewusst nicht gespeichert.</p>
    </Sheet>
  );
}

/** Listenzeile einer Buchung. */
export function TxRow({ tx, accounts, onOpen, showAccount }: { tx: Transaction; accounts: Account[]; onOpen: () => void; showAccount?: boolean }) {
  const acc = accounts.find((a) => a.id === tx.account_id);
  const parts = [fmtDate(tx.booking_date)];
  if (showAccount && acc) parts.push(acc.name);
  if (tx.category_name) parts.push(tx.category_name);
  if (tx.recurrence_id) parts.push('wiederkehrend');
  if (tx.purpose) parts.push(tx.purpose);
  return (
    <Row
      icon={tx.transfer_group_id ? 'swap' : tx.amount.minor > 0n ? 'plus' : 'finanzen'}
      color={tx.transfer_group_id ? 'var(--bg-3)' : 'var(--c-finanzen)'}
      title={<>{tx.counterparty || (tx.amount.minor > 0n ? 'Einnahme' : 'Ausgabe')}{tx.status === 'geplant' && <span className="badge" style={{ marginLeft: 6 }}>geplant</span>}</>}
      sub={parts.join(' · ')}
      right={<Amount value={tx.amount} planned={tx.status === 'geplant'} />}
      onClick={onOpen}
      chevron={false}
    />
  );
}
