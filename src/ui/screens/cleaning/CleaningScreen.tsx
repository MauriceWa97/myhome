import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { REPEAT_UNIT_LABEL, type RepeatUnit } from '../../../core/tasks';
import { fmtQty } from '../../../core/quantity';
import { SUPPLY_CATEGORY, type Routine } from '../../../modules/cleaning/cleaning';

type View = 'faellig' | 'raeume' | 'mittel';
const due = (r: Routine) => (r.overdue ? `seit ${-r.dueIn === 1 ? 'gestern' : `${-r.dueIn} Tagen`} fällig` : r.dueIn === 0 ? 'heute' : r.dueIn === 1 ? 'morgen' : `in ${r.dueIn} Tagen`);
const addDays = (d: string, n: number) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)).toISOString().slice(0, 10);

/** Reinigung (Modul 14). */
export function CleaningScreen() {
  const { pop } = useApp();
  const [view, setView] = useState<View>('faellig');
  return (
    <>
      <TopBar title="Putzen" onBack={pop} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Ansicht">
        {([['faellig', 'Fällig'], ['raeume', 'Nach Raum'], ['mittel', 'Putzmittel']] as [View, string][]).map(([k, l]) => (
          <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'faellig' ? <DueList /> : view === 'raeume' ? <ByRoom /> : <Supplies />}
    </>
  );
}

function DoneButton({ r }: { r: Routine }) {
  const { app, refresh, toast } = useApp();
  return (
    <button type="button" className="chip" aria-label={`${r.title} erledigt`} onClick={async () => { await app.cleaning.done(r.id, { date: localToday() }); refresh(); toast('Erledigt, nächster Termin geplant'); }}>Erledigt</button>
  );
}

function DueList() {
  const { app, tick } = useApp();
  const today = localToday();
  const list = useAsync(() => app.cleaning.routines(today), [tick]);
  const week = useAsync(() => app.cleaning.minutes(addDays(today, -6), today), [tick]);
  const [open, setOpen] = useState<Routine | null>(null);
  const [create, setCreate] = useState(false);
  const all = list.data ?? [];
  const now = all.filter((r) => r.dueIn <= 0), soon = all.filter((r) => r.dueIn > 0 && r.dueIn <= 7), later = all.filter((r) => r.dueIn > 7);
  // Kein Knopf im Knopf: Zeile und „Erledigt“ stehen nebeneinander.
  const row = (r: Routine) => (
    <div key={r.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
      <button type="button" style={{ all: 'unset', flex: 1, cursor: 'pointer' }} onClick={() => setOpen(r)}>
        <span style={{ display: 'block' }}>{r.title}</span>
        <span className="small muted" style={{ display: 'block', color: r.overdue ? 'var(--warn)' : undefined }}>{[r.roomName ?? 'ganze Wohnung', due(r), r.minutes ? `${r.minutes} Min.` : null].filter(Boolean).join(' · ')}</span>
      </button>
      {r.dueIn <= 1 && <DoneButton r={r} />}
    </div>
  );
  return (
    <>
      {week.data != null && week.data > 0 && <p className="small muted">Letzte 7 Tage: {week.data} Minuten geputzt.</p>}
      <Section title="Heute & überfällig">{now.map(row)}{list.data && now.length === 0 && <Row title={<span className="muted">Nichts fällig</span>} chevron={false} />}</Section>
      {soon.length > 0 && <Section title="Nächste 7 Tage">{soon.map(row)}</Section>}
      {later.length > 0 && <Section title="Später">{later.map(row)}</Section>}
      <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Putzroutine anlegen</button>
      <p className="footnote">Fällige Routinen stehen auch in „Aufgaben“ und im Kalender. Hakst du sie dort ab, plant MyHome den nächsten Termin.</p>
      {create && <RoutineSheet onClose={() => setCreate(false)} />}
      {open && <RoutineView r={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function ByRoom() {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const rooms = useAsync(() => (app.registry.isEnabled('home.inventory') ? app.inventory.rooms() : Promise.resolve([])), [tick]);
  const list = useAsync(() => app.cleaning.routines(today, { includePaused: true }), [tick]);
  const [roomId, setRoomId] = useState<string | null>(null);
  const sugg = useAsync(() => app.cleaning.suggestions(roomId), [tick, roomId]);
  const [open, setOpen] = useState<Routine | null>(null);
  const [create, setCreate] = useState(false);
  const mine = (list.data ?? []).filter((r) => (r.room_id ?? null) === roomId);
  return (
    <>
      <div className="field"><label htmlFor="croom">Raum</label>
        <select id="croom" className="input" value={roomId ?? ''} onChange={(e) => setRoomId(e.target.value || null)}>
          <option value="">ganze Wohnung</option>
          {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        {rooms.data && rooms.data.length === 0 && <p className="small muted">Räume legst du im Inventar an.</p>}</div>
      <Section>
        {mine.map((r) => <Row key={r.id} title={r.title} sub={[r.rhythm, r.active ? `nächstes Mal ${fmtDate(r.next_due)}` : 'pausiert'].join(' · ')} onClick={() => setOpen(r)} />)}
        {list.data && mine.length === 0 && <Row title={<span className="muted">Noch keine Routinen</span>} chevron={false} />}
      </Section>
      {(sugg.data ?? []).length > 0 && (
        <Section title="Vorschläge">
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {sugg.data!.map((s) => (
              <button key={s.title} type="button" className="chip" onClick={async () => { await app.cleaning.create({ roomId, title: s.title, every: s.every, unit: s.unit, firstDue: today, minutes: s.minutes }); refresh(); toast(`„${s.title}“ angelegt`); }}>+ {s.title}</button>
            ))}
          </div>
        </Section>
      )}
      <button className="btn secondary" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Eigene Routine</button>
      {create && <RoutineSheet roomId={roomId} onClose={() => setCreate(false)} />}
      {open && <RoutineView r={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function RoutineView({ r, onClose }: { r: Routine; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const hist = useAsync(() => app.cleaning.history(r.id), [tick, r.id]);
  const [edit, setEdit] = useState(false);
  return (
    <Sheet label={r.title} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{r.title}</h2>
      <p className="small muted">{[r.roomName ?? 'ganze Wohnung', r.rhythm, r.active ? `nächstes Mal ${fmtDate(r.next_due)}` : 'pausiert', r.minutes ? `ca. ${r.minutes} Min.` : null].filter(Boolean).join(' · ')}</p>
      {r.supplies && <p className="small">Mittel: {r.supplies}</p>}
      {r.instructions && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{r.instructions}</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {r.active ? <button type="button" className="btn" style={{ width: 'auto' }} onClick={async () => { await app.cleaning.done(r.id, { date: today }); refresh(); toast('Erledigt, nächster Termin geplant'); onClose(); }}>Erledigt</button> : null}
        <button type="button" className="chip" onClick={() => setEdit(true)}>Bearbeiten</button>
        {r.active
          ? <button type="button" className="chip" onClick={async () => { await app.cleaning.pause(r.id); refresh(); toast('Pausiert'); onClose(); }}>Pausieren</button>
          : <button type="button" className="chip" onClick={async () => { await app.cleaning.resume(r.id, today); refresh(); toast('Wieder aktiv'); onClose(); }}>Fortsetzen</button>}
        <button type="button" className="chip" onClick={async () => { await app.cleaning.delete(r.id); refresh(); toast('Gelöscht (im Papierkorb)'); onClose(); }}>Löschen</button>
      </div>
      <Section title="Zuletzt erledigt">
        {(hist.data ?? []).map((h) => <Row key={h.id} title={fmtDate(h.date)} sub={[h.minutes ? `${h.minutes} Min.` : null, h.note].filter(Boolean).join(' · ') || undefined} chevron={false} />)}
        {hist.data && hist.data.length === 0 && <Row title={<span className="muted">Noch nie</span>} chevron={false} />}
      </Section>
      {edit && <RoutineSheet r={r} onClose={() => setEdit(false)} />}
    </Sheet>
  );
}

function RoutineSheet({ r, roomId, onClose }: { r?: Routine; roomId?: string | null; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const rooms = useAsync(() => (app.registry.isEnabled('home.inventory') ? app.inventory.rooms() : Promise.resolve([])), [tick]);
  const [title, setTitle] = useState(r?.title ?? '');
  const [room, setRoom] = useState(r?.room_id ?? roomId ?? '');
  const [every, setEvery] = useState(String(r?.every ?? 1));
  const [unit, setUnit] = useState<RepeatUnit>(r?.unit ?? 'wochen');
  const [basis, setBasis] = useState<'erledigt' | 'faellig'>(r?.basis ?? 'erledigt');
  const [first, setFirst] = useState(r?.next_due ?? localToday());
  const [minutes, setMinutes] = useState(r?.minutes != null ? String(r.minutes) : '');
  const [supplies, setSupplies] = useState(r?.supplies ?? '');
  const [instructions, setInstructions] = useState(r?.instructions ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try {
      if (!/^\d+$/.test(every.trim())) throw new Error('Abstand bitte als ganze Zahl');
      if (minutes.trim() && !/^\d+$/.test(minutes.trim())) throw new Error('Dauer bitte in ganzen Minuten');
      const i = { roomId: room || null, title, every: Number(every), unit, basis, firstDue: first, minutes: minutes.trim() ? Number(minutes) : null, supplies, instructions };
      if (r) await app.cleaning.update(r.id, i, r.version); else await app.cleaning.create(i);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={r ? 'Putzroutine bearbeiten' : 'Putzroutine anlegen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="ct">Was?</label><input id="ct" className="input" placeholder="z. B. Bad putzen" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="field"><label htmlFor="cr">Raum</label>
          <select id="cr" className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">ganze Wohnung</option>
            {(rooms.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select></div>
        <div className="row" style={{ gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ce">Alle</label><input id="ce" className="input" inputMode="numeric" value={every} onChange={(e) => setEvery(e.target.value)} /></div>
          <div className="field" style={{ flex: 2 }}><label htmlFor="cu">Einheit</label>
            <select id="cu" className="input" value={unit} onChange={(e) => setUnit(e.target.value as RepeatUnit)}>{(Object.keys(REPEAT_UNIT_LABEL) as RepeatUnit[]).map((u) => <option key={u} value={u}>{REPEAT_UNIT_LABEL[u][1]}</option>)}</select></div>
        </div>
        <div className="field"><label htmlFor="cb">Nächster Termin ab</label>
          <select id="cb" className="input" value={basis} onChange={(e) => setBasis(e.target.value as 'erledigt' | 'faellig')}><option value="erledigt">dem Tag, an dem ich es erledige</option><option value="faellig">festem Rhythmus</option></select></div>
        <div className="field"><label htmlFor="cf">{r ? 'Nächstes Mal' : 'Erstes Mal'}</label><input id="cf" className="input" type="date" value={first} onChange={(e) => setFirst(e.target.value)} /></div>
        <div className="field"><label htmlFor="cm">Dauer (Minuten)</label><input id="cm" className="input" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></div>
        <div className="field"><label htmlFor="cs">Putzmittel</label><input id="cs" className="input" placeholder="z. B. Badreiniger, Mikrofasertuch" value={supplies} onChange={(e) => setSupplies(e.target.value)} /></div>
        <div className="field"><label htmlFor="ci">Hinweise</label><textarea id="ci" className="input" rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function Supplies() {
  const { app, tick, push } = useApp();
  const list = useAsync(() => app.cleaning.supplies(), [tick]);
  if (!app.registry.isEnabled('household.pantry')) return <p className="muted">Putzmittel verwaltest du über das Modul „Vorräte“.</p>;
  return (
    <>
      <Section>
        {(list.data ?? []).map((p) => (
          <Row key={p.id} title={p.name} sub={`${fmtQty(p.total)} ${p.unit}${p.min_qty ? ` von mind. ${fmtQty(p.min_qty)}` : ''}`} right={p.belowMin ? <span className="badge warn">nachkaufen</span> : undefined} chevron={false} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch keine Putzmittel</span>} chevron={false} />}
      </Section>
      <p className="footnote">Putzmittel sind Produkte in den Vorräten mit der Kategorie „{SUPPLY_CATEGORY}“. Mit Mindestbestand erscheinen sie als Vorschlag auf der Einkaufsliste.</p>
      <button className="btn secondary" onClick={() => push({ kind: 'module', id: 'household.pantry' })}>Zu den Vorräten</button>
    </>
  );
}
