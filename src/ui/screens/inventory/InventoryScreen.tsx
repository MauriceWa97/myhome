import { useState, useEffect } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, parseEuroInput, type Money } from '../../../core/money';
import { ITEM_CATEGORIES, ITEM_STATUS_LABEL, type Item, type Residence, type Room } from '../../../modules/inventory/inventory';
import { moneyInput } from '../finance/forms';
import { Attachments } from '../documents/parts';
import { RelatedTasks } from '../Tasks';
import { openOrderNext } from '../orders/OrdersScreen';
import { ItemWarranties } from '../warranty/WarrantyScreen';
import { ItemManuals } from '../manuals/ManualsScreen';
import { ItemMaintenance } from '../maintenance/MaintenanceScreen';

function parseAmount(s: string): Money | null | 'fehler' {
  if (!s.trim()) return null;
  try { const m = parseEuroInput(s); return m.minor < 0n ? 'fehler' : m; } catch { return 'fehler'; }
}

let pendingOpen: string | null = null;
/** Öffnet beim nächsten Anzeigen direkt diesen Gegenstand. */
export function openItemNext(id: string) { pendingOpen = id; }

function itemSub(it: Item, withRoom: boolean): string {
  return [
    withRoom ? it.room_name ?? 'ohne Raum' : null,
    it.quantity > 1 ? `${it.quantity} Stück` : null,
    [it.manufacturer, it.model].filter(Boolean).join(' ') || null,
    it.purchase_date ? `gekauft ${fmtDate(it.purchase_date)}` : null,
    it.status === 'geplant' ? 'geplant' : null,
    it.status === 'verkauft' || it.status === 'entsorgt' ? `${ITEM_STATUS_LABEL[it.status]} ${fmtDate(it.disposed_on)}` : null,
  ].filter(Boolean).join(' · ');
}

