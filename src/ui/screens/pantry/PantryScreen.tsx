import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, money, parseEuroInput } from '../../../core/money';
import { fmtQty } from '../../../core/quantity';
import {
  CATEGORIES, LOCATION_LABEL, STATE_LABEL, UNITS,
  type Location, type ProductView, type StockState, type StockView,
} from '../../../modules/pantry/pantry';
import { moneyInput } from '../finance/forms';
import { BarcodeScanner } from '../../components/BarcodeScanner';

type View = 'vorrat' | 'produkte' | 'verbrauch';
const BADGE: Record<StockState, string> = { ok: 'ok', bald: 'warn', 'mhd-abgelaufen': 'warn', verbrauchen: 'warn', 'nicht-essen': 'crit' };
const SHORT: Record<StockState, string> = { ok: 'ok', bald: 'bald', 'mhd-abgelaufen': 'MHD prüfen', verbrauchen: 'heute', 'nicht-essen': 'nicht essen' };
const addDays = (d: string, n: number) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)).toISOString().slice(0, 10);

let pendingStock: string | null = null;
/** Öffnet beim nächsten Anzeigen einen Bestand (aus Hinweisen/Suche). */
export function openStockNext(id: string) { pendingStock = id; }

/** Lebensmittel & Vorräte (Modul 16). */
export function PantryScreen() {
  const { pop } = useApp();
  const [view, setView] = useState<View>('vorrat');
  return (
    <>
      <TopBar title="Vorräte" onBack={pop} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Ansicht">
        {([['vorrat', 'Vorrat'], ['produkte', 'Produkte'], ['verbrauch', 'Verbrauch']] as [View, string][]).map(([k, l]) => (
          <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'vorrat' ? <Stocks /> : view === 'produkte' ? <Products /> : <Usage />}
    </>
  );
}

function LocationChips({ value, onChange }: { value: Location | null; onChange: (l: Location | null) => void }) {
  return (
    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Nach Lagerort filtern">
      <button type="button" className={`chip ${!value ? 'on' : ''}`} aria-pressed={!value} onClick={() => onChange(null)}>Alle</button>
      {(Object.keys(LOCATION_LABEL) as Location[]).map((l) => (
        <button key={l} type="button" className={`chip ${value === l ? 'on' : ''}`} aria-pressed={value === l} onClick={() => onChange(l)}>{LOCATION_LABEL[l]}</button>
      ))}
    </div>
  );
}

// ---------------- Vorrat ----------------
function Stocks() {
  const { app, tick } = useApp();
  const today = localToday();
  const [loc, setLoc] = useState<Location | null>(null);
  const list = useAsync(() => app.pantry.stocks({ location: loc, today }), [tick, loc]);
  const [add, setAdd] = useState(false);
  const [open, setOpen] = useState<string | null>(() => { const p = pendingStock; pendingStock = null; return p; });
  const s = list.data?.find((x) => x.id === open);
  return (
    <>
      <LocationChips value={loc} onChange={setLoc} />
      <Section>
        {(list.data ?? []).map((x) => (
          <Row key={x.id} title={`${x.productName} · ${fmtQty(x.quantity)} ${x.unit}`}
            sub={[LOCATION_LABEL[x.location], x.use_by ? `verbrauchen bis ${fmtDate(x.use_by)}` : null, x.best_before ? `MHD ${fmtDate(x.best_before)}` : null, x.opened_on ? `geöffnet ${fmtDate(x.opened_on)}` : null].filter(Boolean).join(' · ')}
            right={<span className={`badge ${BADGE[x.state]}`}>{SHORT[x.state]}</span>} onClick={() => setOpen(x.id)} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">{loc ? `Nichts im ${LOCATION_LABEL[loc]}` : 'Noch keine Vorräte erfasst'}</span>} chevron={false} />}
      </Section>
      <button className="btn" onClick={() => setAdd(true)}><Icon name="plus" size={18} /> Lebensmittel hinzufügen</button>
      <p className="footnote"><strong>MHD</strong> (mindestens haltbar bis): danach prüfen, oft noch gut. <strong>Verbrauchsdatum</strong> (zu verbrauchen bis, z. B. Hackfleisch): danach nicht mehr essen. Barcodes scannst du mit der Kamera oder tippst sie ein; die Erkennung läuft auf dem iPhone, Produktdaten werden nicht abgefragt.</p>
      {add && <AddSheet defaultLocation={loc ?? undefined} onClose={() => setAdd(false)} />}
      {s && <StockSheet s={s} onClose={() => setOpen(null)} />}
    </>
  );
}

function AddSheet({ defaultLocation, onClose }: { defaultLocation?: Location; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const products = useAsync(() => app.pantry.products(), [tick]);
  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState('Stück');
  const [loc, setLoc] = useState<Location | ''>(defaultLocation ?? '');
  const [category, setCategory] = useState('');
  const [bestBefore, setBestBefore] = useState('');
  const [useBy, setUseBy] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [scan, setScan] = useState(false);
  function takeCode(v: string) {
    setBarcode(v);
    const p = (products.data ?? []).find((x) => x.barcode && x.barcode === v.replace(/\s/g, ''));
    if (p) setName(p.name);
  }
  const match = (products.data ?? []).find((p) => p.name.toLowerCase() === name.trim().toLowerCase() || (!!barcode.trim() && p.barcode === barcode.replace(/\s/g, '')));
  const suggestions = name.trim().length >= 1 && !match ? (products.data ?? []).filter((p) => p.name.toLowerCase().includes(name.trim().toLowerCase())).slice(0, 5) : [];
  async function save() {
    try {
      let productId = match?.id;
      if (!productId) productId = await app.pantry.createProduct({ name, barcode, unit, category: category || null, location: loc || 'vorrat' }, today);
      await app.pantry.addStock({ productId, quantity: qty, location: loc || undefined, bestBefore, useBy, addedOn: today, note });
      refresh(); toast(match ? 'Zum Vorrat hinzugefügt' : 'Neues Produkt angelegt und hinzugefügt'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Lebensmittel hinzufügen" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="pn">Lebensmittel</label><input id="pn" className="input" autoComplete="off" placeholder="z. B. Milch, Hackfleisch, Nudeln" value={name} onChange={(e) => setName(e.target.value)} /></div>
        {suggestions.length > 0 && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {suggestions.map((p) => <button key={p.id} type="button" className="chip" onClick={() => setName(p.name)}>{p.name}</button>)}
          </div>
        )}
        {match && <p className="small muted">Bekanntes Produkt: {match.name}, Einheit {match.unit}, Bestand {fmtQty(match.total)} {match.unit}.</p>}
        <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="pb">Barcode (optional)</label><input id="pb" className="input" inputMode="numeric" placeholder="EAN, 8 oder 13 Ziffern" value={barcode} onChange={(e) => takeCode(e.target.value)} /></div>
          <button type="button" className="btn secondary" style={{ width: 'auto' }} onClick={() => setScan(true)}>Scannen</button>
        </div>
        {scan && <BarcodeScanner onResult={(c) => { setScan(false); takeCode(c); }} onClose={() => setScan(false)} />}
        <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="pq">Menge</label><input id="pq" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
          {!match && <div className="field" style={{ flex: 1 }}><label htmlFor="pu">Einheit</label>
            <select id="pu" className="input" value={unit} onChange={(e) => setUnit(e.target.value)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></div>}
        </div>
        <div className="field"><label htmlFor="pl">Lagerort</label>
          <select id="pl" className="input" value={loc} onChange={(e) => setLoc(e.target.value as Location | '')}>
            <option value="">{match ? `wie üblich (${LOCATION_LABEL[match.location]})` : 'Vorratsschrank'}</option>
            {(Object.keys(LOCATION_LABEL) as Location[]).map((l) => <option key={l} value={l}>{LOCATION_LABEL[l]}</option>)}
          </select></div>
        {!match && <div className="field"><label htmlFor="pc">Kategorie</label>
          <select id="pc" className="input" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">keine</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>}
        <div className="field"><label htmlFor="pmhd">MHD – mindestens haltbar bis</label><input id="pmhd" className="input" type="date" value={bestBefore} onChange={(e) => setBestBefore(e.target.value)} /></div>
        <div className="field"><label htmlFor="pvd">Verbrauchsdatum – zu verbrauchen bis</label><input id="pvd" className="input" type="date" value={useBy} onChange={(e) => setUseBy(e.target.value)} />
          <p className="small muted">Steht nur auf leicht verderblichen Lebensmitteln wie Hackfleisch oder Geflügel. Meist ist nur eins der beiden Daten aufgedruckt.</p></div>
        <div className="field"><label htmlFor="pno">Notiz</label><input id="pno" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Hinzufügen</button>
      </form>
    </Sheet>
  );
}

function StockSheet({ s, onClose }: { s: StockView; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const p = useAsync(() => app.pantry.product(s.product_id), [tick, s.product_id]);
  const [part, setPart] = useState('');
  const [edit, setEdit] = useState(false);
  const [editProduct, setEditProduct] = useState(false);
  const [err, setErr] = useState('');
  async function consume(kind: 'verbraucht' | 'weggeworfen', all: boolean) {
    try {
      const rest = await app.pantry.consume(s.id, { quantity: all ? null : part, date: today, kind });
      refresh(); toast(rest === '0' ? (kind === 'weggeworfen' ? 'Entsorgt' : 'Aufgebraucht') : `Noch ${fmtQty(rest)} ${s.unit} übrig`); setPart('');
      if (rest === '0') onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={s.productName} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{s.productName}</h2>
      <p className="small muted">{fmtQty(s.quantity)} {s.unit} · {LOCATION_LABEL[s.location]} · seit {fmtDate(s.added_on)}</p>
      <div className="card" role="status"><span className={`badge ${BADGE[s.state]}`}>{STATE_LABEL[s.state]}</span><div className="small" style={{ marginTop: 6 }}>{s.reason}</div></div>
      <Section>
        <Row title="MHD" sub={s.best_before ? fmtDate(s.best_before) : 'nicht eingetragen'} chevron={false} />
        <Row title="Verbrauchsdatum" sub={s.use_by ? fmtDate(s.use_by) : 'nicht eingetragen'} chevron={false} />
        <Row title="Geöffnet" sub={s.opened_on ? `${fmtDate(s.opened_on)}${s.openedUntil ? ` · haltbar bis etwa ${fmtDate(s.openedUntil)}` : ''}` : 'nein'} chevron={false} />
        {s.frozen_on && <Row title="Eingefroren" sub={fmtDate(s.frozen_on)} chevron={false} />}
        {s.note && <Row title="Notiz" sub={s.note} chevron={false} />}
      </Section>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={() => void consume('verbraucht', true)}>Aufgebraucht</button>
        {!s.opened_on && <button type="button" className="chip" onClick={async () => { await app.pantry.open(s.id, today); refresh(); toast(p.data?.opened_days ? `Geöffnet, etwa ${p.data.opened_days} Tage haltbar` : 'Als geöffnet markiert'); }}>Geöffnet</button>}
        <button type="button" className="chip" onClick={() => void consume('weggeworfen', true)}>Weggeworfen</button>
      </div>
      <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: 1 }}><label htmlFor="pteil">Teilmenge ({s.unit})</label><input id="pteil" className="input" inputMode="decimal" value={part} onChange={(e) => setPart(e.target.value)} /></div>
        <button type="button" className="btn secondary" style={{ width: 'auto' }} disabled={!part.trim()} onClick={() => void consume('verbraucht', false)}>Verbrauchen</button>
      </div>
      <div className="field"><label htmlFor="pmove">Umlagern</label>
        <select id="pmove" className="input" value={s.location} onChange={async (e) => { await app.pantry.move(s.id, e.target.value as Location, today); refresh(); toast(e.target.value === 'gefrierschrank' ? 'Eingefroren' : 'Umgelagert'); }}>
          {(Object.keys(LOCATION_LABEL) as Location[]).map((l) => <option key={l} value={l}>{LOCATION_LABEL[l]}</option>)}
        </select></div>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={() => setEdit(true)}>Bearbeiten</button>
        <button type="button" className="chip" onClick={() => setEditProduct(true)}>Produkt bearbeiten</button>
        <button type="button" className="chip" onClick={async () => { await app.pantry.deleteStock(s.id); refresh(); toast('Gelöscht (im Papierkorb)'); onClose(); }}>Löschen</button>
      </div>
      {edit && <StockEditSheet s={s} onClose={() => setEdit(false)} />}
      {editProduct && p.data && <ProductSheet p={p.data} onClose={() => setEditProduct(false)} />}
    </Sheet>
  );
}

function StockEditSheet({ s, onClose }: { s: StockView; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [qty, setQty] = useState(fmtQty(s.quantity));
  const [bestBefore, setBestBefore] = useState(s.best_before ?? '');
  const [useBy, setUseBy] = useState(s.use_by ?? '');
  const [opened, setOpened] = useState(s.opened_on ?? '');
  const [note, setNote] = useState(s.note ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try { await app.pantry.updateStock(s.id, { quantity: qty, location: s.location, bestBefore, useBy, openedOn: opened, frozenOn: s.frozen_on, note }, s.version); refresh(); toast('Gespeichert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Vorrat bearbeiten" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="eq">Menge ({s.unit})</label><input id="eq" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
        <div className="field"><label htmlFor="emhd">MHD – mindestens haltbar bis</label><input id="emhd" className="input" type="date" value={bestBefore} onChange={(e) => setBestBefore(e.target.value)} /></div>
        <div className="field"><label htmlFor="evd">Verbrauchsdatum – zu verbrauchen bis</label><input id="evd" className="input" type="date" value={useBy} onChange={(e) => setUseBy(e.target.value)} /></div>
        <div className="field"><label htmlFor="eo">Geöffnet am</label><input id="eo" className="input" type="date" value={opened} onChange={(e) => setOpened(e.target.value)} /></div>
        <div className="field"><label htmlFor="en">Notiz</label><input id="en" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

// ---------------- Produkte ----------------
function Products() {
  const { app, tick } = useApp();
  const [text, setText] = useState('');
  const [onlyMin, setOnlyMin] = useState(false);
  const list = useAsync(() => app.pantry.products({ text, onlyBelowMin: onlyMin }), [tick, text, onlyMin]);
  const [open, setOpen] = useState<ProductView | 'neu' | null>(null);
  return (
    <>
      <div className="field"><label htmlFor="psuche">Suchen</label><input id="psuche" className="input" type="search" placeholder="Name, Barcode, Kategorie" value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div className="row" style={{ gap: 8 }}><button type="button" className={`chip ${onlyMin ? 'on' : ''}`} aria-pressed={onlyMin} onClick={() => setOnlyMin(!onlyMin)}>Nur unter Mindestbestand</button></div>
      <Section>
        {(list.data ?? []).map((p) => (
          <Row key={p.id} title={p.name}
            sub={[`${fmtQty(p.total)} ${p.unit}${p.min_qty ? ` von mind. ${fmtQty(p.min_qty)}` : ''}`, p.category, p.price ? `${formatMoney(p.price)} je ${fmtQty(p.price_qty ?? '1')} ${p.unit}` : null].filter(Boolean).join(' · ')}
            right={p.belowMin ? <span className="badge warn">fehlt {fmtQty(p.missing!)}</span> : undefined} onClick={() => setOpen(p)} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">{onlyMin ? 'Alles über Mindestbestand' : 'Noch keine Produkte'}</span>} chevron={false} />}
      </Section>
      <button className="btn secondary" onClick={() => setOpen('neu')}><Icon name="plus" size={18} /> Produkt anlegen</button>
      <p className="footnote">Mit einem Mindestbestand schlägt MyHome das Produkt später für die Einkaufsliste vor.</p>
      {open && <ProductSheet p={open === 'neu' ? undefined : open} onClose={() => setOpen(null)} />}
    </>
  );
}

function ProductSheet({ p, onClose }: { p?: { id: string; name: string; barcode: string | null; category: string | null; unit: string; location: Location; min_qty: string | null; opened_days: number | null; price_minor: number | null; price_qty: string | null; notes: string | null; version: number }; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const [name, setName] = useState(p?.name ?? '');
  const [barcode, setBarcode] = useState(p?.barcode ?? '');
  const [category, setCategory] = useState(p?.category ?? '');
  const [unit, setUnit] = useState(p?.unit ?? 'Stück');
  const [loc, setLoc] = useState<Location>(p?.location ?? 'vorrat');
  const [minQty, setMinQty] = useState(p?.min_qty ? fmtQty(p.min_qty) : '');
  const [openedDays, setOpenedDays] = useState(p?.opened_days != null ? String(p.opened_days) : '');
  const [price, setPrice] = useState(p?.price_minor != null ? moneyInput(money(BigInt(p.price_minor))) : '');
  const [priceQty, setPriceQty] = useState(p?.price_qty ? fmtQty(p.price_qty) : '');
  const [notes, setNotes] = useState(p?.notes ?? '');
  const [scan, setScan] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    try {
      if (openedDays.trim() && !/^\d+$/.test(openedDays.trim())) throw new Error('Haltbarkeit nach dem Öffnen bitte in ganzen Tagen');
      const i = { name, barcode, category: category || null, unit, location: loc, minQty, openedDays: openedDays.trim() ? Number(openedDays) : null, price: price.trim() ? parseEuroInput(price) : null, priceQty, notes };
      if (p) await app.pantry.updateProduct(p.id, i, p.version, today); else await app.pantry.createProduct(i, today);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={p ? 'Produkt bearbeiten' : 'Produkt anlegen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="xn">Bezeichnung</label><input id="xn" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="xb">Barcode</label><input id="xb" className="input" inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value)} /></div>
          <button type="button" className="btn secondary" style={{ width: 'auto' }} onClick={() => setScan(true)}>Scannen</button>
        </div>
        {scan && <BarcodeScanner onResult={(c) => { setScan(false); setBarcode(c); }} onClose={() => setScan(false)} />}
        <div className="row" style={{ gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="xu">Einheit</label><select id="xu" className="input" value={unit} onChange={(e) => setUnit(e.target.value)}>{[...new Set([...UNITS, unit])].map((u) => <option key={u}>{u}</option>)}</select></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="xl">Üblicher Lagerort</label><select id="xl" className="input" value={loc} onChange={(e) => setLoc(e.target.value as Location)}>{(Object.keys(LOCATION_LABEL) as Location[]).map((l) => <option key={l} value={l}>{LOCATION_LABEL[l]}</option>)}</select></div>
        </div>
        <div className="field"><label htmlFor="xc">Kategorie</label><select id="xc" className="input" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">keine</option>{[...new Set([...CATEGORIES, ...(category ? [category] : [])])].map((c) => <option key={c}>{c}</option>)}</select></div>
        <div className="field"><label htmlFor="xm">Mindestbestand ({unit})</label><input id="xm" className="input" inputMode="decimal" placeholder="leer = kein Mindestbestand" value={minQty} onChange={(e) => setMinQty(e.target.value)} /></div>
        <div className="field"><label htmlFor="xo">Nach dem Öffnen haltbar (Tage)</label><input id="xo" className="input" inputMode="numeric" placeholder="z. B. 3 bei Milch" value={openedDays} onChange={(e) => setOpenedDays(e.target.value)} /></div>
        <div className="row" style={{ gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="xp">Preis in €</label><input id="xp" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="xpq">für Menge ({unit})</label><input id="xpq" className="input" inputMode="decimal" placeholder="1" value={priceQty} onChange={(e) => setPriceQty(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="xno">Notizen</label><input id="xno" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
        {p && app.registry.isEnabled('household.shopping') && <button type="button" className="btn secondary" style={{ marginTop: 8 }} onClick={async () => { await app.shopping.addItem(await app.shopping.defaultList(), { name: p.name, productId: p.id }); refresh(); toast('Auf die Einkaufsliste gesetzt'); }}>Auf die Einkaufsliste</button>}
        {p && <button type="button" className="btn secondary" style={{ marginTop: 8 }} onClick={async () => { await app.pantry.deleteProduct(p.id); refresh(); toast('Produkt gelöscht (im Papierkorb)'); onClose(); }}>Produkt löschen</button>}
      </form>
    </Sheet>
  );
}

// ---------------- Verbrauch ----------------
function Usage() {
  const { app, tick } = useApp();
  const today = localToday();
  const from = addDays(today, -29);
  const list = useAsync(() => app.pantry.usage(from, today), [tick]);
  const wasted = (list.data ?? []).filter((u) => u.wasted !== '0');
  return (
    <>
      <p className="muted small">Letzte 30 Tage ({fmtDate(from)} – {fmtDate(today)}).</p>
      <Section title="Weggeworfen">
        {wasted.map((u) => <Row key={u.productId} title={u.name} sub={`${fmtQty(u.wasted)} ${u.unit} weggeworfen`} chevron={false} />)}
        {list.data && wasted.length === 0 && <Row title={<span className="muted">Nichts weggeworfen</span>} chevron={false} />}
      </Section>
      <Section title="Verbraucht">
        {(list.data ?? []).filter((u) => u.used !== '0').map((u) => <Row key={u.productId} title={u.name} sub={`${fmtQty(u.used)} ${u.unit}`} chevron={false} />)}
        {list.data && list.data.every((u) => u.used === '0') && <Row title={<span className="muted">Noch nichts verbraucht</span>} chevron={false} />}
      </Section>
    </>
  );
}
