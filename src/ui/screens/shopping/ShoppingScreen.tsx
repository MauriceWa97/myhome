import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, money, parseEuroInput, type Money } from '../../../core/money';
import { fmtQty } from '../../../core/quantity';
import { AISLE_ORDER, type Item, type List } from '../../../modules/shopping/shopping';
import { moneyInput } from '../finance/forms';

function parsePrice(s: string): Money | null {
  if (!s.trim()) return null;
  const m = parseEuroInput(s);
  if (m.minor < 0n) throw new Error('Preis darf nicht negativ sein');
  return m;
}
const qtyText = (it: { quantity: string | null; unit: string | null }) => (it.quantity ? `${fmtQty(it.quantity)}${it.unit ? ` ${it.unit}` : ''}` : '');

/** Einkaufsliste (Modul 17). */
export function ShoppingScreen() {
  const { app, tick, pop } = useApp();
  const [view, setView] = useState<'liste' | 'erledigt'>('liste');
  const lists = useAsync(async () => { await app.shopping.defaultList(); return app.shopping.lists('offen'); }, [tick]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [newList, setNewList] = useState(false);
  const all = lists.data ?? [];
  const l = all.find((x) => x.id === chosen) ?? all[0];
  return (
    <>
      <TopBar title="Einkaufsliste" onBack={pop} />
      <div className="row" style={{ gap: 8 }} role="group" aria-label="Ansicht">
        <button type="button" className={`chip ${view === 'liste' ? 'on' : ''}`} aria-pressed={view === 'liste'} onClick={() => setView('liste')}>Einkaufen</button>
        <button type="button" className={`chip ${view === 'erledigt' ? 'on' : ''}`} aria-pressed={view === 'erledigt'} onClick={() => setView('erledigt')}>Erledigte Einkäufe</button>
      </div>
      {view === 'erledigt' ? <Done /> : l && (
        <>
          {all.length > 1 && (
            <div className="field"><label htmlFor="sl">Liste</label>
              <select id="sl" className="input" value={l.id} onChange={(e) => setChosen(e.target.value)}>
                {all.map((x) => <option key={x.id} value={x.id}>{x.name}{x.shop ? ` (${x.shop})` : ''} · {x.open} offen</option>)}
              </select></div>
          )}
          <ListView l={l} />
          <div className="row" style={{ gap: 8 }}><button type="button" className="chip" onClick={() => setNewList(true)}>Weitere Liste anlegen</button></div>
        </>
      )}
      {newList && <ListSheet onClose={() => setNewList(false)} onCreated={setChosen} />}
    </>
  );
}

function ListView({ l }: { l: List }) {
  const { app, tick, refresh, toast } = useApp();
  const items = useAsync(() => app.shopping.items(l.id), [tick, l.id]);
  const sugg = useAsync(() => app.shopping.suggestions(l.id), [tick, l.id]);
  const total = useAsync(() => app.shopping.checkedTotal(l.id), [tick, l.id]);
  const [text, setText] = useState('');
  const [qty, setQty] = useState('');
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState<Item | null>(null);
  const [finish, setFinish] = useState(false);
  const [editList, setEditList] = useState(false);
  const all = items.data ?? [];
  const open = all.filter((x) => !x.checked), done = all.filter((x) => x.checked);
  const groups = [...new Set(open.map((x) => x.category ?? 'Sonstiges'))].sort((a, b) => (AISLE_ORDER.indexOf(a) + 99) % 99 - (AISLE_ORDER.indexOf(b) + 99) % 99);
  async function add() {
    setErr('');
    const name = text, quantity = qty;
    if (!name.trim()) { setErr('Was soll auf die Liste?'); return; }
    setText(''); setQty('');
    try { await app.shopping.addItem(l.id, { name, quantity }); refresh(); } catch (e) { setText(name); setQty(quantity); setErr((e as Error).message); }
  }
  async function toggle(it: Item) { await app.shopping.check(it.id, !it.checked); refresh(); }
  const itemRow = (it: Item) => (
    <div key={it.id} className="row" style={{ gap: 10, alignItems: 'center' }}>
      <input type="checkbox" checked={!!it.checked} onChange={() => void toggle(it)} aria-label={`${it.name} ${it.checked ? 'wieder offen' : 'abhaken'}`} style={{ width: 22, height: 22 }} />
      <button type="button" style={{ all: 'unset', flex: 1, cursor: 'pointer' }} onClick={() => setEdit(it)}>
        <span style={it.checked ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{it.name}</span>
        <span className="small muted" style={{ display: 'block' }}>{[qtyText(it), it.price ? formatMoney(it.price) : null, it.source === 'mindestbestand' ? 'Mindestbestand' : it.source === 'rezept' ? 'aus Rezept' : null, it.note].filter(Boolean).join(' · ')}</span>
      </button>
    </div>
  );
  return (
    <>
      <form className="row" style={{ gap: 8, alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div className="field" style={{ flex: 3 }}><label htmlFor="sadd">Was brauchst du?</label><input id="sadd" className="input" autoComplete="off" placeholder="z. B. Milch" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="sqty">Menge</label><input id="sqty" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
        <button className="btn" style={{ width: 'auto' }} aria-label="Auf die Liste"><Icon name="plus" size={18} /></button>
      </form>
      {err && <div className="error" role="alert">{err}</div>}
      {(sugg.data ?? []).length > 0 && (
        <Section title="Vorschläge (unter Mindestbestand)">
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {sugg.data!.map((s) => (
              <button key={s.productId} type="button" className="chip" onClick={async () => { await app.shopping.addSuggestions(l.id, [s.productId]); refresh(); }}>+ {s.name} ({fmtQty(s.quantity)} {s.unit})</button>
            ))}
            {sugg.data!.length > 1 && <button type="button" className="chip on" onClick={async () => { const n = await app.shopping.addSuggestions(l.id); refresh(); toast(`${n} übernommen`); }}>Alle übernehmen</button>}
          </div>
        </Section>
      )}
      {groups.map((g) => <Section key={g} title={g}>{open.filter((x) => (x.category ?? 'Sonstiges') === g).map(itemRow)}</Section>)}
      {items.data && open.length === 0 && <Section><Row title={<span className="muted">{done.length ? 'Alles im Wagen' : 'Die Liste ist leer'}</span>} chevron={false} /></Section>}
      {done.length > 0 && (
        <Section title={`Im Wagen (${done.length})${total.data && total.data.minor ? ` · ${formatMoney(total.data)}` : ''}`}>
          {done.map(itemRow)}
        </Section>
      )}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {done.length > 0 && <button type="button" className="btn" onClick={() => setFinish(true)}>Einkauf abschließen</button>}
        <button type="button" className="chip" onClick={() => setEditList(true)}>Liste bearbeiten</button>
      </div>
      {edit && <ItemSheet it={edit} onClose={() => setEdit(null)} />}
      {finish && <FinishSheet l={l} initialTotal={total.data ?? null} onClose={() => setFinish(false)} />}
      {editList && <ListSheet l={l} onClose={() => setEditList(false)} />}
    </>
  );
}

function ItemSheet({ it, onClose }: { it: Item; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(it.name);
  const [qty, setQty] = useState(it.quantity ? fmtQty(it.quantity) : '');
  const [unit, setUnit] = useState(it.unit ?? '');
  const [price, setPrice] = useState(it.price ? moneyInput(it.price) : '');
  const [note, setNote] = useState(it.note ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try { await app.shopping.updateItem(it.id, { name, quantity: qty, unit, category: it.category, note, price: parsePrice(price) }, it.version); refresh(); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Eintrag bearbeiten" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="in">Bezeichnung</label><input id="in" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="row" style={{ gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="iq">Menge</label><input id="iq" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="iu">Einheit</label><input id="iu" className="input" value={unit} onChange={(e) => setUnit(e.target.value)} disabled={!!it.product_id} /></div>
        </div>
        <div className="field"><label htmlFor="ip">Preis in € (für diese Menge)</label><input id="ip" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        <div className="field"><label htmlFor="ino">Notiz</label><input id="ino" className="input" placeholder="z. B. Bio, große Packung" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {it.product_id && <p className="small muted">Mit Vorräte-Produkt verknüpft: Beim Abschließen landet die Menge im Vorrat und der Preis wird übernommen.</p>}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
        <button type="button" className="btn secondary" style={{ marginTop: 8 }} onClick={async () => { await app.shopping.deleteItem(it.id); refresh(); toast('Entfernt'); onClose(); }}>Von der Liste nehmen</button>
      </form>
    </Sheet>
  );
}

function FinishSheet({ l, initialTotal, onClose }: { l: List; initialTotal: Money | null; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const ledgerOn = app.registry.isEnabled('finance.ledger');
  const pantryOn = app.registry.isEnabled('household.pantry');
  const accounts = useAsync(() => (ledgerOn ? app.ledger.accounts() : Promise.resolve([])), [tick]);
  const total = { data: initialTotal };
  const [date, setDate] = useState(localToday());
  const [shop, setShop] = useState(l.shop ?? '');
  // Vorbelegung sofort beim Öffnen, damit sie nicht in eine laufende Eingabe hineinspringt
  const [sum, setSum] = useState<string>(initialTotal && initialTotal.minor ? moneyInput(initialTotal) : '');
  const [account, setAccount] = useState('');
  const [intoPantry, setIntoPantry] = useState(true);
  const [err, setErr] = useState('');
  const sumText = sum;
  async function save() {
    try {
      const t = parsePrice(sumText);
      const r = await app.shopping.finish(l.id, { date, shop, total: t ?? money(0n), accountId: account || null, intoPantry });
      refresh();
      toast([r.stocked ? `${r.stocked} in den Vorrat` : null, r.txId ? 'gebucht' : null, r.carried ? `${r.carried} offen übertragen` : null].filter(Boolean).join(', ') || 'Einkauf abgeschlossen');
      onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Einkauf abschließen" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="fd">Datum</label><input id="fd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="fs">Geschäft</label><input id="fs" className="input" value={shop} onChange={(e) => setShop(e.target.value)} /></div>
        <div className="field"><label htmlFor="ft">Betrag laut Kassenbon in €</label><input id="ft" className="input" inputMode="decimal" value={sumText} onChange={(e) => setSum(e.target.value)} />
          {total.data && total.data.minor > 0n && <p className="small muted">Summe der Einzelpreise: {formatMoney(total.data)}</p>}</div>
        {ledgerOn && (
          <div className="field"><label htmlFor="fa">Im Haushaltsbuch buchen</label>
            <select id="fa" className="input" value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">nicht buchen</option>
              {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select></div>
        )}
        {pantryOn && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={intoPantry} onChange={(e) => setIntoPantry(e.target.checked)} /> Abgehakte Produkte mit Menge in die Vorräte übernehmen</label>}
        <p className="small muted">Nicht abgehakte Einträge bleiben auf der Einkaufsliste.</p>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Abschließen</button>
      </form>
    </Sheet>
  );
}

function ListSheet({ l, onClose, onCreated }: { l?: List; onClose: () => void; onCreated?: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(l?.name ?? '');
  const [shop, setShop] = useState(l?.shop ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try {
      if (l) await app.shopping.updateList(l.id, { name, shop }, l.version);
      else onCreated?.(await app.shopping.createList({ name, shop }));
      refresh(); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={l ? 'Liste bearbeiten' : 'Neue Liste'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="ln">Name</label><input id="ln" className="input" placeholder="z. B. Wocheneinkauf, Drogerie" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="ls">Geschäft (optional)</label><input id="ls" className="input" value={shop} onChange={(e) => setShop(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
        {l && <button type="button" className="btn secondary" style={{ marginTop: 8 }} onClick={async () => { await app.shopping.deleteList(l.id); refresh(); toast('Liste gelöscht (im Papierkorb)'); onClose(); }}>Liste löschen</button>}
      </form>
    </Sheet>
  );
}

function Done() {
  const { app, tick } = useApp();
  const list = useAsync(() => app.shopping.lists('erledigt'), [tick]);
  return (
    <Section>
      {(list.data ?? []).map((l) => (
        <Row key={l.id} title={`${l.name}${l.shop ? ` · ${l.shop}` : ''}`} sub={[fmtDate(l.done_on), `${l.checked} gekauft`, l.tx_id ? 'im Haushaltsbuch' : null].filter(Boolean).join(' · ')}
          right={l.total_minor != null ? <span className="num">{formatMoney(money(BigInt(l.total_minor)))}</span> : undefined} chevron={false} />
      ))}
      {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch keine abgeschlossenen Einkäufe</span>} chevron={false} />}
    </Section>
  );
}
