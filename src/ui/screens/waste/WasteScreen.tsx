import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { WASTE_COLORS, type Pickup, type WasteType } from '../../../modules/waste/waste';
import { pickFile, saveFile } from '../../../platform/files';

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const wd = (d: string) => WD[new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay()];
const plus = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const Dot = ({ color }: { color: string }) => <i aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, display: 'inline-block', marginRight: 8, background: WASTE_COLORS[color]?.css ?? '#8e8e93' }} />;

/** Abfallkalender (Modul 19). */
export function WasteScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const [weeks, setWeeks] = useState(4);
  const types = useAsync(() => app.waste.types(), [tick]);
  const list = useAsync(() => app.waste.pickups(today, plus(weeks * 7)), [tick, weeks]);
  const [sheet, setSheet] = useState<{ kind: 'type'; t?: WasteType } | { kind: 'pickup'; p: Pickup } | { kind: 'add' } | { kind: 'import' } | { kind: 'export' } | null>(null);
  const byDate = new Map<string, Pickup[]>();
  for (const p of list.data ?? []) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p]);
  const hasTypes = (types.data?.length ?? 0) > 0;

  return (
    <>
      <TopBar title="Abfallkalender" onBack={pop} />
      {types.data && !hasTypes && <p className="muted">Lege deine Tonnen mit Rhythmus an (z. B. Restmüll alle 2 Wochen) oder importiere den Abfuhrkalender deiner Kommune als .ics-Datei. Die Datei wird nur auf dem iPhone gelesen.</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={() => setSheet({ kind: 'type' })}>Abfallart anlegen</button>
        <button type="button" className="chip" onClick={() => setSheet({ kind: 'import' })}>Kalender der Kommune importieren</button>
        {hasTypes && <button type="button" className="chip" onClick={() => setSheet({ kind: 'add' })}>Einzeltermin</button>}
      </div>
      {hasTypes && (
        <Section title={`Nächste ${weeks} Wochen`} footer="Termin antippen, wenn er ausfällt oder verschoben wird (z. B. Feiertag).">
          {byDate.size === 0 && <Row title={<span className="muted">Keine Abfuhr geplant</span>} chevron={false} />}
          {[...byDate.entries()].map(([d, ps]) => ps.map((p, i) => (
            <Row key={p.typeId + d} title={<><Dot color={p.color} />{p.typeName}</>}
              sub={i === 0 ? `${wd(d)}, ${fmtDate(d)}${d === today ? ' · heute' : d === plus(1) ? ' · morgen' : ''}${p.note ? ` · ${p.note}` : ''}` : p.note ?? undefined}
              right={p.origin === 'import' ? <span className="badge">Kommune</span> : p.origin === 'manuell' ? <span className="badge">einzeln</span> : undefined}
              onClick={() => setSheet({ kind: 'pickup', p })} />
          )))}
          {weeks < 26 && <div className="row"><button type="button" className="chip" onClick={() => setWeeks(26)}>Ein halbes Jahr anzeigen</button></div>}
        </Section>
      )}
      {hasTypes && (
        <Section title="Abfallarten">
          {types.data!.map((t) => <Row key={t.id} title={<><Dot color={t.color} />{t.name}</>} sub={[t.rule_weeks ? `${t.rule_weeks === 1 ? 'wöchentlich' : `alle ${t.rule_weeks} Wochen`} ab ${fmtDate(t.rule_start)}` : 'nur Einzeltermine/Import', t.remind ? 'Erinnerung am Vortag' : null].filter(Boolean).join(' · ')} onClick={() => setSheet({ kind: 'type', t })} />)}
        </Section>
      )}
      {hasTypes && <button className="btn secondary" onClick={() => setSheet({ kind: 'export' })}>Abfuhrtermine in den iPhone-Kalender</button>}
      {sheet?.kind === 'type' && <TypeSheet t={sheet.t} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'pickup' && <PickupSheet p={sheet.p} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'add' && <AddSheet types={types.data ?? []} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'import' && <ImportSheet types={types.data ?? []} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'export' && <ExportSheet onClose={() => setSheet(null)} />}
    </>
  );
}

