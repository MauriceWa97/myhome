import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, money, parseEuroInput, type Money } from '../../../core/money';
import {
  CHANNEL_LABEL, DEFECT_STATUS_LABEL, DEPOSIT_FORM_LABEL, RENT_REASON_LABEL, tenantNotice,
  type Contract, type Defect, type DefectStatus, type DepositForm, type Letter, type LetterChannel, type RentReason, type Statement,
} from '../../../modules/lease/lease';
import { moneyInput } from '../finance/forms';
import { Attachments } from '../documents/parts';

function parseAmount(s: string): Money | null | 'fehler' {
  if (!s.trim()) return null;
  try { const m = parseEuroInput(s); return m.minor < 0n ? 'fehler' : m; } catch { return 'fehler'; }
}
const abs = (m: Money) => formatMoney(m).replace('-', '');
const nextFirst = () => { const d = new Date(); d.setMonth(d.getMonth() + 1, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };

type View = 'vertrag' | 'nebenkosten' | 'maengel' | 'schreiben';

/** Mietwohnung (Modul 26). */
export function LeaseScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const list = useAsync(() => app.lease.contracts(today), [tick]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [view, setView] = useState<View>('vertrag');
  const [create, setCreate] = useState(false);
  const all = list.data ?? [];
  const c = all.find((x) => x.id === chosen) ?? all.find((x) => x.active) ?? all[0];
  if (list.data && !c) {
    return (
      <>
        <TopBar title="Mietwohnung" onBack={pop} />
        <p className="muted">Trage deinen Mietvertrag ein: Miete mit Nebenkosten, Kaution, Vermieter. Danach kannst du Nebenkostenabrechnungen prüfen, Mängel melden und den Schriftverkehr festhalten.</p>
        <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Mietvertrag anlegen</button>
        {create && <ContractSheet onClose={() => setCreate(false)} />}
      </>
    );
  }
  if (!c) return <TopBar title="Mietwohnung" onBack={pop} />;
  return (
    <>
      <TopBar title="Mietwohnung" onBack={pop} />
      {all.length > 1 && (
        <div className="field"><label htmlFor="lv">Mietvertrag</label>
          <select id="lv" className="input" value={c.id} onChange={(e) => setChosen(e.target.value)}>
            {all.map((x) => <option key={x.id} value={x.id}>{x.residenceName} ({x.active ? 'aktuell' : `bis ${fmtDate(x.ended_on)}`})</option>)}
          </select></div>
      )}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <span>{c.residenceName}</span><strong className="num" style={{ fontSize: 22 }} data-testid="miete-gesamt">{c.rent ? formatMoney(c.rent.total) : '–'}</strong>
        </div>
        {c.rent && <div className="small muted">Kalt {formatMoney(c.rent.cold)} · Nebenkosten {formatMoney(c.rent.utilities)}{c.rent.heating.minor ? ` · Heizung ${formatMoney(c.rent.heating)}` : ''} · seit {fmtDate(c.rent.valid_from)}</div>}
        {!c.active && <div className="small">Mietverhältnis beendet am {fmtDate(c.ended_on)}</div>}
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Bereich">
        {([['vertrag', 'Vertrag'], ['nebenkosten', 'Nebenkosten'], ['maengel', 'Mängel'], ['schreiben', 'Schriftverkehr']] as [View, string][]).map(([k, l]) => (
          <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'vertrag' && <ContractView c={c} />}
      {view === 'nebenkosten' && <StatementsView c={c} />}
      {view === 'maengel' && <DefectsView c={c} />}
      {view === 'schreiben' && <LettersView c={c} />}
      <p className="footnote">Rechtliche Angaben sind eine Orientierung nach BGB, keine Rechtsberatung. Bei Streit hilft z. B. ein Mieterverein.</p>
    </>
  );
}

function ContractView({ c }: { c: Contract }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const ledgerOn = app.registry.isEnabled('finance.ledger');
  const mismatch = useAsync(() => app.lease.recurrenceMismatch(c.id, today), [tick, c.id]);
  const recurrenceOk = useAsync(() => (ledgerOn && c.recurrence_id ? app.ledger.recurrences().then((l) => l.some((r) => r.id === c.recurrence_id)) : Promise.resolve(false)), [tick, c.id]);
  const [sheet, setSheet] = useState<'edit' | 'rent' | 'notice' | 'book' | 'end' | 'deposit' | 'delete' | null>(null);
  const act = async (f: () => Promise<unknown>, msg: string) => { try { await f(); refresh(); toast(msg); } catch (e) { toast((e as Error).message); } };
  return (
    <>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={() => setSheet('rent')}>Mietänderung</button>
        <button type="button" className="chip" onClick={() => setSheet('notice')}>Kündigung berechnen</button>
        {ledgerOn && !recurrenceOk.data && recurrenceOk.data !== undefined && <button type="button" className="chip" onClick={() => setSheet('book')}>Miete ins Haushaltsbuch</button>}
      </div>
      {mismatch.data && (
        <div className="card small">
          Im Haushaltsbuch ist die Miete mit {formatMoney(mismatch.data.booked)} geplant, aktuell gelten {formatMoney(mismatch.data.rent)}.
          <div className="row"><button type="button" className="chip" onClick={() => act(() => app.lease.syncRecurrence(c.id, today), 'Haushaltsbuch angepasst')}>Betrag anpassen</button></div>
        </div>
      )}
      <Section title="Vertrag">
        <Row title="Vermieter" sub={[c.landlord, c.landlord_contact].filter(Boolean).join(' · ')} chevron={false} />
        {c.manager && <Row title="Hausverwaltung" sub={[c.manager, c.manager_contact].filter(Boolean).join(' · ')} chevron={false} />}
        <Row title="Mietbeginn" right={fmtDate(c.start_date)} chevron={false} />
        {c.fixed_until && <Row title="Kündigung frühestens zum" right={fmtDate(c.fixed_until)} chevron={false} />}
        {c.rent_kind !== 'normal' && <Row title="Mietart" right={c.rent_kind === 'staffel' ? 'Staffelmiete' : 'Indexmiete'} chevron={false} />}
        {c.notes && <Row title="Notizen" sub={c.notes} chevron={false} />}
      </Section>
      <Section title="Kaution" footer={c.depositWarning ?? undefined}>
        {c.deposit ? <Row title={<span className="num">{formatMoney(c.deposit)}</span>} sub={[c.deposit_form ? DEPOSIT_FORM_LABEL[c.deposit_form] : null, c.deposit_paid_on ? `gezahlt ${fmtDate(c.deposit_paid_on)}` : null, c.deposit_note].filter(Boolean).join(' · ') || undefined} chevron={false} />
          : <Row title={<span className="muted">keine Kaution eingetragen</span>} chevron={false} />}
        {c.deposit_returned_on && <Row title="Zurückerhalten" right={<span className="num">{c.deposit_returned_minor !== null ? formatMoney(money(c.deposit_returned_minor)) : '–'}</span>} sub={fmtDate(c.deposit_returned_on)} chevron={false} />}
        {c.ended_on && !c.deposit_returned_on && <div className="row"><button type="button" className="chip" onClick={() => setSheet('deposit')}>Kaution zurückerhalten</button></div>}
      </Section>
      <Section title={`Mietverlauf (${c.rents.length})`}>
        {c.rents.map((r) => (
          <Row key={r.id} title={<span className="num">{formatMoney(r.total)}</span>} sub={`ab ${fmtDate(r.valid_from)} · ${RENT_REASON_LABEL[r.reason]} · kalt ${formatMoney(r.cold)}${r.note ? ` · ${r.note}` : ''}`}
            right={c.rents.length > 1 ? <button className="iconbtn" aria-label={`Eintrag ab ${fmtDate(r.valid_from)} löschen`} onClick={() => act(() => app.lease.deleteRent(r.id), 'Gelöscht')}><Icon name="trash" size={18} /></button> : undefined} chevron={false} />
        ))}
      </Section>
      <Attachments entityType="lease_contract" entityId={c.id} relation="vertrag" title="Mietvertrag & Unterlagen" defaultCategory="wohnung" />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={() => setSheet('edit')}>Vertrag bearbeiten</button>
        {c.ended_on ? <button type="button" className="chip" onClick={() => act(() => app.lease.endContract(c.id, null), 'Wieder aktiv')}>Doch nicht beendet</button>
          : <button type="button" className="chip" onClick={() => setSheet('end')}>Mietverhältnis beendet</button>}
        <button type="button" className="chip" onClick={() => setSheet('delete')}>Löschen</button>
      </div>
      {sheet === 'edit' && <ContractSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'rent' && <RentSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'notice' && <NoticeSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'book' && <BookRentSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'end' && <DateSheet label="Mietverhältnis beendet am" onSave={(d) => act(() => app.lease.endContract(c.id, d), 'Eingetragen')} onClose={() => setSheet(null)} />}
      {sheet === 'deposit' && <DepositSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && (
        <Sheet label="Mietvertrag löschen?" onClose={() => setSheet(null)}>
          <p className="small">Der Vertrag mit Mietverlauf, Abrechnungen, Mängeln und Schriftverkehr kommt in den Papierkorb. Dokumente bleiben in der Ablage.</p>
          <button className="btn danger" onClick={async () => { await app.lease.deleteContract(c.id); refresh(); toast('Gelöscht (Papierkorb)'); setSheet(null); }}>In den Papierkorb</button>
        </Sheet>
      )}
    </>
  );
}

function DateSheet({ label, onSave, onClose }: { label: string; onSave: (d: string) => Promise<unknown>; onClose: () => void }) {
  const [d, setD] = useState(localToday());
  return (
    <Sheet label={label} onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); await onSave(d); onClose(); }}>
        <div className="field"><label htmlFor="dsd">Datum</label><input id="dsd" className="input" type="date" value={d} onChange={(e) => setD(e.target.value)} /></div>
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function DepositSheet({ c, onClose }: { c: Contract; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [amount, setAmount] = useState(c.deposit ? moneyInput(c.deposit) : '');
  const [date, setDate] = useState(localToday());
  const [err, setErr] = useState('');
  return (
    <Sheet label="Kaution zurückerhalten" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); const a = parseAmount(amount); if (a === 'fehler') { setErr('Betrag ungültig'); return; } try { await app.lease.depositReturned(c.id, a, date); refresh(); toast('Eingetragen'); onClose(); } catch (er) { setErr((er as Error).message); } }}>
        <div className="field"><label htmlFor="kb">Betrag in € (mit Zinsen)</label><input id="kb" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="kd">Erhalten am</label><input id="kd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function ContractSheet({ c, onClose }: { c?: Contract; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const residences = useAsync(() => app.inventory.residences(), []);
  const [residenceId, setResidenceId] = useState(c?.residence_id ?? '');
  const [landlord, setLandlord] = useState(c?.landlord ?? '');
  const [landlordContact, setLandlordContact] = useState(c?.landlord_contact ?? '');
  const [manager, setManager] = useState(c?.manager ?? '');
  const [managerContact, setManagerContact] = useState(c?.manager_contact ?? '');
  const [start, setStart] = useState(c?.start_date ?? '');
  const [fixedUntil, setFixedUntil] = useState(c?.fixed_until ?? '');
  const [rentKind, setRentKind] = useState<'normal' | 'staffel' | 'index'>(c?.rent_kind ?? 'normal');
  const [cold, setCold] = useState('');
  const [utilities, setUtilities] = useState('');
  const [heating, setHeating] = useState('');
  const [deposit, setDeposit] = useState(c?.deposit ? moneyInput(c.deposit) : '');
  const [depositForm, setDepositForm] = useState<DepositForm | ''>(c?.deposit_form ?? '');
  const [depositPaid, setDepositPaid] = useState(c?.deposit_paid_on ?? '');
  const [notes, setNotes] = useState(c?.notes ?? '');
  const [err, setErr] = useState('');
  const resId = residenceId || residences.data?.find((r) => r.is_current)?.id || residences.data?.[0]?.id || '';
  async function save() {
    const d = parseAmount(deposit), k = parseAmount(cold), u = parseAmount(utilities), h = parseAmount(heating);
    if ([d, k, u, h].includes('fehler')) { setErr('Beträge bitte als Euro-Betrag eingeben'); return; }
    try {
      const rid = resId || await app.inventory.createResidence({ name: 'Meine Wohnung', moveIn: start || null });
      const input = { residenceId: rid, landlord, landlordContact, manager, managerContact, startDate: start, fixedUntil: fixedUntil || null, deposit: d as Money | null, depositForm: depositForm || null, depositPaidOn: depositPaid || null, rentKind, notes };
      if (c) await app.lease.updateContract(c.id, input, c.version);
      else {
        if (!k) { setErr('Kaltmiete fehlt'); return; }
        await app.lease.createContract(input, { validFrom: start, cold: k as Money, utilities: u as Money | null, heating: h as Money | null });
      }
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={c ? 'Mietvertrag bearbeiten' : 'Mietvertrag anlegen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {(residences.data?.length ?? 0) > 1 && (
          <div className="field"><label htmlFor="cr">Wohnung</label>
            <select id="cr" className="input" value={resId} onChange={(e) => setResidenceId(e.target.value)}>
              {(residences.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select></div>
        )}
        <div className="field"><label htmlFor="cl">Vermieter</label><input id="cl" className="input" value={landlord} onChange={(e) => setLandlord(e.target.value)} /></div>
        <div className="field"><label htmlFor="clc">Kontakt Vermieter</label><input id="clc" className="input" placeholder="Telefon, E-Mail oder Adresse" value={landlordContact} onChange={(e) => setLandlordContact(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cm">Hausverwaltung</label><input id="cm" className="input" value={manager} onChange={(e) => setManager(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cmc">Kontakt Verwaltung</label><input id="cmc" className="input" value={managerContact} onChange={(e) => setManagerContact(e.target.value)} /></div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cs">Mietbeginn</label><input id="cs" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cf">Kündigung frühestens zum (optional)</label><input id="cf" className="input" type="date" value={fixedUntil} onChange={(e) => setFixedUntil(e.target.value)} /></div>
        </div>
        {!c && (
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="ck">Kaltmiete in €</label><input id="ck" className="input" inputMode="decimal" value={cold} onChange={(e) => setCold(e.target.value)} /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="cu">Nebenkosten in €</label><input id="cu" className="input" inputMode="decimal" value={utilities} onChange={(e) => setUtilities(e.target.value)} /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="ch">Heizkosten in €</label><input id="ch" className="input" inputMode="decimal" value={heating} onChange={(e) => setHeating(e.target.value)} /></div>
          </div>
        )}
        <div className="field"><label htmlFor="ca">Mietart</label>
          <select id="ca" className="input" value={rentKind} onChange={(e) => setRentKind(e.target.value as 'normal' | 'staffel' | 'index')}>
            <option value="normal">normale Miete</option><option value="staffel">Staffelmiete</option><option value="index">Indexmiete</option>
          </select></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cd">Kaution in €</label><input id="cd" className="input" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cdf">Kautionsform</label>
            <select id="cdf" className="input" value={depositForm} onChange={(e) => setDepositForm(e.target.value as DepositForm | '')}>
              <option value="">–</option>
              {Object.entries(DEPOSIT_FORM_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></div>
        </div>
        <div className="field"><label htmlFor="cdp">Kaution gezahlt am</label><input id="cdp" className="input" type="date" value={depositPaid} onChange={(e) => setDepositPaid(e.target.value)} /></div>
        <div className="field"><label htmlFor="cn">Notizen</label><textarea id="cn" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!landlord.trim() || !start}>Speichern</button>
      </form>
    </Sheet>
  );
}

function RentSheet({ c, onClose }: { c: Contract; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const cur = c.rent;
  const [validFrom, setValidFrom] = useState(nextFirst());
  const [cold, setCold] = useState(cur ? moneyInput(cur.cold) : '');
  const [utilities, setUtilities] = useState(cur ? moneyInput(cur.utilities) : '');
  const [heating, setHeating] = useState(cur ? moneyInput(cur.heating) : '');
  const [reason, setReason] = useState<RentReason>(c.rent_kind === 'staffel' ? 'staffel' : c.rent_kind === 'index' ? 'index' : 'erhoehung');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const k = parseAmount(cold);
  const hints = useAsync(() => (reason === 'erhoehung' && k && k !== 'fehler' ? app.lease.checkIncrease(c.id, validFrom, k) : Promise.resolve([] as string[])), [validFrom, cold, reason]);
  async function save() {
    const u = parseAmount(utilities), h = parseAmount(heating);
    if (!k || k === 'fehler' || u === 'fehler' || h === 'fehler') { setErr('Beträge bitte als Euro-Betrag eingeben'); return; }
    try { await app.lease.addRent(c.id, { validFrom, cold: k, utilities: u, heating: h, reason, note }); refresh(); toast('Mietänderung eingetragen'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Mietänderung" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="rv">Gültig ab</label><input id="rv" className="input" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="rr">Grund</label>
            <select id="rr" className="input" value={reason} onChange={(e) => setReason(e.target.value as RentReason)}>
              {Object.entries(RENT_REASON_LABEL).filter(([key]) => key !== 'vertrag').map(([key, v]) => <option key={key} value={key}>{v}</option>)}
            </select></div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="rk">Kaltmiete in €</label><input id="rk" className="input" inputMode="decimal" value={cold} onChange={(e) => setCold(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ru">Nebenkosten in €</label><input id="ru" className="input" inputMode="decimal" value={utilities} onChange={(e) => setUtilities(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="rh">Heizkosten in €</label><input id="rh" className="input" inputMode="decimal" value={heating} onChange={(e) => setHeating(e.target.value)} /></div>
        </div>
        {(hints.data ?? []).map((h, i) => <p key={i} className="small" style={{ color: 'var(--warn)' }}>{h}</p>)}
        <div className="field"><label htmlFor="rn">Notiz</label><input id="rn" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function NoticeSheet({ c, onClose }: { c: Contract; onClose: () => void }) {
  const [date, setDate] = useState(localToday());
  const calc = /^\d{4}-\d{2}-\d{2}$/.test(date) ? tenantNotice(date, c.fixed_until) : null;
  return (
    <Sheet label="Kündigung durch dich" onClose={onClose}>
      <div className="field"><label htmlFor="nd">Wenn die Kündigung zugeht am</label><input id="nd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      {calc && (
        <>
          <div className="card">
            <div className="small muted">Mietende</div>
            <div style={{ fontSize: 20, fontWeight: 600 }} data-testid="mietende">{fmtDate(calc.endDate)}</div>
            <div className="small muted">Zugang spätestens {fmtDate(calc.lastDay)}</div>
          </div>
          <ol className="small" style={{ paddingLeft: 20 }}>{calc.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        </>
      )}
    </Sheet>
  );
}

function BookRentSheet({ c, onClose }: { c: Contract; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const [account, setAccount] = useState('');
  const [start, setStart] = useState(nextFirst());
  const [err, setErr] = useState('');
  return (
    <Sheet label="Miete ins Haushaltsbuch" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); try { await app.lease.createRentRecurrence(c.id, account, start, localToday()); refresh(); toast('Monatliche Mietzahlung angelegt'); onClose(); } catch (er) { setErr((er as Error).message); } }}>
        <p className="small muted">Legt die Gesamtmiete ({c.rent ? formatMoney(c.rent.total) : '–'}) als monatliche Ausgabe an. Ändert sich die Miete, bietet MyHome das Anpassen an.</p>
        <div className="field"><label htmlFor="ba">Konto</label>
          <select id="ba" className="input" value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">Bitte wählen</option>
            {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></div>
        <div className="field"><label htmlFor="bs">Erste Zahlung</label><input id="bs" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        {(accounts.data?.length ?? 0) === 0 && <p className="small">Lege zuerst ein Konto im Haushaltsbuch an.</p>}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!account}>Anlegen</button>
      </form>
    </Sheet>
  );
}

// ---------- Nebenkosten ----------
function StatementsView({ c }: { c: Contract }) {
  const { app, tick } = useApp();
  const list = useAsync(() => app.lease.statements(c.id), [tick, c.id]);
  const [sheet, setSheet] = useState<{ s?: Statement; view?: boolean } | null>(null);
  return (
    <>
      <button className="btn secondary" onClick={() => setSheet({})}><Icon name="plus" size={18} /> Abrechnung erfassen</button>
      <Section title="Abrechnungen">
        {(list.data ?? []).map((s) => (
          <Row key={s.id} icon="list" title={`${fmtDate(s.period_from)} – ${fmtDate(s.period_to)}`}
            sub={[s.kind === 'guthaben' ? `Guthaben ${abs(s.balance)}` : s.kind === 'nachzahlung' ? `Nachzahlung ${abs(s.balance)}` : 'ausgeglichen', s.late ? 'zu spät zugegangen' : null, s.settled_on ? 'erledigt' : null, !s.objection_sent_on ? `Einwendungen bis ${fmtDate(s.objectionUntil)}` : 'Einwand geschickt'].filter(Boolean).join(' · ')}
            onClick={() => setSheet({ s, view: true })} />
        ))}
        {list.data?.length === 0 && <Row title={<span className="muted">Noch keine Abrechnung</span>} chevron={false} />}
      </Section>
      {sheet && !sheet.view && <StatementSheet c={c} s={sheet.s} onClose={() => setSheet(null)} />}
      {sheet?.view && sheet.s && <StatementView s={sheet.s} onEdit={() => setSheet({ s: sheet.s })} onClose={() => setSheet(null)} />}
    </>
  );
}

function StatementView({ s, onEdit, onClose }: { s: Statement; onEdit: () => void; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const ledgerOn = app.registry.isEnabled('finance.ledger');
  const accounts = useAsync(() => (ledgerOn ? app.ledger.accounts() : Promise.resolve([])), []);
  const [account, setAccount] = useState('');
  const act = async (f: () => Promise<unknown>, msg: string) => { try { await f(); refresh(); toast(msg); onClose(); } catch (e) { toast((e as Error).message); } };
  return (
    <Sheet label={`Nebenkosten ${fmtDate(s.period_from)} – ${fmtDate(s.period_to)}`} onClose={onClose}>
      <div className="card">
        <div className="small muted">{s.kind === 'guthaben' ? 'Guthaben' : s.kind === 'nachzahlung' ? 'Nachzahlung' : 'Saldo'}</div>
        <div style={{ fontSize: 22, fontWeight: 600 }} className="num" data-testid="nk-saldo">{abs(s.balance)}</div>
        <div className="small muted">Kosten {formatMoney(s.costs)} · Vorauszahlungen {formatMoney(s.prepaid)}</div>
      </div>
      <Section title="Fristen">
        <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>{s.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
      </Section>
      {!s.settled_on && s.balance.minor !== 0n && (
        <>
          {ledgerOn && (accounts.data?.length ?? 0) > 0 && (
            <div className="field"><label htmlFor="sa">Im Haushaltsbuch buchen</label>
              <select id="sa" className="input" value={account} onChange={(e) => setAccount(e.target.value)}>
                <option value="">Nicht buchen</option>
                {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{s.kind === 'guthaben' ? 'Eingang auf' : 'Ausgabe von'} {a.name}</option>)}
              </select></div>
          )}
          <button className="btn" onClick={() => act(() => app.lease.settleStatement(s.id, today, account || null), s.kind === 'guthaben' ? 'Guthaben eingetragen' : 'Nachzahlung eingetragen')}>{s.kind === 'guthaben' ? 'Guthaben erhalten' : 'Nachzahlung bezahlt'}</button>
        </>
      )}
      {s.settled_on && <p className="small">Erledigt am {fmtDate(s.settled_on)}{s.tx_id ? ' · im Haushaltsbuch' : ''}</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {!s.objection_sent_on ? <button type="button" className="chip" onClick={() => act(() => app.lease.objectionSent(s.id, today), 'Einwand eingetragen')}>Einwand heute geschickt</button>
          : <button type="button" className="chip" onClick={() => act(() => app.lease.objectionSent(s.id, null), 'Zurückgesetzt')}>Einwand vom {fmtDate(s.objection_sent_on)} zurücknehmen</button>}
        <button type="button" className="chip" onClick={onEdit}>Bearbeiten</button>
        <button type="button" className="chip" onClick={() => act(() => app.lease.deleteStatement(s.id), 'Gelöscht (Papierkorb)')}>Löschen</button>
      </div>
      <Attachments entityType="lease_statement" entityId={s.id} title="Abrechnung & Belege" defaultCategory="wohnung" />
    </Sheet>
  );
}

function StatementSheet({ c, s, onClose }: { c: Contract; s?: Statement; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const y = String(new Date().getFullYear() - 1);
  const [from, setFrom] = useState(s?.period_from ?? `${y}-01-01`);
  const [to, setTo] = useState(s?.period_to ?? `${y}-12-31`);
  const [received, setReceived] = useState(s?.received_on ?? localToday());
  const [costs, setCosts] = useState(s ? moneyInput(s.costs) : '');
  const [prepaid, setPrepaid] = useState(s ? moneyInput(s.prepaid) : '');
  const [notes, setNotes] = useState(s?.notes ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const k = parseAmount(costs), p = parseAmount(prepaid);
    if (!k || !p || k === 'fehler' || p === 'fehler') { setErr('Bitte Kosten und Vorauszahlungen als Euro-Betrag eingeben'); return; }
    const input = { periodFrom: from, periodTo: to, receivedOn: received, costs: k, prepaid: p, notes };
    try { if (s) await app.lease.updateStatement(s.id, input, s.version); else await app.lease.addStatement(c.id, input); refresh(); toast('Gespeichert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={s ? 'Abrechnung bearbeiten' : 'Nebenkostenabrechnung'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="sf">Zeitraum von</label><input id="sf" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="st">bis</label><input id="st" className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="sr">Bei dir eingegangen am</label><input id="sr" className="input" type="date" value={received} onChange={(e) => setReceived(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="sk">Deine Kosten laut Abrechnung in €</label><input id="sk" className="input" inputMode="decimal" value={costs} onChange={(e) => setCosts(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="sp">Deine Vorauszahlungen in €</label><input id="sp" className="input" inputMode="decimal" value={prepaid} onChange={(e) => setPrepaid(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="sn">Notizen</label><textarea id="sn" className="input" rows={2} placeholder="z. B. Hausmeisterkosten gestiegen, Belege anfordern" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

// ---------- Mängel ----------
function DefectsView({ c }: { c: Contract }) {
  const { app, tick } = useApp();
  const today = localToday();
  const list = useAsync(() => app.lease.defects(c.id, today), [tick, c.id]);
  const [sheet, setSheet] = useState<{ d?: Defect; view?: boolean } | null>(null);
  const open = (list.data ?? []).filter((d) => d.open), done = (list.data ?? []).filter((d) => !d.open);
  const row = (d: Defect) => (
    <Row key={d.id} icon={d.open ? 'alert' : 'check'} title={d.title}
      sub={<span style={{ color: d.overdue ? 'var(--warn)' : undefined }}>{[DEFECT_STATUS_LABEL[d.status], d.roomName, d.fix_by && d.open ? `Frist ${fmtDate(d.fix_by)}` : null, d.fixed_on ? `behoben ${fmtDate(d.fixed_on)}` : null].filter(Boolean).join(' · ')}</span>}
      onClick={() => setSheet({ d, view: true })} />
  );
  return (
    <>
      <button className="btn secondary" onClick={() => setSheet({})}><Icon name="plus" size={18} /> Mangel erfassen</button>
      <Section title="Offen" footer="Mängel immer schriftlich melden (z. B. E-Mail mit Fotos) und das Datum eintragen.">
        {open.map(row)}
        {list.data && open.length === 0 && <Row title={<span className="muted">Keine offenen Mängel</span>} chevron={false} />}
      </Section>
      {done.length > 0 && <Section title="Erledigt">{done.map(row)}</Section>}
      {sheet && !sheet.view && <DefectSheet c={c} d={sheet.d} onClose={() => setSheet(null)} />}
      {sheet?.view && sheet.d && <DefectView c={c} d={sheet.d} onEdit={() => setSheet({ d: sheet.d })} onClose={() => setSheet(null)} />}
    </>
  );
}

function DefectView({ c, d, onEdit, onClose }: { c: Contract; d: Defect; onEdit: () => void; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const letters = useAsync(() => app.lease.letters(c.id, today, { type: 'lease_defect', id: d.id }), [tick, d.id]);
  const [letter, setLetter] = useState(false);
  const set = async (s: DefectStatus, msg: string) => { await app.lease.setDefectStatus(d.id, s, today); refresh(); toast(msg); onClose(); };
  if (letter) return <LetterSheet c={c} about={{ type: 'lease_defect', id: d.id }} defaultSubject={`Mängelanzeige: ${d.title}`} onClose={() => setLetter(false)} />;
  return (
    <Sheet label={d.title} onClose={onClose}>
      <div className="card">
        <div style={{ fontSize: 18, fontWeight: 600 }} data-testid="mangel-stand">{DEFECT_STATUS_LABEL[d.status]}</div>
        <div className="small muted">{[`bemerkt ${fmtDate(d.noticed_on)}`, d.reported_on ? `gemeldet ${fmtDate(d.reported_on)}` : null, d.fix_by ? `Frist bis ${fmtDate(d.fix_by)}` : null, d.roomName].filter(Boolean).join(' · ')}</div>
        {d.description && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{d.description}</p>}
        {d.reduction_note && <p className="small">Minderung: {d.reduction_note}</p>}
      </div>
      {d.status === 'offen' && <p className="small" style={{ color: 'var(--warn)' }}>Melde den Mangel unverzüglich; sonst können Minderung und Schadensersatz entfallen (§ 536c BGB).</p>}
      {d.open && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {d.status === 'offen' && <button type="button" className="chip on" onClick={() => set('gemeldet', 'Als gemeldet eingetragen')}>Heute gemeldet</button>}
          {d.status !== 'in-bearbeitung' && d.status !== 'offen' && <button type="button" className="chip" onClick={() => set('in-bearbeitung', 'In Bearbeitung')}>In Bearbeitung</button>}
          <button type="button" className="chip" onClick={() => set('behoben', 'Behoben')}>Behoben</button>
          <button type="button" className="chip" onClick={() => set('abgelehnt', 'Abgelehnt')}>Abgelehnt</button>
        </div>
      )}
      <Section title="Schriftverkehr dazu">
        {(letters.data ?? []).map((l) => <Row key={l.id} title={l.subject} sub={`${fmtDate(l.date)} · ${l.direction === 'ein' ? 'eingegangen' : 'verschickt'} · ${CHANNEL_LABEL[l.channel]}`} chevron={false} />)}
        <div className="row"><button type="button" className="chip" onClick={() => setLetter(true)}>Schreiben festhalten</button></div>
      </Section>
      <Attachments entityType="lease_defect" entityId={d.id} title="Fotos & Nachweise" defaultCategory="wohnung" />
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="chip" onClick={onEdit}>Bearbeiten</button>
        <button type="button" className="chip" onClick={async () => { await app.lease.deleteDefect(d.id); refresh(); toast('Gelöscht (Papierkorb)'); onClose(); }}>Löschen</button>
      </div>
    </Sheet>
  );
}

function DefectSheet({ c, d, onClose }: { c: Contract; d?: Defect; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const rooms = useAsync(() => app.inventory.rooms(c.residence_id), []);
  const [title, setTitle] = useState(d?.title ?? '');
  const [roomId, setRoomId] = useState(d?.room_id ?? '');
  const [noticed, setNoticed] = useState(d?.noticed_on ?? localToday());
  const [reported, setReported] = useState(d?.reported_on ?? '');
  const [fixBy, setFixBy] = useState(d?.fix_by ?? '');
  const [description, setDescription] = useState(d?.description ?? '');
  const [reduction, setReduction] = useState(d?.reduction_note ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const input = { title, roomId: roomId || null, noticedOn: noticed, reportedOn: reported || null, fixBy: fixBy || null, description, reductionNote: reduction };
    try { if (d) await app.lease.updateDefect(d.id, input, d.version); else await app.lease.addDefect(c.id, input); refresh(); toast('Gespeichert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={d ? 'Mangel bearbeiten' : 'Mangel erfassen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="mt">Was ist kaputt?</label><input id="mt" className="input" placeholder="z. B. Heizung im Bad bleibt kalt" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        {(rooms.data?.length ?? 0) > 0 && (
          <div className="field"><label htmlFor="mr">Raum</label>
            <select id="mr" className="input" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">–</option>
              {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select></div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="mn">Bemerkt am</label><input id="mn" className="input" type="date" value={noticed} onChange={(e) => setNoticed(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="mg">Gemeldet am</label><input id="mg" className="input" type="date" value={reported} onChange={(e) => setReported(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="mf">Frist zur Beseitigung (optional)</label><input id="mf" className="input" type="date" value={fixBy} onChange={(e) => setFixBy(e.target.value)} /></div>
        <div className="field"><label htmlFor="md">Beschreibung</label><textarea id="md" className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="field"><label htmlFor="mm">Mietminderung (Notiz)</label><input id="mm" className="input" placeholder="z. B. 10 % unter Vorbehalt ab 01.12." value={reduction} onChange={(e) => setReduction(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!title.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

// ---------- Schriftverkehr ----------
function LettersView({ c }: { c: Contract }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const list = useAsync(() => app.lease.letters(c.id, today), [tick, c.id]);
  const [sheet, setSheet] = useState<{ l?: Letter } | null>(null);
  const [open, setOpen] = useState<Letter | null>(null);
  return (
    <>
      <button className="btn secondary" onClick={() => setSheet({})}><Icon name="plus" size={18} /> Schreiben festhalten</button>
      <Section title="Schriftverkehr">
        {(list.data ?? []).map((l) => (
          <Row key={l.id} icon={l.direction === 'ein' ? 'backup' : 'swap'} title={l.subject}
            sub={<span style={{ color: l.overdue ? 'var(--warn)' : undefined }}>{[fmtDate(l.date), l.direction === 'ein' ? 'eingegangen' : 'verschickt', CHANNEL_LABEL[l.channel], l.waiting ? `Antwort bis ${fmtDate(l.answer_by)}` : null, l.answered_on ? `beantwortet ${fmtDate(l.answered_on)}` : null].filter(Boolean).join(' · ')}</span>}
            onClick={() => setOpen(l)} />
        ))}
        {list.data?.length === 0 && <Row title={<span className="muted">Noch nichts festgehalten</span>} chevron={false} />}
      </Section>
      {sheet && <LetterSheet c={c} l={sheet.l} onClose={() => setSheet(null)} />}
      {open && (
        <Sheet label={open.subject} onClose={() => setOpen(null)}>
          <p className="small muted">{fmtDate(open.date)} · {open.direction === 'ein' ? 'eingegangen' : 'verschickt'} · {CHANNEL_LABEL[open.channel]}</p>
          {open.summary && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{open.summary}</p>}
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {open.waiting && <button type="button" className="chip on" onClick={async () => { await app.lease.answered(open.id, today); refresh(); toast('Als beantwortet markiert'); setOpen(null); }}>Beantwortet</button>}
            <button type="button" className="chip" onClick={() => { setSheet({ l: open }); setOpen(null); }}>Bearbeiten</button>
            <button type="button" className="chip" onClick={async () => { await app.lease.deleteLetter(open.id); refresh(); toast('Gelöscht (Papierkorb)'); setOpen(null); }}>Löschen</button>
          </div>
          <Attachments entityType="lease_letter" entityId={open.id} title="Schreiben & Anlagen" defaultCategory="wohnung" />
        </Sheet>
      )}
    </>
  );
}

function LetterSheet({ c, l, about, defaultSubject, onClose }: { c: Contract; l?: Letter; about?: { type: string; id: string }; defaultSubject?: string; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [date, setDate] = useState(l?.date ?? localToday());
  const [direction, setDirection] = useState<'ein' | 'aus'>(l?.direction ?? 'aus');
  const [channel, setChannel] = useState<LetterChannel>(l?.channel ?? 'email');
  const [subject, setSubject] = useState(l?.subject ?? defaultSubject ?? '');
  const [summary, setSummary] = useState(l?.summary ?? '');
  const [answerBy, setAnswerBy] = useState(l?.answer_by ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const input = { date, direction, channel, subject, summary, answerBy: answerBy || null };
    try { if (l) await app.lease.updateLetter(l.id, input, l.version); else await app.lease.addLetter(c.id, input, about); refresh(); toast('Gespeichert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={l ? 'Schreiben bearbeiten' : 'Schreiben festhalten'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="row" style={{ gap: 8 }} role="group" aria-label="Richtung">
          <button type="button" className={`chip ${direction === 'aus' ? 'on' : ''}`} aria-pressed={direction === 'aus'} onClick={() => setDirection('aus')}>Von mir</button>
          <button type="button" className={`chip ${direction === 'ein' ? 'on' : ''}`} aria-pressed={direction === 'ein'} onClick={() => setDirection('ein')}>An mich</button>
        </div>
        <div className="field"><label htmlFor="ls">Betreff</label><input id="ls" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ld">Datum</label><input id="ld" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="lc">Weg</label>
            <select id="lc" className="input" value={channel} onChange={(e) => setChannel(e.target.value as LetterChannel)}>
              {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></div>
        </div>
        <div className="field"><label htmlFor="la">{direction === 'aus' ? 'Antwort erwartet bis' : 'Antworten bis'} (optional)</label><input id="la" className="input" type="date" value={answerBy} onChange={(e) => setAnswerBy(e.target.value)} /></div>
        <div className="field"><label htmlFor="lz">Inhalt kurz</label><textarea id="lz" className="input" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!subject.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}
