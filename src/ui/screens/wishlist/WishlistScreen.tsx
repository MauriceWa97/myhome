import { useState, useEffect } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, money, parseEuroInput, type Money } from '../../../core/money';
import { PRIORITY_LABEL, type Priority, type Wish } from '../../../modules/wishlist/wishlist';
import { moneyInput } from '../finance/forms';
import { Attachments } from '../documents/parts';
import { RelatedTasks } from '../Tasks';
import { openOrderNext } from '../orders/OrdersScreen';

function parseAmount(s: string): Money | null | 'fehler' {
  if (!s.trim()) return null;
  try { const m = parseEuroInput(s); return m.minor < 0n ? 'fehler' : m; } catch { return 'fehler'; }
}

function priceLine(w: Wish): string {
  if (w.latest) return `${formatMoney(w.latest.price)} am ${fmtDate(w.latest.observed_on)}${w.target ? ` · Ziel ${formatMoney(w.target)}` : ''}`;
  return w.target ? `Ziel ${formatMoney(w.target)}` : 'noch kein Preis';
}

let pendingOpen: string | null = null;
/** Öffnet beim nächsten Anzeigen direkt diesen Wunsch. */
export function openWishNext(id: string) { pendingOpen = id; }

/** Wunschliste & Anschaffungsplanung (Modul 07). */
export function WishlistScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const [view, setView] = useState<'offen' | 'erledigt'>('offen');
  const list = useAsync(() => app.wishlist.list(today, { status: 'alle' }), [tick]);
  const totals = useAsync(() => app.wishlist.totals(today), [tick]);
  const [openId, setOpenId] = useState<string | null>(() => pendingOpen);
  // Erst nach dem Einblenden zurücksetzen: ein verworfener Render (z. B. Nachladen) darf das Ziel nicht verlieren.
  useEffect(() => { pendingOpen = null; }, []);
  const [create, setCreate] = useState(false);
  const all = list.data ?? [];
  const open = all.find((w) => w.id === openId);
  if (openId && open) return <WishView w={open} onBack={() => setOpenId(null)} />;
  const shown = all.filter((w) => (view === 'offen' ? w.status === 'offen' : w.status !== 'offen'));
  const t = totals.data;

  return (
    <>
      <TopBar title="Wunschliste" onBack={pop} />
      {t && t.count > 0 && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <span>Offene Wünsche</span><strong className="num" style={{ fontSize: 22 }} data-testid="wunsch-summe">{formatMoney(t.total)}</strong>
          </div>
          <div className="small muted">Hoch {formatMoney(t.hoch)} · Mittel {formatMoney(t.mittel)} · Niedrig {formatMoney(t.niedrig)}{t.unpriced ? ` · ${t.unpriced} ohne Preis` : ''}</div>
        </div>
      )}
      <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Wunsch hinzufügen</button>
      <div className="row" style={{ gap: 8 }} role="group" aria-label="Ansicht">
        <button type="button" className={`chip ${view === 'offen' ? 'on' : ''}`} aria-pressed={view === 'offen'} onClick={() => setView('offen')}>Offen</button>
        <button type="button" className={`chip ${view === 'erledigt' ? 'on' : ''}`} aria-pressed={view === 'erledigt'} onClick={() => setView('erledigt')}>Gekauft & verworfen</button>
      </div>
      {list.data && all.length === 0 && <p className="muted">Sammle hier, was du anschaffen möchtest: Priorität, Zielpreis und gesehene Preise. Für größere Wünsche kannst du direkt ein Sparziel anlegen.</p>}
      {view === 'offen' && (['hoch', 'mittel', 'niedrig'] as Priority[]).map((p) => {
        const l = shown.filter((w) => w.priority === p);
        return l.length ? (
          <Section key={p} title={`Priorität ${PRIORITY_LABEL[p].toLowerCase()}`}>
            {l.map((w) => <Row key={w.id} icon="list" title={<>{w.name}{w.atTarget && <span className="badge ok" style={{ marginLeft: 6 }}>Zielpreis</span>}</>}
              sub={[priceLine(w), w.goal ? `angespart ${w.goal.progress.percent} %` : null, w.wanted_by ? `bis ${fmtDate(w.wanted_by)}` : null].filter(Boolean).join(' · ')} onClick={() => setOpenId(w.id)} />)}
          </Section>
        ) : null;
      })}
      {view === 'erledigt' && shown.length > 0 && (
        <Section title="Abgeschlossen">
          {shown.map((w) => <Row key={w.id} icon={w.status === 'gekauft' ? 'check' : 'circle'} title={w.name}
            sub={w.status === 'gekauft' ? `gekauft ${fmtDate(w.bought_on)}${w.bought_price_minor !== null ? ` für ${formatMoney(money(w.bought_price_minor))}` : ''}` : `verworfen${w.closed_note ? `: ${w.closed_note}` : ''}`} onClick={() => setOpenId(w.id)} />)}
        </Section>
      )}
      {view === 'erledigt' && shown.length === 0 && <p className="muted">Noch nichts abgeschlossen.</p>}
      {create && <WishSheet onClose={() => setCreate(false)} onCreated={setOpenId} />}
    </>
  );
}