function TypeSheet({ t, onClose }: { t?: WasteType; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(t?.name ?? '');
  const [color, setColor] = useState(t?.color ?? 'grau');
  const [ruleOn, setRuleOn] = useState(t ? !!t.rule_weeks : true);
  const [start, setStart] = useState(t?.rule_start ?? localToday());
  const [weeks, setWeeks] = useState(String(t?.rule_weeks ?? 2));
  const [until, setUntil] = useState(t?.rule_until ?? '');
  const [remind, setRemind] = useState(t ? !!t.remind : true);
  const [notes, setNotes] = useState(t?.notes ?? '');
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  async function save() {
    const input = { name, color, ruleStart: ruleOn ? start : null, ruleWeeks: ruleOn ? Number(weeks) : null, ruleUntil: ruleOn ? until || null : null, remind, notes };
    try {
      if (t) await app.waste.updateType(t.id, input, t.version); else await app.waste.createType(input);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={t ? 'Abfallart bearbeiten' : 'Neue Abfallart'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="wn">Name</label><input id="wn" className="input" placeholder="z. B. Restmüll" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="wc">Farbe</label>
          <select id="wc" className="input" value={color} onChange={(e) => setColor(e.target.value)}>{Object.entries(WASTE_COLORS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={ruleOn} onChange={(e) => setRuleOn(e.target.checked)} /> Fester Rhythmus</label>
        {ruleOn && (
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="ws">Erster Abfuhrtag</label><input id="ws" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="ww">Alle … Wochen</label><input id="ww" className="input" inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value)} /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="wu">bis</label><input id="wu" className="input" type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></div>
          </div>
        )}
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={remind} onChange={(e) => setRemind(e.target.checked)} /> Am Vortag erinnern</label>
        <div className="field"><label htmlFor="wo">Notiz</label><input id="wo" className="input" placeholder="z. B. Tonne steht im Hof" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim()}>Speichern</button>
        {t && !confirm && <button type="button" className="btn danger" onClick={() => setConfirm(true)}><Icon name="trash" size={18} /> Löschen</button>}
        {t && confirm && <button type="button" className="btn danger" onClick={async () => { await app.waste.deleteType(t.id); refresh(); toast('In den Papierkorb verschoben'); onClose(); }}>Mit allen Terminen in den Papierkorb</button>}
      </form>
    </Sheet>
  );
}

function PickupSheet({ p, onClose }: { p: Pickup; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [date, setDate] = useState(p.date);
  const act = async (f: () => Promise<void>, msg: string) => { try { await f(); refresh(); toast(msg); onClose(); } catch (e) { toast((e as Error).message); } };
  return (
    <Sheet label={`${p.typeName}, ${fmtDate(p.date)}`} onClose={onClose}>
      <p className="small muted">{p.origin === 'regel' ? 'Aus dem festen Rhythmus.' : p.origin === 'import' ? 'Aus dem Kalender der Kommune.' : 'Einzeltermin.'}</p>
      <div className="field"><label htmlFor="pm">Verschieben auf</label><input id="pm" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <button className="btn" disabled={date === p.date} onClick={() => act(() => app.waste.move(p, date), 'Termin verschoben')}>Verschieben</button>
      <button className="btn danger" onClick={() => act(() => app.waste.cancel(p), 'Termin entfällt')}>Termin entfällt</button>
    </Sheet>
  );
}

function AddSheet({ types, onClose }: { types: WasteType[]; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [typeId, setTypeId] = useState(types[0]?.id ?? '');
  const [date, setDate] = useState(localToday());
  const [note, setNote] = useState('');
  return (
    <Sheet label="Einzeltermin" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); try { await app.waste.addPickup(typeId, date, note); refresh(); toast('Termin hinzugefügt'); onClose(); } catch (er) { toast((er as Error).message); } }}>
        <div className="field"><label htmlFor="at">Abfallart</label><select id="at" className="input" value={typeId} onChange={(e) => setTypeId(e.target.value)}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
        <div className="field"><label htmlFor="ad">Datum</label><input id="ad" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="an">Notiz</label><input id="an" className="input" placeholder="z. B. Sperrmüll angemeldet" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <button className="btn">Hinzufügen</button>
      </form>
    </Sheet>
  );
}

function ImportSheet({ types, onClose }: { types: WasteType[]; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [map, setMap] = useState<Record<string, string>>({});
  const preview = text ? app.waste.previewImport(text, today) : null;
  async function pick() {
    const f = await pickFile('.ics,text/calendar');
    if (!f) return;
    if (f.size > 2_000_000) { toast('Datei ist zu groß (max. 2 MB)'); return; }
    const t = await f.text();
    const p = app.waste.previewImport(t, today);
    if (!p.events.length) { toast('Keine künftigen Termine in der Datei gefunden'); return; }
    setText(t); setFileName(f.name);
    setMap(Object.fromEntries(p.groups.map((g) => [g.summary, types.find((x) => x.name.toLowerCase() === g.guess.name.toLowerCase())?.id ?? `neu:${g.guess.name}|${g.guess.color}`])));
  }
  async function run() {
    if (!text || !preview) return;
    const mapping = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v === 'skip' ? null : v.startsWith('neu:') ? { name: v.slice(4).split('|')[0]!, color: v.split('|')[1]! } : v]));
    try {
      const r = await app.waste.importIcs(text, mapping, today);
      refresh(); toast(`${r.imported} Termine übernommen${r.removed ? `, ${r.removed} alte ersetzt` : ''}`); onClose();
    } catch (e) { toast((e as Error).message); }
  }
  return (
    <Sheet label="Kalender der Kommune importieren" onClose={onClose}>
      {!preview && (
        <>
          <p className="small">Lade auf der Seite deiner Kommune oder deines Entsorgers den Abfuhrkalender als <b>.ics</b>-Datei herunter (Download in „Dateien“), dann hier auswählen. Die Datei wird nur auf dem iPhone gelesen; MyHome ruft keine Webseite ab.</p>
          <button className="btn" onClick={() => void pick()}>Datei wählen</button>
        </>
      )}
      {preview && (
        <>
          <p className="small">{fileName}: {preview.events.length} künftige Termine. Zuordnung prüfen:</p>
          {preview.groups.map((g) => (
            <div className="field" key={g.summary}>
              <label htmlFor={`m-${g.summary}`}>„{g.summary}“ ({g.count}×, ab {fmtDate(g.first)})</label>
              <select id={`m-${g.summary}`} className="input" value={map[g.summary]} onChange={(e) => setMap({ ...map, [g.summary]: e.target.value })}>
                {!types.some((x) => x.name.toLowerCase() === g.guess.name.toLowerCase()) && <option value={`neu:${g.guess.name}|${g.guess.color}`}>Neu: {g.guess.name}</option>}
                {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                <option value="skip">Nicht übernehmen</option>
              </select>
            </div>
          ))}
          <p className="small muted">Früher importierte künftige Termine werden ersetzt. Feste Rhythmen bleiben bestehen; bei doppelten Terminen am selben Tag zählt einer.</p>
          <button className="btn" onClick={() => void run()}>Übernehmen</button>
        </>
      )}
    </Sheet>
  );
}

function ExportSheet({ onClose }: { onClose: () => void }) {
  const { app, toast } = useApp();
  const today = localToday();
  const data = useAsync(() => app.waste.pickupsIcs(today, plus(366)), []);
  async function run() {
    if (!data.data) return;
    const r = await saveFile(new TextEncoder().encode(data.data.ics), `myhome-abfuhr-${today}.ics`, 'text/calendar');
    if (r !== 'abgebrochen') toast(r === 'geteilt' ? 'Kalenderdatei geteilt' : 'Kalenderdatei gespeichert');
  }
  return (
    <Sheet label="Abfuhrtermine in den Kalender" onClose={onClose}>
      <p className="small">{data.data?.count ?? 0} Termine der nächsten 12 Monate, mit Erinnerung am Vorabend um 19 Uhr (bei Arten mit Erinnerung). Erneut exportieren aktualisiert die Einträge.</p>
      <button className="btn" disabled={!data.data?.count} onClick={() => void run()}>Kalenderdatei erstellen</button>
    </Sheet>
  );
}
