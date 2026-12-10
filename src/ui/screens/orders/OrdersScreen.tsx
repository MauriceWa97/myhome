import { useState, useEffect } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, money, parseEuroInput, type Money } from '../../../core/money';
import { DELIVERY_LABEL, RETURN_LABEL, isDone, type Order } from '../../../modules/orders/orders';
import { moneyInput } from '../finance/forms';
import { Attachments } from '../documents/parts';
import { RelatedTasks } from '../Tasks';
import { OrderInventory } from '../inventory/InventoryScreen';
import { CalendarExportSheet } from '../CalendarExport';

function parseAmount(s: string): Money | null | 'fehler' {
  if (!s.trim()) return null;
  try { const m = parseEuroInput(s); return m.minor < 0n ? 'fehler' : m; } catch { return 'fehler'; }
}

const ATTENTION: Record<NonNullable<Order['attention']>, { label: string; cls: string }> = {
  'rueckgabe-bald': { label: 'Rückgabefrist läuft ab', cls: 'warn' },
  'lieferung-ueberfaellig': { label: 'Lieferung überfällig', cls: 'warn' },
  'erstattung-ueberfaellig': { label: 'Erstattung überfällig', cls: 'crit' },
  'retoure-absenden': { label: 'Retoure absenden', cls: 'warn' },
};

function statusLine(o: Order): string {
  if (o.return_status !== 'keine') return RETURN_LABEL[o.return_status];
  if (o.delivery_status === 'geliefert') return o.returnBy ? `Rückgabe bis ${fmtDate(o.returnBy)}` : `geliefert ${fmtDate(o.received_on)}`;
  if (o.delivery_status !== 'storniert' && o.expected_on) return `${DELIVERY_LABEL[o.delivery_status]} · erwartet ${fmtDate(o.expected_on)}`;
  return DELIVERY_LABEL[o.delivery_status];
}

let pendingOpen: string | null = null;
/** Öffnet beim nächsten Anzeigen direkt diese Bestellung (z. B. aus der Wunschliste). */
export function openOrderNext(id: string) { pendingOpen = id; }

/** Bestellungen & Retouren (Modul 06). */
export function OrdersScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const [showDone, setShowDone] = useState(false);
  const list = useAsync(() => app.orders.list(today, { includeDone: true }), [tick]);
  const [openId, setOpenId] = useState<string | null>(() => pendingOpen);
  // Erst nach dem Einblenden zurücksetzen: ein verworfener Render (z. B. Nachladen) darf das Ziel nicht verlieren.
  useEffect(() => { pendingOpen = null; }, []);
  const [create, setCreate] = useState(false);
  const [ics, setIcs] = useState(false);
  const all = list.data ?? [];
  const open = all.find((o) => o.id === openId);
  if (openId && open) return <OrderView o={open} onBack={() => setOpenId(null)} />;
  const active = all.filter((o) => !isDone(o, today));
  const done = all.filter((o) => isDone(o, today));
  const refundOpen = active.reduce((s, o) => s + o.refundOpen.minor, 0n);
  const groups: [string, Order[]][] = [
    ['Achtung', active.filter((o) => o.attention)],
    ['Unterwegs', active.filter((o) => !o.attention && ['bestellt', 'versendet'].includes(o.delivery_status) && o.return_status === 'keine')],
    ['Rückgabe möglich', active.filter((o) => !o.attention && o.returnBy)],
    ['Retouren', active.filter((o) => !o.attention && o.return_status !== 'keine')],
  ];
  const item = (o: Order) => (
    <Row key={o.id} icon="box" title={<>{o.description}{o.attention && <span className={`badge ${ATTENTION[o.attention].cls}`} style={{ marginLeft: 6 }}>{ATTENTION[o.attention].label}</span>}</>}
      sub={`${o.merchant} · ${statusLine(o)}`} right={<span className="num">{formatMoney(o.total)}</span>} onClick={() => setOpenId(o.id)} />
  );
  return (
    <>
      <TopBar title="Bestellungen" onBack={pop} />
      {refundOpen > 0n && (
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <span>Offene Erstattungen</span>
          <strong className="num" style={{ fontSize: 22 }} data-testid="offene-erstattungen">{formatMoney(money(refundOpen))}</strong>
        </div>
      )}
      <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Bestellung erfassen</button>
      {list.data && all.length === 0 && <p className="muted">Trag Online-Bestellungen ein: MyHome merkt sich Lieferung, Rückgabefrist (14 Tage Widerrufsrecht oder längere Händlerfrist) und ob die Erstattung angekommen ist.</p>}
      {groups.filter(([, l]) => l.length).map(([t, l]) => <Section key={t} title={t}>{l.map(item)}</Section>)}
      {done.length > 0 && (
        showDone ? <Section title="Erledigt">{done.map(item)}</Section>
          : <button className="btn secondary" onClick={() => setShowDone(true)}>Erledigte anzeigen ({done.length})</button>
      )}
      {active.some((o) => o.returnBy) && <button className="btn secondary" onClick={() => setIcs(true)}>Fristen in den Kalender</button>}
      {create && <OrderSheet onClose={() => setCreate(false)} onCreated={setOpenId} />}
      {ics && <CalendarExportSheet onClose={() => setIcs(false)} />}
    </>
  );
}