function WishView({ w, onBack }: { w: Wish; onBack: () => void }) {
  const { app, tick, push, refresh, toast } = useApp();
  const prices = useAsync(() => app.wishlist.prices(w.id), [tick, w.id]);
  const [sheet, setSheet] = useState<'edit' | 'price' | 'goal' | 'buy' | 'dismiss' | 'delete' | null>(null);
  const act = async (f: () => Promise<unknown>, msg: string) => { try { await f(); refresh(); toast(msg); } catch (e) { toast((e as Error).message); } };
  return (
    <>
      <TopBar title={w.name} large={false} onBack={onBack} backLabel="Wunschliste"
        right={<button className="iconbtn" onClick={() => setSheet('edit')} aria-label="Wunsch bearbeiten"><Icon name="edit" size={20} /></button>} />
      <div className="card">
        <div className="small muted">{w.status === 'offen' ? `Priorität ${PRIORITY_LABEL[w.priority].toLowerCase()}` : w.status === 'gekauft' ? 'Gekauft' : 'Verworfen'}</div>
        <div style={{ fontSize: 22, fontWeight: 600 }} className="num" data-testid="wunsch-preis">{w.latest ? formatMoney(w.latest.price) : w.target ? formatMoney(w.target) : '–'}</div>
        <div className="small muted">{w.latest ? `zuletzt gesehen ${fmtDate(w.latest.observed_on)}${w.latest.shop ? ` bei ${w.latest.shop}` : ''}` : w.target ? 'Zielpreis' : 'noch kein Preis eingetragen'}</div>
        {w.atTarget && w.status === 'offen' && <p className="small" style={{ color: 'var(--ok)' }}>Zielpreis {formatMoney(w.target!)} erreicht.</p>}
        {w.change && w.change.minor !== 0n && <p className="small">{w.change.minor < 0n ? 'Günstiger' : 'Teurer'} als beim ersten Eintrag: {formatMoney(money(w.change.minor < 0n ? -w.change.minor : w.change.minor))}{w.lowest ? ` · Tiefstpreis ${formatMoney(w.lowest.price)}` : ''}</p>}
      </div>
      {w.status === 'offen' && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="chip" onClick={() => setSheet('price')}>Preis eintragen</button>
          <button type="button" className="chip" onClick={() => setSheet('buy')}>Gekauft</button>
          <button type="button" className="chip" onClick={() => setSheet('dismiss')}>Verwerfen</button>
        </div>
      )}
      {w.status !== 'offen' && <button className="btn secondary" onClick={() => act(() => app.wishlist.reopen(w.id), 'Wieder auf der Liste')}>Wieder auf die Liste</button>}

      {w.status === 'offen' && (
        <Section title="Sparen" footer={w.goal ? 'Einzahlungen trägst du in der Finanzplanung ein.' : undefined}>
          {w.goal ? (
            <Row title={w.goal.name} sub={`${formatMoney(w.goal.saved)} von ${formatMoney(w.goal.target)} · ${w.goal.progress.percent} %${w.goal.progress.neededMonthly ? ` · nötig ${formatMoney(w.goal.progress.neededMonthly)}/Monat` : ''}`}
              onClick={() => push({ kind: 'module', id: 'finance.planning' })} />
          ) : (
            <div className="row"><button type="button" className="chip" onClick={() => setSheet('goal')}>Sparziel anlegen</button></div>
          )}
        </Section>
      )}
      {w.order_id && <Section title="Bestellung"><Row title="Zur Bestellung" sub="Lieferung, Rückgabefrist, Erstattung" onClick={() => { openOrderNext(w.order_id!); push({ kind: 'module', id: 'org.orders' }); }} /></Section>}

      <Section title={`Preise${prices.data?.length ? ` (${prices.data.length})` : ''}`} footer="Preise trägst du selbst ein; MyHome ruft keine Shops ab.">
        {(prices.data ?? []).map((p) => <Row key={p.id} title={<span className="num">{formatMoney(p.price)}</span>} sub={[fmtDate(p.observed_on), p.shop, p.note].filter(Boolean).join(' · ')}
          right={<button className="iconbtn" aria-label={`Preis vom ${fmtDate(p.observed_on)} löschen`} onClick={() => act(() => app.wishlist.deletePrice(p.id), 'Preis gelöscht')}><Icon name="trash" size={18} /></button>} chevron={false} />)}
        {prices.data?.length === 0 && <Row title={<span className="muted">Noch keine Preise</span>} chevron={false} />}
      </Section>
      <Section title="Angaben">
        {w.target && <Row title="Zielpreis" right={<span className="num">{formatMoney(w.target)}</span>} chevron={false} />}
        {w.category && <Row title="Kategorie" right={w.category} chevron={false} />}
        {w.shop && <Row title="Shop" right={w.shop} chevron={false} />}
        {w.wanted_by && <Row title="Gewünscht bis" right={fmtDate(w.wanted_by)} chevron={false} />}
        {w.url && <a className="row" href={w.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }}>Angebot öffnen</a>}
        {w.closed_note && <Row title="Notiz zum Abschluss" sub={w.closed_note} chevron={false} />}
        {w.notes && <Row title="Notizen" sub={w.notes} chevron={false} />}
      </Section>
      {w.status === 'offen' && <RelatedTasks entityType="wish_item" entityId={w.id} />}
      <Attachments entityType="wish_item" entityId={w.id} relation="dokument" title="Bilder & Angebote" defaultCategory="sonstiges" />
      <button className="btn danger" onClick={() => setSheet('delete')}><Icon name="trash" size={18} /> Löschen</button>
      {sheet === 'edit' && <WishSheet w={w} onClose={() => setSheet(null)} />}
      {sheet === 'price' && <PriceSheet w={w} onClose={() => setSheet(null)} />}
      {sheet === 'goal' && <GoalSheet w={w} onClose={() => setSheet(null)} />}
      {sheet === 'buy' && <BuySheet w={w} onClose={() => setSheet(null)} />}
      {sheet === 'dismiss' && <DismissSheet w={w} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && (
        <Sheet label="Wunsch löschen?" onClose={() => setSheet(null)}>
          <p className="small">„{w.name}“ kommt mit den Preisen in den Papierkorb. {w.goal ? 'Das Sparziel bleibt in der Finanzplanung.' : ''}</p>
          <button className="btn danger" onClick={async () => { await app.wishlist.delete(w.id); refresh(); toast('Gelöscht (Papierkorb)'); onBack(); }}>In den Papierkorb</button>
        </Sheet>
      )}
    </>
  );
}