/** Wohnungsinventar (Modul 11). */
export function InventoryScreen() {
  const { app, tick, pop } = useApp();
  const residence = useAsync(() => app.inventory.current(), [tick]);
  const rooms = useAsync(() => app.inventory.rooms(), [tick]);
  const summary = useAsync(() => app.inventory.summary(), [tick]);
  const [view, setView] = useState<'vorhanden' | 'weg'>('vorhanden');
  const [roomId, setRoomId] = useState<string | 'ohne' | ''>('');
  const [text, setText] = useState('');
  const items = useAsync(() => app.inventory.items({ status: view, roomId: roomId || undefined, text }), [tick, view, roomId, text]);
  const [openId, setOpenId] = useState<string | null>(() => pendingOpen);
  // Erst nach dem Einblenden zurücksetzen: ein verworfener Render (z. B. Nachladen) darf das Ziel nicht verlieren.
  useEffect(() => { pendingOpen = null; }, []);
  const [sheet, setSheet] = useState<{ kind: 'item' } | { kind: 'room'; r?: Room } | { kind: 'residence'; r?: Residence } | null>(null);

  if (openId) return <ItemView id={openId} onBack={() => setOpenId(null)} />;
  if (residence.data === null) {
    return (
      <>
        <TopBar title="Inventar" onBack={pop} />
        <p className="muted">Lege zuerst deine Wohnung an. Danach kannst du Räume und Gegenstände erfassen, z. B. Möbel und Geräte mit Kaufbeleg.</p>
        <button className="btn" onClick={() => setSheet({ kind: 'residence' })}><Icon name="plus" size={18} /> Wohnung anlegen</button>
        {sheet?.kind === 'residence' && <ResidenceSheet onClose={() => setSheet(null)} />}
      </>
    );
  }
  const res = residence.data;
  const s = summary.data;
  const room = rooms.data?.find((r) => r.id === roomId);
  const list = items.data ?? [];

  return (
    <>
      <TopBar title="Inventar" onBack={pop} />
      {res && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <span>{res.name}</span><strong className="num" style={{ fontSize: 22 }} data-testid="inventar-summe">{s ? formatMoney(s.total) : '–'}</strong>
          </div>
          <div className="small muted">{s ? `${s.count} ${s.count === 1 ? 'Gegenstand' : 'Gegenstände'} · Summe der Kaufpreise${s.unpriced ? ` · ${s.unpriced} ohne Preis` : ''}` : ''}</div>
          <Row title="Wohnung bearbeiten" sub={[res.address, res.move_in ? `Einzug ${fmtDate(res.move_in)}` : null].filter(Boolean).join(' · ') || undefined} onClick={() => setSheet({ kind: 'residence', r: res })} />
        </div>
      )}
      <button className="btn" onClick={() => setSheet({ kind: 'item' })}><Icon name="plus" size={18} /> Gegenstand hinzufügen</button>
      <div className="row" style={{ gap: 8 }} role="group" aria-label="Ansicht">
        <button type="button" className={`chip ${view === 'vorhanden' ? 'on' : ''}`} aria-pressed={view === 'vorhanden'} onClick={() => { setView('vorhanden'); setRoomId(''); }}>Vorhanden</button>
        <button type="button" className={`chip ${view === 'weg' ? 'on' : ''}`} aria-pressed={view === 'weg'} onClick={() => { setView('weg'); setRoomId(''); }}>Verkauft & entsorgt</button>
      </div>
      <div className="field"><label htmlFor="isuche">Suchen</label><input id="isuche" className="input" type="search" placeholder="Name, Hersteller, Modell, Seriennummer" value={text} onChange={(e) => setText(e.target.value)} /></div>

      {!roomId && view === 'vorhanden' && !text.trim() && (
        <Section title="Räume" footer="Raum antippen, um nur seine Gegenstände zu sehen.">
          {(rooms.data ?? []).map((r) => {
            const g = s?.byRoom.find((b) => b.roomId === r.id);
            return <Row key={r.id} icon="zuhause" title={r.name} sub={[`${r.items} ${r.items === 1 ? 'Eintrag' : 'Einträge'}`, r.area_m2 ? `${r.area_m2} m²` : null, g && g.total.minor > 0n ? formatMoney(g.total) : null].filter(Boolean).join(' · ')} onClick={() => setRoomId(r.id)} />;
          })}
          {s?.byRoom.some((b) => b.roomId === null) && <Row icon="box" title="Ohne Raum" onClick={() => setRoomId('ohne')} />}
          <Row icon="plus" title="Raum anlegen" onClick={() => setSheet({ kind: 'room' })} chevron={false} />
        </Section>
      )}

      {roomId && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="chip on" onClick={() => setRoomId('')} aria-label="Raumfilter aufheben">{room?.name ?? 'Ohne Raum'} ✕</button>
          {room && <button type="button" className="chip" onClick={() => setSheet({ kind: 'room', r: room })}>Raum bearbeiten</button>}
        </div>
      )}

      {(roomId || view === 'weg' || text.trim()) ? (
        <Section title={view === 'weg' ? 'Verkauft & entsorgt' : room?.name ?? (roomId === 'ohne' ? 'Ohne Raum' : 'Treffer')}>
          {list.map((it) => <Row key={it.id} icon="box" title={it.name} sub={itemSub(it, !roomId)} right={it.total ? <span className="num">{formatMoney(it.total)}</span> : undefined} onClick={() => setOpenId(it.id)} />)}
          {items.data && list.length === 0 && <Row title={<span className="muted">Keine Gegenstände</span>} chevron={false} />}
        </Section>
      ) : (
        <Section title="Alle Gegenstände">
          {list.map((it) => <Row key={it.id} icon="box" title={it.name} sub={itemSub(it, true)} right={it.total ? <span className="num">{formatMoney(it.total)}</span> : undefined} onClick={() => setOpenId(it.id)} />)}
          {items.data && list.length === 0 && <Row title={<span className="muted">Noch nichts erfasst</span>} chevron={false} />}
        </Section>
      )}
      <p className="footnote">Werte sind Kaufpreise ohne Wertverlust, z. B. als Grundlage für die Hausratversicherung.</p>

      {sheet?.kind === 'item' && <ItemSheet defaultRoomId={roomId && roomId !== 'ohne' ? roomId : ''} onClose={() => setSheet(null)} onCreated={setOpenId} />}
      {sheet?.kind === 'room' && res && <RoomSheet residenceId={res.id} r={sheet.r} onClose={() => setSheet(null)} onDeleted={() => setRoomId('')} />}
      {sheet?.kind === 'residence' && <ResidenceSheet r={sheet.r} onClose={() => setSheet(null)} />}
    </>
  );
}