function OrderView({ o, onBack }: { o: Order; onBack: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const [sheet, setSheet] = useState<'edit' | 'deadline' | 'return' | 'refund' | 'pay' | 'delete' | null>(null);
  const [date, setDate] = useState(today);
  const [tracking, setTracking] = useState('');
  const act = async (f: () => Promise<void>, msg: string) => { try { await f(); refresh(); toast(msg); } catch (e) { toast((e as Error).message); } };
  const inReturn = ['angemeldet', 'versendet', 'erhalten'].includes(o.return_status);

  return (
    <>
      <TopBar title={o.description} large={false} onBack={onBack} backLabel="Bestellungen"
        right={<button className="iconbtn" onClick={() => setSheet('edit')} aria-label="Bestellung bearbeiten"><Icon name="edit" size={20} /></button>} />
      <div className="card">
        <div className="small muted">Stand</div>
        <div style={{ fontSize: 20, fontWeight: 600 }} data-testid="bestellstatus">{o.return_status !== 'keine' ? RETURN_LABEL[o.return_status] : DELIVERY_LABEL[o.delivery_status]}</div>
        {o.attention && <p className="small" style={{ color: o.attention === 'erstattung-ueberfaellig' ? 'var(--crit)' : 'var(--warn)' }}>{ATTENTION[o.attention].label}</p>}
        {o.refundOpen.minor > 0n && <p className="small">Erstattung offen: <span className="num">{formatMoney(o.refundOpen)}</span>{o.refundDue && <> · fällig bis {fmtDate(o.refundDue)}</>}</p>}
      </div>

      <Section title="Neuer Stand">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input className="input" type="date" aria-label="Datum des neuen Stands" value={date} onChange={(e) => setDate(e.target.value)} style={{ flex: '1 1 100%' }} />
          {o.delivery_status === 'bestellt' && <button type="button" className="chip" onClick={() => act(() => app.orders.setDelivery(o.id, 'versendet'), 'Als unterwegs markiert')}>Versendet</button>}
          {['bestellt', 'versendet'].includes(o.delivery_status) && <button type="button" className="chip" onClick={() => act(() => app.orders.setDelivery(o.id, 'geliefert', date), 'Lieferung eingetragen')}>Geliefert</button>}
          {['bestellt', 'versendet'].includes(o.delivery_status) && o.return_status === 'keine' && <button type="button" className="chip" onClick={() => act(() => app.orders.setDelivery(o.id, 'storniert'), 'Storniert')}>Storniert</button>}
          {o.delivery_status === 'geliefert' && o.return_status === 'keine' && <button type="button" className="chip" onClick={() => setSheet('return')}>Zurückgeben</button>}
          {o.return_status === 'angemeldet' && <button type="button" className="chip" onClick={() => act(() => app.orders.setReturnStatus(o.id, 'versendet', date, tracking), 'Retoure unterwegs')}>Retoure abgeschickt</button>}
          {o.return_status === 'versendet' && <button type="button" className="chip" onClick={() => act(() => app.orders.setReturnStatus(o.id, 'erhalten', date), 'Beim Händler angekommen')}>Beim Händler angekommen</button>}
          {(inReturn || o.delivery_status === 'storniert') && o.return_status !== 'erstattet' && <button type="button" className="chip" onClick={() => setSheet('refund')}>Erstattung erhalten</button>}
          {inReturn && <button type="button" className="chip" onClick={() => act(() => app.orders.setReturnStatus(o.id, 'abgelehnt', date), 'Als abgelehnt eingetragen')}>Abgelehnt</button>}
          {o.return_status === 'angemeldet' && <button type="button" className="chip" onClick={() => act(() => app.orders.setReturnStatus(o.id, 'keine', date), 'Rückgabe zurückgenommen')}>Doch behalten</button>}
          {o.delivery_status === 'geliefert' && o.return_status === 'keine' && <button type="button" className="chip" onClick={() => act(() => app.orders.setDelivery(o.id, 'versendet'), 'Lieferung zurückgesetzt')}>Doch nicht geliefert</button>}
        </div>
        {o.return_status === 'angemeldet' && <div className="field" style={{ marginTop: 8 }}><label htmlFor="ort">Sendungsnummer der Retoure (optional)</label><input id="ort" className="input" value={tracking} onChange={(e) => setTracking(e.target.value)} /></div>}
      </Section>

      {(o.computed || o.manual_return_deadline) && o.delivery_status === 'geliefert' && (
        <Section title="Rückgabefrist" footer="Nur eine Orientierung. Maßgeblich sind Widerrufsbelehrung und Rückgabebedingungen des Händlers.">
          <Row title={o.returnBy ? `Bis ${fmtDate(o.returnBy)}` : o.return_status !== 'keine' ? 'Rückgabe erklärt' : 'Frist vorbei'} sub={o.manual_return_deadline ? `manuell: ${o.manual_note ?? ''}` : `${o.computed?.days} Tage ${o.computed?.source === 'haendler' ? 'laut Händler' : 'Widerrufsrecht'}`} chevron={false} />
          {!o.manual_return_deadline && o.computed?.steps.map((s, i) => <Row key={i} title={<span className="small">{s}</span>} chevron={false} />)}
          {o.return_status === 'keine' && <div className="row"><button type="button" className="chip" onClick={() => setSheet('deadline')}>{o.manual_return_deadline ? 'Korrektur ändern' : 'Frist korrigieren'}</button></div>}
        </Section>
      )}
      {o.delivery_status === 'geliefert' && !o.is_distance && !o.merchant_return_days && !o.manual_return_deadline && <p className="footnote">Im Laden gekauft und keine Händlerfrist angegeben: kein gesetzliches Rückgaberecht, daher keine Frist.</p>}

      <Section title="Angaben">
        <Row title="Händler" right={o.merchant} chevron={false} />
        <Row title="Bestellt am" right={fmtDate(o.order_date)} chevron={false} />
        {o.order_no && <Row title="Bestellnummer" right={o.order_no} chevron={false} />}
        <Row title="Betrag" right={<span className="num">{formatMoney(o.total)}</span>} chevron={false} />
        {o.received_on && <Row title="Geliefert am" right={fmtDate(o.received_on)} chevron={false} />}
        {o.tracking_no && <Row title="Sendung" sub={o.carrier ?? undefined} right={o.tracking_no} chevron={false} />}
        {o.return_started_on && <Row title="Rückgabe erklärt" right={fmtDate(o.return_started_on)} chevron={false} />}
        {o.return_sent_on && <Row title="Retoure verschickt" sub={o.return_tracking ?? undefined} right={fmtDate(o.return_sent_on)} chevron={false} />}
        {o.refundExpected && <Row title="Erstattung erwartet" right={<span className="num">{formatMoney(o.refundExpected)}</span>} chevron={false} />}
        {o.refundReceived.minor > 0n && <Row title="Erstattet" sub={o.refund_on ? `zuletzt am ${fmtDate(o.refund_on)}${o.refund_tx_id ? ' · im Haushaltsbuch' : ''}` : undefined} right={<span className="num">{formatMoney(o.refundReceived)}</span>} chevron={false} />}
        <Row title="Zahlung im Haushaltsbuch" sub={o.payment_tx_id ? 'zugeordnet' : 'nicht zugeordnet'} onClick={() => setSheet('pay')} />
        {o.notes && <Row title="Notizen" sub={o.notes} chevron={false} />}
      </Section>
      {app.registry.isEnabled('home.inventory') && <OrderInventory orderId={o.id} description={o.description} delivered={o.delivery_status === 'geliefert'} />}
      <RelatedTasks entityType="ord_order" entityId={o.id} />
      <Attachments entityType="ord_order" entityId={o.id} title="Rechnung & Retourenschein" defaultCategory="rechnung" />
      <button className="btn danger" onClick={() => setSheet('delete')}><Icon name="trash" size={18} /> Löschen</button>
      {sheet === 'edit' && <OrderSheet o={o} onClose={() => setSheet(null)} />}
      {sheet === 'deadline' && <DeadlineSheet o={o} onClose={() => setSheet(null)} />}
      {sheet === 'return' && <ReturnSheet o={o} onClose={() => setSheet(null)} />}
      {sheet === 'refund' && <RefundSheet o={o} onClose={() => setSheet(null)} />}
      {sheet === 'pay' && <PaymentSheet o={o} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && (
        <Sheet label="Bestellung löschen?" onClose={() => setSheet(null)}>
          <p className="small">„{o.description}“ kommt in den Papierkorb. Gebuchte Zahlungen und Erstattungen bleiben im Haushaltsbuch.</p>
          <button className="btn danger" onClick={async () => { await app.orders.delete(o.id); refresh(); toast('Gelöscht (Papierkorb)'); onBack(); }}>In den Papierkorb</button>
        </Sheet>
      )}
    </>
  );
}

function OrderSheet({ o, onClose, onCreated }: { o?: Order; onClose: () => void; onCreated?: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const [merchant, setMerchant] = useState(o?.merchant ?? '');
  const [desc, setDesc] = useState(o?.description ?? '');
  const [orderNo, setOrderNo] = useState(o?.order_no ?? '');
  const [orderDate, setOrderDate] = useState(o?.order_date ?? localToday());
  const [total, setTotal] = useState(o ? moneyInput(o.total) : '');
  const [online, setOnline] = useState(o ? !!o.is_distance : true);
  const [days, setDays] = useState(o?.merchant_return_days != null ? String(o.merchant_return_days) : '');
  const [carrier, setCarrier] = useState(o?.carrier ?? '');
  const [trackingNo, setTrackingNo] = useState(o?.tracking_no ?? '');
  const [expected, setExpected] = useState(o?.expected_on ?? '');
  const [notes, setNotes] = useState(o?.notes ?? '');
  const [accountId, setAccountId] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    const t = parseAmount(total);
    if (t === 'fehler' || t === null) { setErr('Bitte den Betrag eingeben'); return; }
    if (days.trim() && !/^\d+$/.test(days.trim())) { setErr('Rückgabefrist bitte als ganze Tage'); return; }
    const input = { merchant, description: desc, orderNo, orderDate, total: t, isDistance: online, merchantReturnDays: days.trim() ? Number(days.trim()) : null, carrier, trackingNo, expectedOn: expected || null, notes };
    try {
      if (o) { await app.orders.update(o.id, input, o.version); refresh(); toast('Gespeichert'); onClose(); }
      else { const id = await app.orders.create(input, accountId || null); refresh(); toast('Bestellung erfasst'); onClose(); onCreated?.(id); }
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={o ? 'Bestellung bearbeiten' : 'Neue Bestellung'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="od">Was wurde bestellt?</label><input id="od" className="input" placeholder="z. B. Laufschuhe" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div className="field"><label htmlFor="om">Händler</label><input id="om" className="input" value={merchant} onChange={(e) => setMerchant(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ob">Betrag in €</label><input id="ob" className="input" inputMode="decimal" placeholder="0,00" value={total} onChange={(e) => setTotal(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="odt">Bestellt am</label><input id="odt" className="input" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="ono">Bestellnummer</label><input id="ono" className="input" value={orderNo} onChange={(e) => setOrderNo(e.target.value)} /></div>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} /> Online/per Telefon bestellt (14 Tage Widerrufsrecht)</label>
        <div className="field"><label htmlFor="ord">Rückgabefrist des Händlers in Tagen (falls länger)</label><input id="ord" className="input" inputMode="numeric" placeholder="z. B. 30" value={days} onChange={(e) => setDays(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="oc">Versand mit</label><input id="oc" className="input" placeholder="z. B. DHL" value={carrier} onChange={(e) => setCarrier(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="oe">Lieferung erwartet</label><input id="oe" className="input" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="ot">Sendungsnummer</label><input id="ot" className="input" value={trackingNo} onChange={(e) => setTrackingNo(e.target.value)} /></div>
        {!o && (accounts.data?.length ?? 0) > 0 && (
          <div className="field"><label htmlFor="ok">Zahlung im Haushaltsbuch buchen</label>
            <select id="ok" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Nicht buchen (kommt per Import)</option>
              {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>von {a.name}</option>)}
            </select></div>
        )}
        <div className="field"><label htmlFor="on">Notizen</label><textarea id="on" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!desc.trim() || !merchant.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

function DeadlineSheet({ o, onClose }: { o: Order; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [date, setDate] = useState(o.manual_return_deadline ?? o.computed?.date ?? '');
  const [note, setNote] = useState(o.manual_note ?? '');
  const [err, setErr] = useState('');
  const save = async (d: string | null) => { try { await app.orders.setManualDeadline(o.id, d, note); refresh(); toast(d ? 'Frist korrigiert' : 'Berechnete Frist gilt wieder'); onClose(); } catch (e) { setErr((e as Error).message); } };
  return (
    <Sheet label="Rückgabefrist korrigieren" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(date || null); }}>
        <p className="small muted">Berechnet: {o.computed ? fmtDate(o.computed.date) : '–'}. Die Berechnung bleibt gespeichert; deine Korrektur hat Vorrang.</p>
        <div className="field"><label htmlFor="dd">Rückgabe bis</label><input id="dd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="dn">Woher stammt das Datum?</label><input id="dn" className="input" placeholder="z. B. Aktion: 100 Tage Rückgabe" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
        {o.manual_return_deadline && <button type="button" className="btn secondary" onClick={() => void save(null)}>Korrektur entfernen</button>}
      </form>
    </Sheet>
  );
}

function ReturnSheet({ o, onClose }: { o: Order; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [date, setDate] = useState(localToday());
  const [amount, setAmount] = useState(moneyInput(o.total));
  const [err, setErr] = useState('');
  async function save() {
    const m = parseAmount(amount);
    if (m === 'fehler') { setErr('Betrag bitte als Euro-Betrag eingeben'); return; }
    try { await app.orders.startReturn(o.id, date, m); refresh(); toast('Rückgabe angemeldet'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Zurückgeben" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p className="small muted">Trag ein, wann du den Widerruf bzw. die Rückgabe beim Händler angemeldet hast. Ab dann hat der Händler 14 Tage für die Erstattung (§ 357 BGB).</p>
        <div className="field"><label htmlFor="rd">Angemeldet am</label><input id="rd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="ra">Erwartete Erstattung in € (Teilrückgabe: anpassen)</label><input id="ra" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Rückgabe anmelden</button>
      </form>
    </Sheet>
  );
}

function RefundSheet({ o, onClose }: { o: Order; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const candidates = useAsync(() => app.orders.matchCandidates(o.id, 'erstattung'), [o.id]);
  const [amount, setAmount] = useState(o.refundOpen.minor > 0n ? moneyInput(o.refundOpen) : moneyInput(o.total));
  const [date, setDate] = useState(localToday());
  const [accountId, setAccountId] = useState('');
  const [err, setErr] = useState('');
  async function save(txId?: string, txAmount?: Money, txDate?: string) {
    const m = txAmount ?? parseAmount(amount);
    if (m === 'fehler' || m === null) { setErr('Bitte einen Betrag eingeben'); return; }
    try { await app.orders.recordRefund(o.id, m, txDate ?? date, txId ? { transactionId: txId } : { accountId: accountId || null }); refresh(); toast('Erstattung eingetragen'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Erstattung erhalten" onClose={onClose}>
      {(candidates.data?.length ?? 0) > 0 && (
        <Section title="Passende Buchung im Haushaltsbuch">
          {candidates.data!.map((t) => <Row key={t.id} title={t.counterparty ?? 'Buchung'} sub={`${fmtDate(t.booking_date)} · ${t.purpose ?? ''}`} right={<span className="num">{formatMoney(t.amount)}</span>} onClick={() => void save(t.id, t.amount, t.booking_date)} />)}
        </Section>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="fa">Betrag in €</label><input id="fa" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="fd">Datum</label><input id="fd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="fk">Im Haushaltsbuch buchen</label>
          <select id="fk" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Nicht buchen (kommt per Import)</option>
            {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>Eingang auf {a.name}</option>)}
          </select></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function PaymentSheet({ o, onClose }: { o: Order; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const candidates = useAsync(() => app.orders.matchCandidates(o.id, 'zahlung'), [o.id]);
  const link = async (id: string | null) => { await app.orders.linkPayment(o.id, id); refresh(); toast(id ? 'Zahlung zugeordnet' : 'Zuordnung entfernt'); onClose(); };
  return (
    <Sheet label="Zahlung zuordnen" onClose={onClose}>
      <p className="small muted">Buchungen über {formatMoney(o.total)} zwischen 3 Tagen vor und 10 Tagen nach der Bestellung.</p>
      {candidates.data && candidates.data.length === 0 && <p className="muted">Keine passende Buchung gefunden.</p>}
      {(candidates.data ?? []).map((t) => <Row key={t.id} title={t.counterparty ?? 'Buchung'} sub={`${fmtDate(t.booking_date)} · ${t.account_name ?? ''} · ${t.purpose ?? ''}`} right={<span className="num">{formatMoney(t.amount)}</span>} onClick={() => void link(t.id)} />)}
      {o.payment_tx_id && <button className="btn secondary" onClick={() => void link(null)}>Zuordnung entfernen</button>}
    </Sheet>
  );
}