function WishSheet({ w, onClose, onCreated }: { w?: Wish; onClose: () => void; onCreated?: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(w?.name ?? '');
  const [priority, setPriority] = useState<Priority>(w?.priority ?? 'mittel');
  const [target, setTarget] = useState(w?.target ? moneyInput(w.target) : '');
  const [price, setPrice] = useState('');
  const [shop, setShop] = useState(w?.shop ?? '');
  const [url, setUrl] = useState(w?.url ?? '');
  const [category, setCategory] = useState(w?.category ?? '');
  const [wantedBy, setWantedBy] = useState(w?.wanted_by ?? '');
  const [notes, setNotes] = useState(w?.notes ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const t = parseAmount(target), p = parseAmount(price);
    if (t === 'fehler' || p === 'fehler') { setErr('Beträge bitte als Euro-Betrag eingeben'); return; }
    const input = { name, priority, targetPrice: t, shop, url, category, wantedBy: wantedBy || null, notes };
    try {
      if (w) { await app.wishlist.update(w.id, input, w.version); refresh(); toast('Gespeichert'); onClose(); }
      else { const id = await app.wishlist.create(input, p ? { price: p, date: localToday() } : null); refresh(); toast('Wunsch notiert'); onClose(); onCreated?.(id); }
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={w ? 'Wunsch bearbeiten' : 'Neuer Wunsch'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="wn">Was wünschst du dir?</label><input id="wn" className="input" placeholder="z. B. Kaffeemaschine" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="wp">Priorität</label>
          <select id="wp" className="input" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="wz">Zielpreis in €</label><input id="wz" className="input" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></div>
          {!w && <div className="field" style={{ flex: 1 }}><label htmlFor="wa">Aktueller Preis in €</label><input id="wa" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ws">Shop</label><input id="ws" className="input" value={shop} onChange={(e) => setShop(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="wb">Gewünscht bis</label><input id="wb" className="input" type="date" value={wantedBy} onChange={(e) => setWantedBy(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="wu">Link zum Angebot</label><input id="wu" className="input" inputMode="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
        <div className="field"><label htmlFor="wk">Kategorie</label><input id="wk" className="input" placeholder="z. B. Küche, Technik" value={category} onChange={(e) => setCategory(e.target.value)} /></div>
        <div className="field"><label htmlFor="wo">Notizen</label><textarea id="wo" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

function PriceSheet({ w, onClose }: { w: Wish; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [price, setPrice] = useState('');
  const [date, setDate] = useState(localToday());
  const [shop, setShop] = useState(w.latest?.shop ?? w.shop ?? '');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    const p = parseAmount(price);
    if (p === 'fehler' || p === null) { setErr('Bitte einen Preis eingeben'); return; }
    try { await app.wishlist.addPrice(w.id, date, p, shop, note); refresh(); toast('Preis eingetragen'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Preis eintragen" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="pp">Preis in €</label><input id="pp" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="pd">Gesehen am</label><input id="pd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="ps">Shop</label><input id="ps" className="input" value={shop} onChange={(e) => setShop(e.target.value)} /></div>
        <div className="field"><label htmlFor="pn">Notiz</label><input id="pn" className="input" placeholder="z. B. Angebot bis Sonntag" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function GoalSheet({ w, onClose }: { w: Wish; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const [target, setTarget] = useState(w.expected ? moneyInput(w.expected) : '');
  const [monthly, setMonthly] = useState('');
  const [date, setDate] = useState(w.wanted_by ?? '');
  const [accountId, setAccountId] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    const t = parseAmount(target), m = parseAmount(monthly);
    if (t === 'fehler' || t === null || m === 'fehler') { setErr('Bitte den Zielbetrag als Euro-Betrag eingeben'); return; }
    try { await app.wishlist.createGoal(w.id, { target: t, monthly: m, targetDate: date || null, accountId: accountId || null }, localToday()); refresh(); toast('Sparziel angelegt'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Sparziel anlegen" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p className="small muted">Das Sparziel erscheint in der Finanzplanung unter „Sparziele & Rücklagen“.</p>
        <div className="field"><label htmlFor="gt">Zielbetrag in €</label><input id="gt" className="input" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="gm">Monatlich in €</label><input id="gm" className="input" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="gd">Bis</label><input id="gd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
        {(accounts.data?.length ?? 0) > 0 && (
          <div className="field"><label htmlFor="ga">Konto (optional)</label>
            <select id="ga" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Kein bestimmtes Konto</option>
              {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select></div>
        )}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Sparziel anlegen</button>
      </form>
    </Sheet>
  );
}

function BuySheet({ w, onClose }: { w: Wish; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const ordersOn = app.registry.isEnabled('org.orders');
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const [price, setPrice] = useState(w.expected ? moneyInput(w.expected) : '');
  const [date, setDate] = useState(localToday());
  const [shop, setShop] = useState(w.latest?.shop ?? w.shop ?? '');
  const [asOrder, setAsOrder] = useState(ordersOn);
  const [online, setOnline] = useState(true);
  const [accountId, setAccountId] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    const p = parseAmount(price);
    if (p === 'fehler' || p === null) { setErr('Bitte den Kaufpreis eingeben'); return; }
    try { await app.wishlist.markBought(w.id, { price: p, date, shop, asOrder, isDistance: online, payFromAccountId: asOrder ? accountId || null : null }, localToday()); refresh(); toast(asOrder ? 'Gekauft, Bestellung angelegt' : 'Als gekauft markiert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Gekauft" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="kp">Kaufpreis in €</label><input id="kp" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="kd">Gekauft am</label><input id="kd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="ks">Händler</label><input id="ks" className="input" value={shop} onChange={(e) => setShop(e.target.value)} /></div>
        {ordersOn && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={asOrder} onChange={(e) => setAsOrder(e.target.checked)} /> Als Bestellung verfolgen (Lieferung, Rückgabefrist)</label>}
        {asOrder && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} /> Online bestellt (14 Tage Widerrufsrecht)</label>}
        {asOrder && (accounts.data?.length ?? 0) > 0 && (
          <div className="field"><label htmlFor="kk">Zahlung im Haushaltsbuch buchen</label>
            <select id="kk" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Nicht buchen (kommt per Import)</option>
              {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>von {a.name}</option>)}
            </select></div>
        )}
        {w.goal && <p className="small muted">Das Sparziel „{w.goal.name}“ wird archiviert; das Guthaben bleibt dort eingetragen.</p>}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function DismissSheet({ w, onClose }: { w: Wish; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [note, setNote] = useState('');
  return (
    <Sheet label="Wunsch verwerfen" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); try { await app.wishlist.dismiss(w.id, note); refresh(); toast('Verworfen'); onClose(); } catch (er) { toast((er as Error).message); } }}>
        <div className="field"><label htmlFor="dn2">Warum? (optional)</label><input id="dn2" className="input" placeholder="z. B. doch nicht nötig" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <button className="btn">Verwerfen</button>
      </form>
    </Sheet>
  );
}