function ItemView({ id, onBack }: { id: string; onBack: () => void }) {
  const { app, tick, push, refresh, toast } = useApp();
  const q = useAsync(() => app.inventory.item(id), [tick, id]);
  const order = useAsync(() => app.inventory.orderOf(id), [tick, id]);
  const [sheet, setSheet] = useState<'edit' | 'move' | 'dispose' | 'delete' | null>(null);
  const act = async (f: () => Promise<unknown>, msg: string) => { try { await f(); refresh(); toast(msg); } catch (e) { toast((e as Error).message); } };
  if (q.error) return <><TopBar title="Gegenstand" large={false} onBack={onBack} backLabel="Inventar" /><p className="muted">Nicht gefunden.</p></>;
  const it = q.data;
  if (!it) return <TopBar title="" large={false} onBack={onBack} backLabel="Inventar" />;
  const gone = it.status === 'verkauft' || it.status === 'entsorgt';
  return (
    <>
      <TopBar title={it.name} large={false} onBack={onBack} backLabel="Inventar"
        right={<button className="iconbtn" onClick={() => setSheet('edit')} aria-label="Gegenstand bearbeiten"><Icon name="edit" size={20} /></button>} />
      <div className="card">
        <div className="small muted">{gone ? ITEM_STATUS_LABEL[it.status] : it.room_name ?? 'ohne Raum'}{it.status === 'geplant' ? ' · geplant' : ''}</div>
        <div style={{ fontSize: 22, fontWeight: 600 }} className="num" data-testid="gegenstand-preis">{it.total ? formatMoney(it.total) : 'kein Preis'}</div>
        {it.quantity > 1 && it.price && <div className="small muted">{it.quantity} × {formatMoney(it.price)}</div>}
        {gone && <p className="small">{ITEM_STATUS_LABEL[it.status]} am {fmtDate(it.disposed_on)}{it.disposal_note ? `: ${it.disposal_note}` : ''}</p>}
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {!gone && <button type="button" className="chip" onClick={() => setSheet('move')}>Anderer Raum</button>}
        {!gone && <button type="button" className="chip" onClick={() => setSheet('dispose')}>Verkauft oder entsorgt</button>}
        {gone && <button type="button" className="chip" onClick={() => act(() => app.inventory.restore(it.id), 'Wieder im Inventar')}>Wieder vorhanden</button>}
      </div>
      <Section title="Angaben">
        {it.category && <Row title="Kategorie" right={it.category} chevron={false} />}
        {it.manufacturer && <Row title="Hersteller" right={it.manufacturer} chevron={false} />}
        {it.model && <Row title="Modell" right={it.model} chevron={false} />}
        {it.serial_no && <Row title="Seriennummer" right={<span className="num">{it.serial_no}</span>} chevron={false} />}
        {it.purchase_date && <Row title="Kaufdatum" right={fmtDate(it.purchase_date)} chevron={false} />}
        {it.received_on && <Row title="Erhalten am" right={fmtDate(it.received_on)} chevron={false} />}
        {it.seller && <Row title="Händler" right={it.seller} chevron={false} />}
        {it.notes && <Row title="Notizen" sub={it.notes} chevron={false} />}
      </Section>
      {order.data && <Section title="Bestellung"><Row title="Zur Bestellung" sub="Lieferung, Rückgabefrist, Rechnung" onClick={() => { openOrderNext(order.data!); push({ kind: 'module', id: 'org.orders' }); }} /></Section>}
      {app.registry.isEnabled('home.warranty') && <ItemWarranties item={it} />}
      <Attachments entityType="item" entityId={it.id} relation="beleg" only title="Kaufbeleg & Fotos" defaultCategory="rechnung" />
      {app.registry.isEnabled('home.maintenance') && <ItemMaintenance item={it} />}
      {app.registry.isEnabled('home.manuals') && <ItemManuals item={it} />}
      {!gone && <RelatedTasks entityType="item" entityId={it.id} />}
      <button className="btn danger" onClick={() => setSheet('delete')}><Icon name="trash" size={18} /> Löschen</button>
      {sheet === 'edit' && <ItemSheet it={it} onClose={() => setSheet(null)} />}
      {sheet === 'move' && <MoveSheet it={it} onClose={() => setSheet(null)} />}
      {sheet === 'dispose' && <DisposeSheet it={it} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && (
        <Sheet label="Gegenstand löschen?" onClose={() => setSheet(null)}>
          <p className="small">„{it.name}“ kommt in den Papierkorb. Wenn du ihn verkauft oder entsorgt hast, nutze lieber „Verkauft oder entsorgt“, dann bleibt die Historie erhalten. Verknüpfte Belege bleiben in der Dokumentablage.</p>
          <button className="btn danger" onClick={async () => { await app.inventory.deleteItem(it.id); refresh(); toast('Gelöscht (Papierkorb)'); onBack(); }}>In den Papierkorb</button>
        </Sheet>
      )}
    </>
  );
}

