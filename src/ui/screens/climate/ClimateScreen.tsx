import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { EnergyBody } from '../energy/EnergyScreen';
import { Climate, localStamp, targetAt, type Period, type RoomClimate, type Schedule } from '../../../modules/climate/climate';

type View = 'klima' | 'plaene' | 'zaehler';
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const fmtT = (t: string | null) => (t == null ? null : `${t.replace('.', ',')} °C`);
const when = (at: string) => `${fmtDate(at.slice(0, 10))}, ${at.slice(11, 16)} Uhr`;
const MOULD_LABEL = { niedrig: 'niedrig', erhöht: 'erhöht', hoch: 'hoch' } as const;
const HUM_LABEL = { trocken: 'zu trocken', gut: 'gut', feucht: 'etwas feucht', 'zu-feucht': 'zu feucht' } as const;

/** Heizung & Raumklima (Modul 21). */
export function ClimateScreen() {
  const { pop } = useApp();
  const [view, setView] = useState<View>('klima');
  return (
    <>
      <TopBar title="Heizung & Raumklima" onBack={pop} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Ansicht">
        {([['klima', 'Raumklima'], ['plaene', 'Heizpläne'], ['zaehler', 'Zähler & Kosten']] as [View, string][]).map(([k, l]) => (
          <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'klima' ? <RoomsView /> : view === 'plaene' ? <Plans /> : <EnergyBody moduleId="energy.climate" />}
    </>
  );
}

function badge(r: RoomClimate) {
  const a = r.assessment;
  if (!a) return r.latest && !r.current && r.roomId ? <span className="badge">veraltet</span> : undefined;
  if (a.mould === 'hoch') return <span className="badge crit">Schimmelrisiko</span>;
  if (a.ventilate === 'ja') return <span className="badge warn">lüften</span>;
  return <span className="badge ok">gut</span>;
}

function useRooms() {
  const { app, tick } = useApp();
  return useAsync(() => (app.registry.isEnabled('home.inventory') ? app.inventory.rooms() : Promise.resolve([])), [tick]);
}

function RoomsView() {
  const { app, tick } = useApp();
  const ov = useAsync(() => app.climate.overview(new Date()), [tick]);
  const [add, setAdd] = useState<string | null | undefined>(undefined);
  const [open, setOpen] = useState<RoomClimate | null>(null);
  const list = ov.data ?? [];
  const outside = list[0];
  const rooms = list.slice(1);
  return (
    <>
      <Section title="Außen">
        <Row title={outside?.latest ? [fmtT(outside.latest.temperature), outside.latest.humidity != null ? `${outside.latest.humidity} %` : null].filter(Boolean).join(' · ') : <span className="muted">Noch kein Außenwert</span>}
          sub={outside?.latest ? `${when(outside.latest.measured_at)}${outside.current ? '' : ' · älter als 3 Stunden, für die Lüftungsempfehlung bitte neu erfassen'}` : 'Für Lüftungsempfehlung und Schimmelrisiko (Wetter-App oder Thermometer)'}
          onClick={() => setAdd(null)} />
      </Section>
      <Section title="Räume">
        {rooms.map((r) => (
          <Row key={r.roomId} title={r.roomName}
            sub={[r.latest ? [fmtT(r.latest.temperature), r.latest.humidity != null ? `${r.latest.humidity} %` : null, r.latest.co2 != null ? `${r.latest.co2} ppm` : null].filter(Boolean).join(' · ') : 'noch kein Wert', r.target ? `Soll ${fmtT(r.target.temp)}` : null].filter(Boolean).join(' · ')}
            right={badge(r)} onClick={() => setOpen(r)} />
        ))}
        {ov.data && rooms.length === 0 && <Row title={<span className="muted">Noch keine Raumwerte</span>} chevron={false} />}
      </Section>
      <button className="btn" onClick={() => setAdd(rooms[0]?.roomId ?? '')}><Icon name="plus" size={18} /> Messwert erfassen</button>
      <p className="footnote">Lüftungsempfehlung, Taupunkt und Schimmelrisiko werden aus deinen Werten berechnet (Magnus-Formel, Abschätzung der kältesten Wandstelle) und sind keine Messung. Werte älter als 24 Stunden werden nicht bewertet.</p>
      {add !== undefined && <ReadingSheet roomId={add} onClose={() => setAdd(undefined)} />}
      {open && <RoomSheet r={open} onClose={() => setOpen(null)} onAdd={() => { setAdd(open.roomId); setOpen(null); }} />}
    </>
  );
}

function RoomSheet({ r, onClose, onAdd }: { r: RoomClimate; onClose: () => void; onAdd: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const hist = useAsync(() => app.climate.readings(r.roomId, 20), [tick, r.roomId]);
  const a = r.assessment;
  return (
    <Sheet label={r.roomName} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{r.roomName}</h2>
      <p className="small muted">Wohlfühlbereich {r.comfort.min}–{r.comfort.max} °C, Luftfeuchte 40–60 %{r.target ? ` · Heizplan „${r.target.schedule}“: jetzt ${fmtT(r.target.temp)}` : ''}</p>
      {a ? (
        <Section title="Bewertung (berechnet)">
          <Row title={a.ventilate === 'ja' ? `Lüften: ${a.minutes} Minuten Stoßlüften` : a.ventilate === 'nein' ? 'Lüften gerade nicht nötig' : 'Lüften: zu wenig Daten'} sub={a.ventilateReason} chevron={false} />
          {a.humidity && <Row title={`Luftfeuchte: ${HUM_LABEL[a.humidity]}`} sub={a.absHumidity != null ? `${a.absHumidity.toFixed(1).replace('.', ',')} g Wasser je m³ Luft` : undefined} chevron={false} />}
          {a.mould && <Row title={`Schimmelrisiko ${MOULD_LABEL[a.mould]}`} sub={a.mouldReason ?? undefined} chevron={false} />}
          {a.co2 && <Row title={`CO₂ ${a.co2 === 'gut' ? 'gut' : a.co2 === 'lüften' ? 'erhöht' : 'sehr hoch'}`} sub={`${r.latest!.co2} ppm (gut unter 1.000, ab 2.000 dringend lüften)`} chevron={false} />}
          {r.latest?.temperature != null && (Number(r.latest.temperature) < r.comfort.min || Number(r.latest.temperature) > r.comfort.max) && (
            <Row title={Number(r.latest.temperature) < r.comfort.min ? 'Kühler als empfohlen' : 'Wärmer als empfohlen'} sub={Number(r.latest.temperature) < 16 ? 'Unter 16 °C steigt das Schimmelrisiko an Außenwänden.' : 'Jedes Grad weniger spart etwa 6 % Heizenergie.'} chevron={false} />
          )}
        </Section>
      ) : <p className="small muted">{r.latest ? 'Der letzte Wert ist älter als 24 Stunden. Erfasse einen neuen für eine Bewertung.' : 'Noch kein Wert.'}</p>}
      <button type="button" className="btn" onClick={onAdd}>Messwert erfassen</button>
      <Section title="Verlauf">
        {(hist.data ?? []).map((h) => (
          <div key={h.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block' }}>{[fmtT(h.temperature), h.humidity != null ? `${h.humidity} %` : null, h.co2 != null ? `${h.co2} ppm` : null].filter(Boolean).join(' · ')}</span>
              <span className="small muted" style={{ display: 'block' }}>{[when(h.measured_at), h.source === 'manuell' ? 'manuell' : h.source === 'gerät' ? 'vom Gerät' : 'simuliert', h.note].filter(Boolean).join(' · ')}</span>
            </span>
            <button type="button" className="chip" aria-label={`Messwert vom ${when(h.measured_at)} löschen`} onClick={async () => { await app.climate.deleteReading(h.id); refresh(); toast('Messwert gelöscht'); }}>Löschen</button>
          </div>
        ))}
      </Section>
    </Sheet>
  );
}

function ReadingSheet({ roomId, onClose }: { roomId: string | null; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const rooms = useRooms();
  const [room, setRoom] = useState<string>(roomId ?? '');
  const [at, setAt] = useState(localStamp(new Date()));
  const [temp, setTemp] = useState('');
  const [hum, setHum] = useState('');
  const [co2, setCo2] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const int = (v: string, what: string) => { if (!v.trim()) return null; if (!/^\d+$/.test(v.trim())) throw new Error(`${what} bitte als ganze Zahl`); return Number(v); };
  async function save() {
    try {
      await app.climate.addReading({ roomId: room || null, at, temperature: temp, humidity: int(hum, 'Luftfeuchte'), co2: int(co2, 'CO₂'), note });
      refresh(); toast('Messwert gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Messwert erfassen" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="cr">Wo?</label>
          <select id="cr" className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">Außen</option>
            {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          {rooms.data && rooms.data.length === 0 && <p className="small muted">Räume legst du im Inventar an.</p>}</div>
        <div className="row" style={{ gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ct">Temperatur °C</label><input id="ct" className="input" inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ch">Luftfeuchte %</label><input id="ch" className="input" inputMode="numeric" value={hum} onChange={(e) => setHum(e.target.value)} /></div>
        </div>
        {room && <div className="field"><label htmlFor="cc">CO₂ ppm (optional)</label><input id="cc" className="input" inputMode="numeric" value={co2} onChange={(e) => setCo2(e.target.value)} /></div>}
        <div className="field"><label htmlFor="ca">Zeitpunkt</label><input id="ca" className="input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value.slice(0, 16))} /></div>
        <div className="field"><label htmlFor="cn">Notiz</label><input id="cn" className="input" placeholder="z. B. nach dem Duschen" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function Plans() {
  const { app, tick, refresh, toast } = useApp();
  const list = useAsync(() => app.climate.schedules(), [tick]);
  const rooms = useRooms();
  const [edit, setEdit] = useState<Schedule | 'neu' | null>(null);
  const name = (id: string | null) => (id ? rooms.data?.find((r) => r.id === id)?.name ?? 'Raum' : 'ganze Wohnung');
  const now = localStamp(new Date());
  return (
    <>
      <Section>
        {(list.data ?? []).map((s) => (
          <Row key={s.id} title={`${name(s.room_id)}: ${s.name}`}
            sub={s.active ? `jetzt ${fmtT(targetAt(s, now))} · sonst ${fmtT(s.base_temp)}` : 'nicht aktiv'}
            right={s.active ? <span className="badge ok">aktiv</span> : undefined} onClick={() => setEdit(s)} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch keine Heizpläne</span>} chevron={false} />}
      </Section>
      <button className="btn" onClick={() => setEdit('neu')}><Icon name="plus" size={18} /> Heizplan anlegen</button>
      <p className="footnote">MyHome steuert keine Thermostate. Stelle den Plan am Thermostat ein. Die Raumklima-Übersicht vergleicht deine Werte mit dem Soll. Eine Anbindung über Home Assistant folgt frühestens in Phase 8 und nur nach deiner Freigabe.</p>
      {edit && <PlanSheet s={edit === 'neu' ? undefined : edit} onClose={() => setEdit(null)} onDelete={async (id) => { await app.climate.deleteSchedule(id); refresh(); toast('Heizplan gelöscht'); setEdit(null); }} />}
    </>
  );
}

function PlanSheet({ s, onClose, onDelete }: { s?: Schedule; onClose: () => void; onDelete: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const rooms = useRooms();
  const [room, setRoom] = useState(s?.room_id ?? '');
  const [name, setName] = useState(s?.name ?? 'Alltag');
  const [base, setBase] = useState(s ? s.base_temp.replace('.', ',') : '17');
  const [periods, setPeriods] = useState<Period[]>(s?.periods ?? Climate.defaultPeriods('21'));
  const [err, setErr] = useState('');
  const set = (i: number, p: Partial<Period>) => setPeriods(periods.map((x, k) => (k === i ? { ...x, ...p } : x)));
  async function save() {
    try {
      const ps = periods.map((p) => ({ ...p, temp: p.temp.replace(',', '.') }));
      if (s) await app.climate.updateSchedule(s.id, { name, baseTemp: base, periods: ps }, s.version);
      else await app.climate.createSchedule({ roomId: room || null, name, baseTemp: base, periods: ps });
      refresh(); toast('Heizplan gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={s ? 'Heizplan bearbeiten' : 'Heizplan anlegen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {!s && (
          <div className="field"><label htmlFor="pr">Raum</label>
            <select id="pr" className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
              <option value="">ganze Wohnung</option>
              {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select></div>
        )}
        <div className="row" style={{ gap: 8 }}>
          <div className="field" style={{ flex: 2 }}><label htmlFor="pn">Name</label><input id="pn" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="pb">Absenkung °C</label><input id="pb" className="input" inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} /></div>
        </div>
        {periods.map((p, i) => (
          <fieldset key={i} className="card" style={{ padding: 8, margin: '8px 0' }}>
            <legend className="small muted">Zeitraum {i + 1}</legend>
            <div className="row" style={{ gap: 4, flexWrap: 'wrap' }} role="group" aria-label={`Wochentage Zeitraum ${i + 1}`}>
              {DAYS.map((d, k) => (
                <button key={d} type="button" className={`chip ${p.days.includes(k + 1) ? 'on' : ''}`} aria-pressed={p.days.includes(k + 1)}
                  onClick={() => set(i, { days: p.days.includes(k + 1) ? p.days.filter((x) => x !== k + 1) : [...p.days, k + 1] })}>{d}</button>
              ))}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <div className="field" style={{ flex: 1 }}><label htmlFor={`pf${i}`}>von</label><input id={`pf${i}`} className="input" type="time" value={p.from} onChange={(e) => set(i, { from: e.target.value })} /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor={`pt${i}`}>bis</label><input id={`pt${i}`} className="input" type="time" value={p.to} onChange={(e) => set(i, { to: e.target.value })} /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor={`pc${i}`}>°C</label><input id={`pc${i}`} className="input" inputMode="decimal" value={p.temp.replace('.', ',')} onChange={(e) => set(i, { temp: e.target.value })} /></div>
            </div>
            <button type="button" className="chip" onClick={() => setPeriods(periods.filter((_, k) => k !== i))}>Zeitraum entfernen</button>
          </fieldset>
        ))}
        <button type="button" className="chip" onClick={() => setPeriods([...periods, { days: [1, 2, 3, 4, 5], from: '17:00', to: '22:00', temp: '21' }])}>+ Zeitraum</button>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
      {s && (
        <div className="row" style={{ gap: 8, marginTop: 8 }}>
          {!s.active && <button type="button" className="chip" onClick={async () => { await app.climate.activate(s.id); refresh(); toast('Heizplan aktiv'); onClose(); }}>Aktivieren</button>}
          <button type="button" className="chip" onClick={() => onDelete(s.id)}>Löschen</button>
        </div>
      )}
    </Sheet>
  );
}
