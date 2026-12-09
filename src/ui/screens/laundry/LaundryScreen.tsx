import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { fmtQty } from '../../../core/quantity';
import { DETERGENT_CATEGORY, DRYING_LABEL, type Program, type Run } from '../../../modules/laundry/laundry';

type View = 'waschen' | 'programme' | 'mittel';
const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const washes = (n: number) => `${n} ${n === 1 ? 'Wäsche' : 'Wäschen'}`;
const monthStart = (d: string) => `${d.slice(0, 8)}01`;

/** Wäsche (Modul 15). */
export function LaundryScreen() {
  const { pop } = useApp();
  const [view, setView] = useState<View>('waschen');
  return (
    <>
      <TopBar title="Wäsche" onBack={pop} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Ansicht">
        {([['waschen', 'Waschen'], ['programme', 'Programme'], ['mittel', 'Waschmittel']] as [View, string][]).map(([k, l]) => (
          <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'waschen' ? <Washing /> : view === 'programme' ? <Programs /> : <Supplies />}
    </>
  );
}

export function runState(r: Run, now = new Date()): string {
  if (r.status === 'trocknet') return `trocknet (${DRYING_LABEL[r.drying ?? 'leine']})`;
  if (r.status === 'erledigt') return r.done_on ? `erledigt ${fmtDate(r.done_on)}` : 'erledigt';
  if (!r.ends_at) return `läuft seit ${hhmm(r.started_at)}`;
  return new Date(r.ends_at) > now ? `läuft, fertig ca. ${hhmm(r.ends_at)}` : `fertig seit ${hhmm(r.ends_at)}, bitte ausräumen`;
}

function RunActions({ r }: { r: Run }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  if (r.status === 'laeuft') return (
    <div className="row" style={{ gap: 6 }}>
      <button type="button" className="chip" aria-label={`${r.title} aufhängen`} onClick={async () => { await app.laundry.unload(r.id, 'leine', today); refresh(); toast('Hängt zum Trocknen'); }}>Aufhängen</button>
      <button type="button" className="chip" aria-label={`${r.title} in den Trockner`} onClick={async () => { await app.laundry.unload(r.id, 'trockner', today); refresh(); toast('Im Trockner'); }}>Trockner</button>
    </div>
  );
  if (r.status === 'trocknet') return <button type="button" className="chip" aria-label={`${r.title} weggeräumt`} onClick={async () => { await app.laundry.finish(r.id, today); refresh(); toast('Weggeräumt'); }}>Weggeräumt</button>;
  return null;
}

function Washing() {
  const { app, tick, refresh, toast } = useApp();
  const open = useAsync(() => app.laundry.open(), [tick]);
  const progs = useAsync(() => app.laundry.programs(), [tick]);
  const recent = useAsync(() => app.laundry.runs({ limit: 10 }), [tick]);
  const [start, setStart] = useState<Program | 'frei' | null>(null);
  const [view, setView] = useState<Run | null>(null);
  const done = (recent.data ?? []).filter((r) => r.status === 'erledigt');
  return (
    <>
      <Section title="Gerade dran">
        {(open.data ?? []).map((r) => (
          <div key={r.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
            <button type="button" style={{ all: 'unset', flex: 1, cursor: 'pointer' }} onClick={() => setView(r)}>
              <span style={{ display: 'block' }}>{r.title}{r.load ? ` · ${r.load}` : ''}</span>
              <span className="small muted" style={{ display: 'block' }} data-testid="waschgang-status">{runState(r)}</span>
            </button>
            <RunActions r={r} />
          </div>
        ))}
        {open.data && open.data.length === 0 && <Row title={<span className="muted">Keine Wäsche in Arbeit</span>} chevron={false} />}
      </Section>
      <Section title="Waschgang starten">
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {(progs.data ?? []).map((p) => <button key={p.id} type="button" className="chip" onClick={() => setStart(p)}>{p.favorite ? '★ ' : ''}{p.name}</button>)}
          <button type="button" className="chip" onClick={() => setStart('frei')}>Ohne Programm</button>
        </div>
        {progs.data && progs.data.length === 0 && (
          <button type="button" className="btn secondary" onClick={async () => { const n = await app.laundry.seedDefaults(); refresh(); toast(`${n} Programme angelegt`); }}>Übliche Programme anlegen</button>
        )}
      </Section>
      {done.length > 0 && (
        <Section title="Zuletzt gewaschen">
          {done.map((r) => <Row key={r.id} title={r.title} sub={[fmtDate(r.date), r.load, r.drying ? DRYING_LABEL[r.drying] : null].filter(Boolean).join(' · ')} onClick={() => setView(r)} />)}
        </Section>
      )}
      {start && <StartSheet program={start === 'frei' ? null : start} onClose={() => setStart(null)} />}
      {view && <RunView r={view} onClose={() => setView(null)} />}
    </>
  );
}

function StartSheet({ program, onClose }: { program: Program | null; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState('');
  const [load, setLoad] = useState('');
  const [book, setBook] = useState(true);
  const [err, setErr] = useState('');
  const supplies = [program?.detergent, program?.softener].filter((s) => !!s);
  async function go() {
    try {
      const id = await app.laundry.start({ programId: program?.id ?? null, title: program ? null : title, load, startedAt: new Date(), date: localToday(), skipDetergent: !book });
      const r = await app.laundry.run(id);
      refresh();
      toast(r.missing ? `Gestartet. Im Vorrat fehlte: ${r.missing}` : 'Waschgang gestartet');
      onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Waschgang starten" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <h2 style={{ margin: 0 }}>{program?.name ?? 'Waschgang ohne Programm'}</h2>
        {program && <p className="small muted">{[program.summary, program.notes].filter(Boolean).join(' · ')}</p>}
        {!program && <div className="field"><label htmlFor="lt">Was wird gewaschen?</label><input id="lt" className="input" placeholder="z. B. Sportsachen 30 °C" value={title} onChange={(e) => setTitle(e.target.value)} /></div>}
        <div className="field"><label htmlFor="ll">Wäsche (optional)</label><input id="ll" className="input" placeholder="z. B. Handtücher, Bettwäsche" value={load} onChange={(e) => setLoad(e.target.value)} /></div>
        {supplies.length > 0 && (
          <label className="row" style={{ gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={book} onChange={(e) => setBook(e.target.checked)} />
            <span>Aus dem Vorrat abbuchen: {supplies.map((s) => `${fmtQty(s!.dose)} ${s!.unit} ${s!.name}`).join(', ')}</span>
          </label>
        )}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Starten</button>
      </form>
    </Sheet>
  );
}

function RunView({ r, onClose }: { r: Run; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [load, setLoad] = useState(r.load ?? '');
  const [note, setNote] = useState(r.note ?? '');
  return (
    <Sheet label={r.title} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{r.title}</h2>
      <p className="small muted">{fmtDate(r.date)} · gestartet {hhmm(r.started_at)} · {runState(r)}</p>
      {r.detergent && <p className="small">Abgebucht: {r.detergent}</p>}
      {r.missing && <p className="small" style={{ color: 'var(--warn)' }}>Im Vorrat fehlte: {r.missing}</p>}
      <form onSubmit={async (e) => { e.preventDefault(); await app.laundry.updateRun(r.id, { load, note }, r.version); refresh(); toast('Gespeichert'); onClose(); }}>
        <div className="field"><label htmlFor="rl">Wäsche</label><input id="rl" className="input" value={load} onChange={(e) => setLoad(e.target.value)} /></div>
        <div className="field"><label htmlFor="rn">Notiz</label><textarea id="rn" className="input" rows={2} placeholder="z. B. Flecken nicht rausgegangen" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <button className="btn">Speichern</button>
      </form>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        {r.status === 'laeuft' && <button type="button" className="chip" onClick={async () => { await app.laundry.unload(r.id, 'keins', localToday()); refresh(); toast('Erledigt'); onClose(); }}>Fertig, muss nicht trocknen</button>}
        <button type="button" className="chip" onClick={async () => { await app.laundry.deleteRun(r.id); refresh(); toast('Gelöscht (im Papierkorb)'); onClose(); }}>Löschen</button>
      </div>
      <p className="footnote">Löschen bucht kein Waschmittel zurück. Korrigiere den Bestand bei Bedarf in den Vorräten.</p>
    </Sheet>
  );
}

function Programs() {
  const { app, tick, refresh, toast } = useApp();
  const list = useAsync(() => app.laundry.programs(), [tick]);
  const [edit, setEdit] = useState<Program | 'neu' | null>(null);
  return (
    <>
      <Section>
        {(list.data ?? []).map((p) => (
          <Row key={p.id} title={`${p.favorite ? '★ ' : ''}${p.name}`}
            sub={[p.summary, p.detergent ? `${fmtQty(p.detergent.dose)} ${p.detergent.unit} ${p.detergent.name}, reicht für ${washes(p.detergent.runsLeft)}` : null, p.runs ? `${p.runs}× gewaschen` : null].filter(Boolean).join(' · ') || undefined}
            right={p.detergent?.belowMin || (p.detergent && p.detergent.runsLeft < 3) ? <span className="badge warn">Waschmittel knapp</span> : undefined}
            onClick={() => setEdit(p)} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch keine Programme</span>} chevron={false} />}
      </Section>
      {list.data && list.data.length === 0 && <button type="button" className="btn secondary" onClick={async () => { const n = await app.laundry.seedDefaults(); refresh(); toast(`${n} Programme angelegt`); }}>Übliche Programme anlegen</button>}
      <button className="btn" onClick={() => setEdit('neu')}><Icon name="plus" size={18} /> Programm anlegen</button>
      <p className="footnote">Temperatur und Dauer stehen auf deiner Maschine bzw. in ihrer Anleitung. Die Werte hier dienen nur der Planung.</p>
      {edit && <ProgramSheet p={edit === 'neu' ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function ProgramSheet({ p, onClose }: { p?: Program; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const supplies = useAsync(() => app.laundry.supplies(), [tick]);
  const [name, setName] = useState(p?.name ?? '');
  const [temp, setTemp] = useState(p?.temperature != null ? String(p.temperature) : '');
  const [spin, setSpin] = useState(p?.spin != null ? String(p.spin) : '');
  const [minutes, setMinutes] = useState(p?.minutes != null ? String(p.minutes) : '');
  const [det, setDet] = useState(p?.detergent_id ?? '');
  const [dose, setDose] = useState(p?.dose ? fmtQty(p.dose) : '');
  const [soft, setSoft] = useState(p?.softener_id ?? '');
  const [softDose, setSoftDose] = useState(p?.softener_dose ? fmtQty(p.softener_dose) : '');
  const [notes, setNotes] = useState(p?.notes ?? '');
  const [err, setErr] = useState('');
  const pantryOn = app.registry.isEnabled('household.pantry');
  const unitOf = (id: string) => (supplies.data ?? []).find((s) => s.id === id)?.unit ?? '';
  const num = (v: string, what: string) => { if (!v.trim()) return null; if (!/^\d+$/.test(v.trim())) throw new Error(`${what} bitte als ganze Zahl`); return Number(v); };
  async function save() {
    try {
      const i = { name, temperature: num(temp, 'Temperatur'), spin: num(spin, 'Schleudern'), minutes: num(minutes, 'Dauer'), detergentId: det || null, dose, softenerId: soft || null, softenerDose: softDose, notes };
      if (p) await app.laundry.updateProgram(p.id, i, p.version); else await app.laundry.createProgram(i);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  const supplySelect = (id: string, value: string, set: (v: string) => void, label: string) => (
    <div className="field" style={{ flex: 2 }}><label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={value} onChange={(e) => set(e.target.value)}>
        <option value="">keins</option>
        {(supplies.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></div>
  );
  return (
    <Sheet label={p ? 'Programm bearbeiten' : 'Programm anlegen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="pn">Name</label><input id="pn" className="input" placeholder="z. B. Buntwäsche" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="row" style={{ gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="pt">°C</label><input id="pt" className="input" inputMode="numeric" value={temp} onChange={(e) => setTemp(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ps">U/min</label><input id="ps" className="input" inputMode="numeric" value={spin} onChange={(e) => setSpin(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="pm">Minuten</label><input id="pm" className="input" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></div>
        </div>
        {pantryOn ? (
          <>
            <div className="row" style={{ gap: 8 }}>
              {supplySelect('pd', det, setDet, 'Waschmittel')}
              <div className="field" style={{ flex: 1 }}><label htmlFor="pdd">Menge {unitOf(det)}</label><input id="pdd" className="input" inputMode="decimal" value={dose} onChange={(e) => setDose(e.target.value)} disabled={!det} /></div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {supplySelect('pw', soft, setSoft, 'Weichspüler')}
              <div className="field" style={{ flex: 1 }}><label htmlFor="pwd">Menge {unitOf(soft)}</label><input id="pwd" className="input" inputMode="decimal" value={softDose} onChange={(e) => setSoftDose(e.target.value)} disabled={!soft} /></div>
            </div>
            {supplies.data && supplies.data.length === 0 && <p className="small muted">Lege Waschmittel in den Vorräten mit der Kategorie „{DETERGENT_CATEGORY}“ an.</p>}
          </>
        ) : <p className="small muted">Mit dem Modul „Vorräte“ wird Waschmittel je Waschgang abgebucht.</p>}
        <div className="field"><label htmlFor="pno">Hinweise</label><textarea id="pno" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
      {p && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <button type="button" className="chip" onClick={async () => { await app.laundry.setFavorite(p.id, !p.favorite); refresh(); onClose(); }}>{p.favorite ? 'Kein Favorit mehr' : 'Als Favorit'}</button>
          <button type="button" className="chip" onClick={async () => { await app.laundry.deleteProgram(p.id); refresh(); toast('Gelöscht (im Papierkorb)'); onClose(); }}>Löschen</button>
        </div>
      )}
    </Sheet>
  );
}

function Supplies() {
  const { app, tick, push } = useApp();
  const today = localToday();
  const list = useAsync(() => app.laundry.supplies(), [tick]);
  const progs = useAsync(() => app.laundry.programs(), [tick]);
  const stats = useAsync(() => app.laundry.stats(monthStart(today), today), [tick]);
  if (!app.registry.isEnabled('household.pantry')) return <p className="muted">Waschmittel verwaltest du über das Modul „Vorräte“.</p>;
  const reach = (id: string) => Math.min(...(progs.data ?? []).flatMap((p) => [p.detergent, p.softener]).filter((s) => s?.id === id).map((s) => s!.runsLeft));
  return (
    <>
      <Section>
        {(list.data ?? []).map((p) => {
          const n = reach(p.id);
          return <Row key={p.id} title={p.name} sub={[`${fmtQty(p.total)} ${p.unit}`, Number.isFinite(n) ? `reicht für ca. ${washes(n)}` : null].filter(Boolean).join(' · ')} right={p.belowMin ? <span className="badge warn">nachkaufen</span> : undefined} chevron={false} />;
        })}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch kein Waschmittel</span>} chevron={false} />}
      </Section>
      {stats.data && stats.data.runs > 0 && (
        <Section title="Dieser Monat">
          <Row title={`${stats.data.runs} ${stats.data.runs === 1 ? 'Waschgang' : 'Waschgänge'}`} sub={stats.data.byProgram.map((b) => `${b.n}× ${b.title}`).join(', ')} chevron={false} />
          {stats.data.used.map((u) => <Row key={u.name} title={u.name} sub={`${fmtQty(u.quantity)} ${u.unit} verbraucht`} chevron={false} />)}
        </Section>
      )}
      <p className="footnote">Waschmittel und Weichspüler sind Produkte in den Vorräten mit der Kategorie „{DETERGENT_CATEGORY}“. Mit Mindestbestand erscheinen sie als Vorschlag auf der Einkaufsliste.</p>
      <button className="btn secondary" onClick={() => push({ kind: 'module', id: 'household.pantry' })}>Zu den Vorräten</button>
    </>
  );
}