function RoomSelect({ id, value, onChange, label = 'Raum' }: { id: string; value: string; onChange: (v: string) => void; label?: string }) {
  const { app, tick } = useApp();
  const rooms = useAsync(() => app.inventory.rooms(), [tick]);
  return (
    <div className="field"><label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Ohne Raum</option>
        {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select></div>
  );
}

function ItemSheet({ it, defaultRoomId = '', onClose, onCreated }: { it?: Item; defaultRoomId?: string; onClose: () => void; onCreated?: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(it?.name ?? '');
  const [roomId, setRoomId] = useState(it?.room_id ?? defaultRoomId);
  const [category, setCategory] = useState(it?.category ?? '');
  const [manufacturer, setManufacturer] = useState(it?.manufacturer ?? '');
  const [model, setModel] = useState(it?.model ?? '');
  const [serial, setSerial] = useState(it?.serial_no ?? '');
  const [price, setPrice] = useState(it?.price ? moneyInput(it.price) : '');
  const [quantity, setQuantity] = useState(String(it?.quantity ?? 1));
  const [purchaseDate, setPurchaseDate] = useState(it?.purchase_date ?? '');
  const [seller, setSeller] = useState(it?.seller ?? '');
  const [planned, setPlanned] = useState(it?.status === 'geplant');
  const [notes, setNotes] = useState(it?.notes ?? '');
  const warrantyOn = !it && app.registry.isEnabled('home.warranty');
  const [statutory, setStatutory] = useState(true);
  const [err, setErr] = useState('');
  async function save() {
    const p = parseAmount(price);
    if (p === 'fehler') { setErr('Preis bitte als Euro-Betrag eingeben'); return; }
    const qn = Number(quantity);
    const input = { name, roomId: roomId || null, category, manufacturer, model, serialNo: serial, price: p, quantity: qn, purchaseDate: purchaseDate || null, receivedOn: it?.received_on ?? null, seller, notes, status: planned ? 'geplant' as const : 'aktiv' as const };
    try {
      if (it) { await app.inventory.updateItem(it.id, input, it.version); refresh(); toast('Gespeichert'); onClose(); }
      else {
        const id = await app.inventory.createItem(input);
        if (warrantyOn && statutory && seller.trim() && purchaseDate) await app.warranty.statutoryFromItem(id);
        refresh(); toast('Im Inventar'); onClose(); onCreated?.(id);
      }
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={it ? 'Gegenstand bearbeiten' : 'Neuer Gegenstand'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="in">Bezeichnung</label><input id="in" className="input" placeholder="z. B. Waschmaschine" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <RoomSelect id="ir" value={roomId} onChange={setRoomId} />
        <div className="field"><label htmlFor="ik">Kategorie</label>
          <select id="ik" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Keine</option>
            {[...new Set([...ITEM_CATEGORIES, ...(category ? [category] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
          </select></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ih">Hersteller</label><input id="ih" className="input" value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="im">Modell</label><input id="im" className="input" value={model} onChange={(e) => setModel(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="isn">Seriennummer</label><input id="isn" className="input" autoCapitalize="characters" value={serial} onChange={(e) => setSerial(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 2 }}><label htmlFor="ip">Kaufpreis je Stück in €</label><input id="ip" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="iq">Menge</label><input id="iq" className="input" inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="id">Kaufdatum</label><input id="id" className="input" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="is">Händler</label><input id="is" className="input" value={seller} onChange={(e) => setSeller(e.target.value)} /></div>
        </div>
        {it?.status !== 'verkauft' && it?.status !== 'entsorgt' && (
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={planned} onChange={(e) => setPlanned(e.target.checked)} /> Noch nicht vorhanden (geplant)</label>
        )}
        {warrantyOn && seller.trim() && purchaseDate && (
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={statutory} onChange={(e) => setStatutory(e.target.checked)} /> Gewährleistung eintragen (2 Jahre ab Kauf)</label>
        )}
        <div className="field"><label htmlFor="io">Notizen</label><textarea id="io" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

function MoveSheet({ it, onClose }: { it: Item; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [roomId, setRoomId] = useState(it.room_id ?? '');
  return (
    <Sheet label="In anderen Raum" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); try { await app.inventory.moveItem(it.id, roomId || null); refresh(); toast('Raum geändert'); onClose(); } catch (er) { toast((er as Error).message); } }}>
        <RoomSelect id="mr" value={roomId} onChange={setRoomId} label="Neuer Raum" />
        <button className="btn">Übernehmen</button>
      </form>
    </Sheet>
  );
}

function DisposeSheet({ it, onClose }: { it: Item; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [status, setStatus] = useState<'verkauft' | 'entsorgt'>('verkauft');
  const [date, setDate] = useState(localToday());
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  return (
    <Sheet label="Verkauft oder entsorgt" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); try { await app.inventory.dispose(it.id, status, date, note); refresh(); toast(status === 'verkauft' ? 'Als verkauft markiert' : 'Als entsorgt markiert'); onClose(); } catch (er) { setErr((er as Error).message); } }}>
        <div className="row" style={{ gap: 8 }} role="group" aria-label="Verbleib">
          <button type="button" className={`chip ${status === 'verkauft' ? 'on' : ''}`} aria-pressed={status === 'verkauft'} onClick={() => setStatus('verkauft')}>Verkauft</button>
          <button type="button" className={`chip ${status === 'entsorgt' ? 'on' : ''}`} aria-pressed={status === 'entsorgt'} onClick={() => setStatus('entsorgt')}>Entsorgt</button>
        </div>
        <div className="field"><label htmlFor="dd">Datum</label><input id="dd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="dn">Notiz</label><input id="dn" className="input" placeholder="z. B. an Nachbarn für 50 €, Wertstoffhof" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <p className="small muted">Der Gegenstand bleibt mit Belegen in der Historie unter „Verkauft & entsorgt“.</p>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function RoomSheet({ residenceId, r, onClose, onDeleted }: { residenceId: string; r?: Room; onClose: () => void; onDeleted: () => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(r?.name ?? '');
  const [area, setArea] = useState(r?.area_m2 ?? '');
  const [floor, setFloor] = useState(r?.floor ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try {
      if (r) await app.inventory.updateRoom(r.id, { name, areaM2: area || null, floor }, r.version);
      else await app.inventory.createRoom(residenceId, { name, areaM2: area || null, floor });
      refresh(); toast(r ? 'Gespeichert' : 'Raum angelegt'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={r ? 'Raum bearbeiten' : 'Neuer Raum'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="rn">Name des Raums</label><input id="rn" className="input" placeholder="z. B. Küche, Bad, Keller" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ra">Fläche in m²</label><input id="ra" className="input" inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="rf">Etage</label><input id="rf" className="input" value={floor} onChange={(e) => setFloor(e.target.value)} /></div>
        </div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim()}>Speichern</button>
        {r && <button type="button" className="btn danger" onClick={async () => { await app.inventory.deleteRoom(r.id); refresh(); toast('Raum gelöscht, Gegenstände sind jetzt ohne Raum'); onDeleted(); onClose(); }}>Raum löschen</button>}
      </form>
    </Sheet>
  );
}

function ResidenceSheet({ r, onClose }: { r?: Residence; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(r?.name ?? 'Meine Wohnung');
  const [address, setAddress] = useState(r?.address ?? '');
  const [moveIn, setMoveIn] = useState(r?.move_in ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try {
      if (r) await app.inventory.updateResidence(r.id, { name, address, moveIn: moveIn || null, moveOut: r.move_out }, r.version);
      else await app.inventory.createResidence({ name, address, moveIn: moveIn || null });
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={r ? 'Wohnung bearbeiten' : 'Wohnung anlegen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="wname">Bezeichnung</label><input id="wname" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="waddr">Adresse (optional)</label><input id="waddr" className="input" value={address} onChange={(e) => setAddress(e.target.value)} /></div>
        <div className="field"><label htmlFor="wein">Einzug (optional)</label><input id="wein" className="input" type="date" value={moveIn} onChange={(e) => setMoveIn(e.target.value)} /></div>
        <p className="small muted">Die Adresse bleibt verschlüsselt auf dem iPhone.</p>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

/** „Ins Inventar übernehmen“ in der Bestellansicht (nur wenn das Inventar aktiv ist). */
export function OrderInventory({ orderId, description, delivered }: { orderId: string; description: string; delivered: boolean }) {
  const { app, tick, push, refresh, toast } = useApp();
  const ids = useAsync(() => app.inventory.itemsOfOrder(orderId), [tick, orderId]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(description);
  const [roomId, setRoomId] = useState('');
  const [category, setCategory] = useState('');
  const warrantyOn = app.registry.isEnabled('home.warranty');
  const [statutory, setStatutory] = useState(true);
  const [err, setErr] = useState('');
  const residence = useAsync(() => app.inventory.current(), [tick]);
  if (!ids.data) return null;
  if (ids.data.length === 0 && !delivered) return null;
  return (
    <Section title="Inventar">
      {ids.data.map((id) => <Row key={id} icon="box" title="Im Inventar ansehen" onClick={() => { openItemNext(id); push({ kind: 'module', id: 'home.inventory' }); }} />)}
      {delivered && <Row icon="plus" title={ids.data.length ? 'Weiteren Gegenstand übernehmen' : 'Ins Inventar übernehmen'} sub="Kaufdatum, Preis, Händler und Rechnung werden übernommen" onClick={() => setOpen(true)} chevron={false} />}
      {open && (
        <Sheet label="Ins Inventar übernehmen" onClose={() => setOpen(false)}>
          <form onSubmit={async (e) => {
            e.preventDefault();
            try {
              if (!residence.data) await app.inventory.createResidence({ name: 'Meine Wohnung' });
              const id = await app.inventory.fromOrder(orderId, { name, roomId: roomId || null, category: category || null }, localToday());
              if (warrantyOn && statutory) await app.warranty.statutoryFromItem(id);
              refresh(); toast('Im Inventar'); setOpen(false);
            } catch (er) { setErr((er as Error).message); }
          }}>
            <div className="field"><label htmlFor="oin">Bezeichnung</label><input id="oin" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
            {residence.data && <RoomSelect id="oir" value={roomId} onChange={setRoomId} />}
            <div className="field"><label htmlFor="oik">Kategorie</label>
              <select id="oik" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Keine</option>
                {ITEM_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select></div>
            {warrantyOn && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={statutory} onChange={(e) => setStatutory(e.target.checked)} /> Gewährleistung eintragen (2 Jahre ab Lieferung)</label>}
            <p className="small muted">Die Rechnung wird verknüpft, nicht kopiert.{!residence.data ? ' Es wird automatisch „Meine Wohnung“ angelegt.' : ''}</p>
            {err && <div className="error" role="alert">{err}</div>}
            <button className="btn">Übernehmen</button>
          </form>
        </Sheet>
      )}
    </Section>
  );
}
