import { useState, useEffect } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, parseEuroInput, type Money } from '../../../core/money';
import { CONTRACT_CATEGORY_LABEL, RENEWAL_LABEL, STATUS_LABEL, cancellationLetter, type Contract, type ContractInput } from '../../../modules/contracts/contracts';
import { periodLabel, type NoticeUnit, type Renewal } from '../../../modules/contracts/notice';
import { INTERVAL_LABEL, type Interval } from '../../../modules/finance/recurrence';
import { moneyInput } from '../finance/forms';
import { Attachments } from '../documents/parts';
import { RelatedTasks } from '../Tasks';
import { CalendarExportSheet } from '../CalendarExport';

const SENDER_KEY = 'contracts.sender';
type Sender = { name: string; address: string };

function parseCost(s: string): Money | null {
  try { const m = parseEuroInput(s || '0'); return m.minor >= 0n ? m : null; } catch { return null; }
}

function deadlineBadge(c: Contract) {
  if (c.status !== 'aktiv') return <span className={`badge${c.status === 'gekuendigt' ? ' warn' : ''}`} style={{ marginLeft: 6 }}>{STATUS_LABEL[c.status]}</span>;
  if (c.daysLeft === null) return null;
  const cls = c.daysLeft <= 7 ? 'badge crit' : c.daysLeft <= c.reminder_days ? 'badge warn' : 'badge';
  return <span className={cls} style={{ marginLeft: 6 }}>{c.daysLeft === 0 ? 'heute' : `${c.daysLeft} T.`}</span>;
}

let pendingOpen: string | null = null;
/** Öffnet beim nächsten Anzeigen direkt diesen Vertrag (z. B. aus einer Versicherung). */
export function openContractNext(id: string) { pendingOpen = id; }

/** Verträge & Abos: Liste, Fixkosten, Fristen. */
export function ContractsScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const list = useAsync(() => app.contracts.list(today), [tick]);
  const total = useAsync(() => app.contracts.monthlyTotal(today), [tick]);
  const [openId, setOpenId] = useState<string | null>(() => pendingOpen);
  // Erst nach dem Einblenden zurücksetzen: ein verworfener Render (z. B. Nachladen) darf das Ziel nicht verlieren.
  useEffect(() => { pendingOpen = null; }, []);
  const [edit, setEdit] = useState<{ c?: Contract } | null>(null);
  const [ics, setIcs] = useState(false);
  const all = list.data ?? [];
  const open = openId ? all.find((c) => c.id === openId) : undefined;
  if (openId && open) return <ContractView c={open} onBack={() => setOpenId(null)} onDeleted={() => setOpenId(null)} />;

  const soon = all.filter((c) => c.status === 'aktiv' && c.daysLeft !== null && c.daysLeft <= 90);
  const running = all.filter((c) => c.status === 'aktiv' && !soon.includes(c));
  const cancelled = all.filter((c) => c.status === 'gekuendigt');
  const ended = all.filter((c) => c.status === 'beendet');
  const row = (c: Contract) => (
    <Row key={c.id} icon="list" title={<>{c.name}{deadlineBadge(c)}</>}
      sub={[c.provider, c.status === 'aktiv' && c.deadline ? `kündigen bis ${fmtDate(c.deadline)}` : null, c.status !== 'aktiv' && c.endDate ? `endet ${fmtDate(c.endDate)}` : null, c.error ? 'Fristdaten prüfen' : null].filter(Boolean).join(' · ')}
      right={<span className="num">{formatMoney(c.monthly)}/M</span>} onClick={() => setOpenId(c.id)} chevron />
  );

  return (
    <>
      <TopBar title="Verträge & Abos" onBack={pop} />
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span>Fixkosten pro Monat</span>
        <strong className="num" style={{ fontSize: 22 }}>{total.data ? formatMoney(total.data) : '…'}</strong>
      </div>
      <button className="btn" onClick={() => setEdit({})}><Icon name="plus" size={18} /> Vertrag anlegen</button>
      {list.data && all.length === 0 && <p className="muted">Trage Handy, Internet, Strom, Streaming, Fitnessstudio usw. ein. MyHome berechnet die Kündigungsfrist, erinnert rechtzeitig und plant die Kosten im Haushaltsbuch ein.</p>}
      {soon.length > 0 && <Section title="Fristen in den nächsten 90 Tagen">{soon.map(row)}</Section>}
      {running.length > 0 && <Section title="Laufende Verträge">{running.map(row)}</Section>}
      {cancelled.length > 0 && <Section title="Gekündigt">{cancelled.map(row)}</Section>}
      {ended.length > 0 && <Section title="Beendet">{ended.map(row)}</Section>}
      <p className="footnote">Monatsbeträge sind auf den Monat umgerechnet (z. B. Jahresbeitrag ÷ 12). Fristen sind aus deinen Angaben berechnet; maßgeblich ist der Vertrag.</p>
      {all.some((c) => c.deadline) && <button className="btn secondary" onClick={() => setIcs(true)}>Fristen in den Kalender</button>}
      {edit && <ContractSheet c={edit.c} onClose={() => setEdit(null)} onCreated={(id) => setOpenId(id)} />}
      {ics && <CalendarExportSheet onClose={() => setIcs(false)} />}
    </>
  );
}

function ContractView({ c, onBack, onDeleted }: { c: Contract; onBack: () => void; onDeleted: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const prices = useAsync(() => app.contracts.prices(c.id), [c.version]);
  const [sheet, setSheet] = useState<'edit' | 'manual' | 'price' | 'cancel' | 'delete' | null>(null);
  const [letter, setLetter] = useState(false);
  if (letter) return <LetterView c={c} onBack={() => setLetter(false)} />;

  return (
    <>
      <TopBar title={c.name} large={false} onBack={onBack} backLabel="Verträge"
        right={<button className="iconbtn" onClick={() => setSheet('edit')} aria-label="Vertrag bearbeiten"><Icon name="edit" size={20} /></button>} />
      <div className="card">
        {c.status === 'aktiv' && c.deadline ? (
          <>
            <div className="small muted">Kündigen spätestens bis</div>
            <div style={{ fontSize: 24, fontWeight: 600 }} data-testid="frist">{fmtDate(c.deadline)} {deadlineBadge(c)}</div>
            <div className="small">Vertragsende bei rechtzeitiger Kündigung: {fmtDate(c.endDate)}{c.isManual && <span className="badge warn" style={{ marginLeft: 6 }}>manuell</span>}</div>
          </>
        ) : c.status === 'aktiv' ? (
          <div>{c.error ? `Frist nicht berechenbar: ${c.error}` : c.computed?.status === 'endet-automatisch' ? `Endet automatisch am ${fmtDate(c.endDate)}.` : 'Keine Kündigungsfrist offen.'}</div>
        ) : (
          <>
            <div>{c.status === 'gekuendigt' ? 'Gekündigt' : 'Beendet'} am {fmtDate(c.cancelled_on)} · Vertragsende {fmtDate(c.endDate)}</div>
            <div className="small">{c.cancellation_confirmed ? 'Bestätigung liegt vor.' : 'Bestätigung des Anbieters noch nicht eingetragen.'}</div>
          </>
        )}
      </div>

      {c.status === 'aktiv' && c.computed && (
        <Section title="So wurde gerechnet">
          <ol className="small" style={{ margin: 0, padding: '8px 16px 8px 32px' }}>{c.computed.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {c.isManual && <p className="small" style={{ padding: '0 16px' }}>Manuell korrigiert{c.manual_deadline ? `: Frist ${fmtDate(c.manual_deadline)}` : ''}{c.manual_end ? `, Ende ${fmtDate(c.manual_end)}` : ''} – {c.manual_note}</p>}
        </Section>
      )}
      {c.status === 'aktiv' && c.alternative && (
        <div className="card" role="note">
          <strong><Icon name="info" size={14} /> Hinweis Verbraucherrecht</strong>
          <p className="small">Für Verbraucherverträge ab 01.03.2022 gilt nach Ablauf der ersten Laufzeit meist eine Kündigungsfrist von höchstens einem Monat (§ 309 Nr. 9 BGB). Dann wäre eine Kündigung jederzeit möglich: heute zugestellt endet der Vertrag am {fmtDate(c.alternative.endDate)}. Bitte im Vertrag prüfen; dies ist keine Rechtsberatung.</p>
        </div>
      )}

      <Section title="Vertrag">
        <Row title="Kosten" right={<span className="num">{formatMoney(c.cost)} {INTERVAL_LABEL[c.cost_interval]}</span>} />
        {c.account_name && <Row title="Abbuchung" sub="als wiederkehrende Buchung im Haushaltsbuch" right={c.account_name} />}
        <Row title="Kategorie" right={CONTRACT_CATEGORY_LABEL[c.category] ?? c.category} />
        <Row title="Beginn" right={fmtDate(c.start_date)} />
        <Row title="Laufzeit" sub={RENEWAL_LABEL[c.renewal]} right={`${c.min_term_months} Monate${c.renewal === 'verlaengerung' && c.renewal_months ? ` + je ${c.renewal_months}` : ''}`} />
        <Row title="Kündigungsfrist" right={`${periodLabel(c.notice_value, c.notice_unit)}${c.to_month_end ? ' zum Monatsende' : ''}`} />
        {c.contract_no && <Row title="Vertragsnummer" right={c.contract_no} />}
        {c.customer_no && <Row title="Kundennummer" right={c.customer_no} />}
        {c.notes && <Row title="Notizen" sub={c.notes} />}
      </Section>

      <RelatedTasks entityType="con_contract" entityId={c.id} />
      <Attachments entityType="con_contract" entityId={c.id} relation="vertrag" title="Unterlagen" defaultCategory="vertrag" />

      {(prices.data?.length ?? 0) > 1 && (
        <Section title="Preisverlauf">
          {prices.data!.map((p) => <Row key={p.id} title={fmtDate(p.valid_from)} sub={p.note ?? undefined} right={<span className="num">{formatMoney(p.cost)}</span>} />)}
        </Section>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {c.status === 'aktiv' && <button className="btn" onClick={() => setLetter(true)}>Kündigungsschreiben erstellen</button>}
        {c.status === 'aktiv' && <button className="btn secondary" onClick={() => setSheet('cancel')}>Kündigung eintragen</button>}
        {c.status === 'gekuendigt' && !c.cancellation_confirmed && <button className="btn" onClick={async () => { await app.contracts.confirmCancellation(c.id, true); refresh(); toast('Bestätigung eingetragen'); }}>Bestätigung erhalten</button>}
        {c.status !== 'aktiv' && <button className="btn secondary" onClick={async () => { await app.contracts.reactivate(c.id, today); refresh(); toast('Vertrag läuft weiter'); }}>Kündigung zurücknehmen</button>}
        {c.status === 'aktiv' && <button className="btn secondary" onClick={() => setSheet('manual')}>Frist korrigieren</button>}
        {c.status !== 'beendet' && <button className="btn secondary" onClick={() => setSheet('price')}>Preisänderung eintragen</button>}
        <button className="btn danger" onClick={() => setSheet('delete')}><Icon name="trash" size={18} /> Löschen</button>
      </div>

      {sheet === 'edit' && <ContractSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'manual' && <ManualSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'price' && <PriceSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'cancel' && <CancelSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && (
        <Sheet label="Vertrag löschen?" onClose={() => setSheet(null)}>
          <p className="small">„{c.name}“ kommt in den Papierkorb. {c.recurrence_id ? 'Die wiederkehrende Buchung im Haushaltsbuch wird ebenfalls entfernt; bereits gebuchte Zahlungen bleiben.' : ''}</p>
          <button className="btn danger" onClick={async () => { await app.contracts.delete(c.id, today); refresh(); toast('Gelöscht (Papierkorb)'); onDeleted(); }}>Endgültig in den Papierkorb</button>
        </Sheet>
      )}
    </>
  );
}

function ContractSheet({ c, onClose, onCreated }: { c?: Contract; onClose: () => void; onCreated?: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const cats = useAsync(() => app.ledger.categories('ausgabe'), []);
  const [name, setName] = useState(c?.name ?? '');
  const [provider, setProvider] = useState(c?.provider ?? '');
  const [category, setCategory] = useState(c?.category ?? 'sonstiges');
  const [cost, setCost] = useState(c ? moneyInput(c.cost) : '');
  const [interval, setInterval] = useState<Interval>(c?.cost_interval ?? 'monatlich');
  const [start, setStart] = useState(c?.start_date ?? today);
  const [minTerm, setMinTerm] = useState(String(c?.min_term_months ?? 12));
  const [renewal, setRenewal] = useState<Renewal>(c?.renewal ?? 'verlaengerung');
  const [renewalMonths, setRenewalMonths] = useState(String(c?.renewal_months ?? 1));
  const [noticeValue, setNoticeValue] = useState(String(c?.notice_value ?? 1));
  const [noticeUnit, setNoticeUnit] = useState<NoticeUnit>(c?.notice_unit ?? 'monate');
  const [toMonthEnd, setToMonthEnd] = useState(!!c?.to_month_end);
  const [consumer, setConsumer] = useState(c ? !!c.is_consumer : true);
  const [accountId, setAccountId] = useState('');
  const [catId, setCatId] = useState(c?.ledger_category_id ?? '');
  const [firstPayment, setFirstPayment] = useState('');
  const [reminder, setReminder] = useState(String(c?.reminder_days ?? 30));
  const [contractNo, setContractNo] = useState(c?.contract_no ?? '');
  const [customerNo, setCustomerNo] = useState(c?.customer_no ?? '');
  const [address, setAddress] = useState(c?.cancel_address ?? '');
  const [notes, setNotes] = useState(c?.notes ?? '');
  const [err, setErr] = useState('');

  async function save() {
    const m = parseCost(cost);
    if (!m) { setErr('Bitte gültige Kosten eingeben (0 für kostenlos)'); return; }
    const int = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
    const input: ContractInput = {
      name, provider, category, contractNo, customerNo, startDate: start, minTermMonths: int(minTerm), renewal,
      renewalMonths: renewal === 'verlaengerung' ? int(renewalMonths) : null, noticeValue: int(noticeValue), noticeUnit, toMonthEnd, consumer,
      cost: m, costInterval: interval, accountId: accountId || null, ledgerCategoryId: catId || null, firstPayment: firstPayment || null,
      reminderDays: int(reminder), cancelAddress: address, notes,
    };
    if (renewal === 'verlaengerung' && !(input.renewalMonths! > 0)) { setErr('Verlängerung in Monaten angeben'); return; }
    try {
      if (c) {
        await app.contracts.update(c.id, input, today, c.version);
        if (m.minor !== c.cost.minor) await app.contracts.changePrice(c.id, m, today, today, 'Geändert beim Bearbeiten');
        refresh(); toast('Gespeichert'); onClose();
      } else {
        const id = await app.contracts.create(input, today);
        refresh(); toast('Vertrag angelegt'); onClose(); onCreated?.(id);
      }
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Sheet label={c ? 'Vertrag bearbeiten' : 'Neuer Vertrag'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="cn">Bezeichnung</label><input id="cn" className="input" placeholder="z. B. Handyvertrag" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="cp">Anbieter</label><input id="cp" className="input" value={provider} onChange={(e) => setProvider(e.target.value)} /></div>
        <div className="field"><label htmlFor="cc">Art</label>
          <select id="cc" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(CONTRACT_CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ck">Kosten in €</label><input id="ck" className="input" inputMode="decimal" placeholder="0,00" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ci">Rhythmus</label>
            <select id="ci" className="input" value={interval} onChange={(e) => setInterval(e.target.value as Interval)}>
              {Object.entries(INTERVAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></div>
        </div>

        <h3 className="section-title">Laufzeit und Kündigung</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cs">Vertragsbeginn</label><input id="cs" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cm">Mindestlaufzeit (Monate)</label><input id="cm" className="input" inputMode="numeric" value={minTerm} onChange={(e) => setMinTerm(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="cr">Danach</label>
          <select id="cr" className="input" value={renewal} onChange={(e) => setRenewal(e.target.value as Renewal)}>
            {Object.entries(RENEWAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        {renewal === 'verlaengerung' && <div className="field"><label htmlFor="cv">Verlängerung um (Monate)</label><input id="cv" className="input" inputMode="numeric" value={renewalMonths} onChange={(e) => setRenewalMonths(e.target.value)} /></div>}
        {renewal !== 'keine' && (
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="cf">Kündigungsfrist</label><input id="cf" className="input" inputMode="numeric" value={noticeValue} onChange={(e) => setNoticeValue(e.target.value)} /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="cu">Einheit</label>
              <select id="cu" className="input" value={noticeUnit} onChange={(e) => setNoticeUnit(e.target.value as NoticeUnit)}>
                <option value="tage">Tage</option><option value="wochen">Wochen</option><option value="monate">Monate</option>
              </select></div>
          </div>
        )}
        {renewal === 'unbefristet' && <label className="row" style={{ padding: '4px 0' }}><input type="checkbox" className="toggle" checked={toMonthEnd} onChange={(e) => setToMonthEnd(e.target.checked)} /><span className="grow">nur zum Monatsende</span></label>}
        <label className="row" style={{ padding: '4px 0' }}><input type="checkbox" className="toggle" checked={consumer} onChange={(e) => setConsumer(e.target.checked)} /><span className="grow">Privat abgeschlossen (Verbrauchervertrag)</span></label>
        <div className="field"><label htmlFor="ce">Erinnerung (Tage vor Frist)</label><input id="ce" className="input" inputMode="numeric" value={reminder} onChange={(e) => setReminder(e.target.value)} /></div>

        {!c && (accounts.data?.length ?? 0) > 0 && (
          <>
            <h3 className="section-title">Haushaltsbuch</h3>
            <div className="field"><label htmlFor="ca">Abbuchung einplanen</label>
              <select id="ca" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Nicht einplanen</option>
                {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>von {a.name}</option>)}
              </select></div>
            {accountId && (
              <>
                <div className="field"><label htmlFor="cg">Kategorie</label>
                  <select id="cg" className="input" value={catId} onChange={(e) => setCatId(e.target.value)}>
                    <option value="">Ohne Kategorie</option>
                    {(cats.data ?? []).map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                  </select></div>
                <div className="field"><label htmlFor="c1">Erste Abbuchung (optional)</label><input id="c1" className="input" type="date" value={firstPayment} onChange={(e) => setFirstPayment(e.target.value)} /></div>
              </>
            )}
          </>
        )}

        <h3 className="section-title">Für das Kündigungsschreiben</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cvn">Vertragsnummer</label><input id="cvn" className="input" value={contractNo} onChange={(e) => setContractNo(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ckn">Kundennummer</label><input id="ckn" className="input" value={customerNo} onChange={(e) => setCustomerNo(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="cad">Anschrift für Kündigungen</label><textarea id="cad" className="input" rows={3} value={address} onChange={(e) => setAddress(e.target.value)} /></div>
        <div className="field"><label htmlFor="cno">Notizen</label><textarea id="cno" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

function ManualSheet({ c, onClose }: { c: Contract; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [deadline, setDeadline] = useState(c.manual_deadline ?? '');
  const [end, setEnd] = useState(c.manual_end ?? '');
  const [note, setNote] = useState(c.manual_note ?? '');
  const [err, setErr] = useState('');
  async function save(reset = false) {
    try {
      await app.contracts.setManual(c.id, reset ? {} : { deadline: deadline || null, end: end || null, note }, localToday());
      refresh(); toast(reset ? 'Berechnung wiederhergestellt' : 'Korrektur gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Frist korrigieren" onClose={onClose}>
      <p className="small muted">Berechnet: Frist {fmtDate(c.computed?.deadline)}, Ende {fmtDate(c.computed?.endDate)}. Die Berechnung bleibt sichtbar; deine Korrektur hat Vorrang.</p>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="md">Kündigen bis</label><input id="md" className="input" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></div>
        <div className="field"><label htmlFor="me">Vertragsende</label><input id="me" className="input" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        <div className="field"><label htmlFor="mn">Begründung</label><input id="mn" className="input" placeholder="z. B. laut Vertragsunterlagen" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Korrektur speichern</button>
      </form>
      {c.isManual && <button className="btn secondary" onClick={() => void save(true)}>Berechnung wieder verwenden</button>}
    </Sheet>
  );
}

function PriceSheet({ c, onClose }: { c: Contract; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const [cost, setCost] = useState(moneyInput(c.cost));
  const [from, setFrom] = useState(today);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    const m = parseCost(cost);
    if (!m) { setErr('Bitte gültigen Betrag eingeben'); return; }
    try { await app.contracts.changePrice(c.id, m, from, today, note); refresh(); toast('Preis geändert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Preisänderung" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="pn">Neuer Preis in € ({INTERVAL_LABEL[c.cost_interval]})</label><input id="pn" className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
        <div className="field"><label htmlFor="pv">Gültig ab</label><input id="pv" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field"><label htmlFor="pg">Anlass (optional)</label><input id="pg" className="input" placeholder="z. B. Preiserhöhung" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {c.recurrence_id && <p className="small muted">Die geplanten Abbuchungen im Haushaltsbuch werden angepasst.</p>}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function CancelSheet({ c, onClose }: { c: Contract; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const [on, setOn] = useState(today);
  const [end, setEnd] = useState(c.endDate ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try { await app.contracts.markCancelled(c.id, on, end, today); refresh(); toast('Kündigung eingetragen'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Kündigung eintragen" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="kd">Gekündigt am</label><input id="kd" className="input" type="date" value={on} onChange={(e) => setOn(e.target.value)} /></div>
        <div className="field"><label htmlFor="ke">Vertrag endet am</label><input id="ke" className="input" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        {c.deadline && on > c.deadline && <p className="small" role="alert" style={{ color: 'var(--warn)' }}>Nach der berechneten Frist ({fmtDate(c.deadline)}) – das Ende verschiebt sich voraussichtlich. Bitte die Bestätigung des Anbieters abwarten.</p>}
        {c.recurrence_id && <p className="small muted">Die wiederkehrende Buchung endet mit dem Vertragsende.</p>}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!end}>Kündigung eintragen</button>
      </form>
    </Sheet>
  );
}

function LetterView({ c, onBack }: { c: Contract; onBack: () => void }) {
  const { app, toast } = useApp();
  const today = localToday();
  const sender = useAsync(() => app.settings.get<Sender>(SENDER_KEY, { name: '', address: '' }), []);
  const [s, setS] = useState<Sender | null>(null);
  const cur = s ?? sender.data ?? { name: '', address: '' };
  const text = cancellationLetter(c, cur, today);

  async function keepSender() { await app.settings.set(SENDER_KEY, cur); toast('Absender gespeichert'); }

  return (
    <>
      <TopBar title="Kündigungsschreiben" large={false} onBack={onBack} backLabel={c.name} />
      <section className="no-print">
        <h3 className="section-title">Absender</h3>
        <div className="field"><label htmlFor="sn">Dein Name</label><input id="sn" className="input" value={cur.name} onChange={(e) => setS({ ...cur, name: e.target.value })} onBlur={() => void keepSender()} /></div>
        <div className="field"><label htmlFor="sa">Deine Anschrift</label><textarea id="sa" className="input" rows={2} value={cur.address} onChange={(e) => setS({ ...cur, address: e.target.value })} onBlur={() => void keepSender()} /></div>
      </section>
      <pre className="card letter" data-testid="brief" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{text}</pre>
      <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button className="btn" onClick={() => navigator.clipboard?.writeText(text).then(() => toast('Text kopiert'), () => toast('Kopieren nicht möglich'))}>Text kopieren</button>
        {typeof navigator.share === 'function' && <button className="btn secondary" onClick={() => void navigator.share({ title: `Kündigung ${c.name}`, text }).catch(() => undefined)}>Teilen (z. B. Mail)</button>}
        <button className="btn secondary" onClick={() => window.print()}>Drucken oder als PDF sichern</button>
      </div>
      <p className="footnote no-print">Vorlage – bitte prüfen und unterschreiben. Für den Nachweis eignen sich Einschreiben, Fax mit Sendebericht oder der Kündigungsbutton auf der Anbieter-Website. Der Text verlässt das Gerät nur, wenn du ihn kopierst oder teilst.</p>
    </>
  );
}
