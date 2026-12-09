import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { fmtQty, toMilli, toText } from '../../../core/quantity';
import { METER_KIND, MeterWarning, READING_KIND_LABEL, SOURCE_LABEL, type Issue, type MeterKind, type MeterView, type Reading } from '../../../core/meters';
import { ENERGY_KINDS } from '../../../modules/energy/notices';

const TITLE: Record<string, string> = { 'energy.power': 'Strom', 'energy.water': 'Wasser', 'energy.climate': 'Heizung & Raumklima' };
const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const fmtVal = fmtQty;
/** Anzeige von berechneten Verbräuchen: kWh/Einheiten auf eine Nachkommastelle, m³ auf drei. */
export const fmtUse = (q: string, unit: string) => {
  if (unit === 'm³') return fmtQty(q);
  const m = toMilli(q), r = (m >= 0n ? m + 50n : m - 50n) / 100n;
  return fmtQty(toText(r * 100n));
};
const monthLabel = (m: string) => `${MONTHS_SHORT[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}`;

/** Gemeinsamer Bildschirm für Strom, Wasser und die Zähler der Heizung. */
export function EnergyScreen({ moduleId }: { moduleId: string }) {
  const { app, tick, pop } = useApp();
  const kinds = ENERGY_KINDS[moduleId] ?? [];
  const list = useAsync(() => app.meters.meters({ kinds }), [tick, moduleId]);
  const [open, setOpen] = useState<string | null>(null);
  const [read, setRead] = useState<MeterView | null>(null);
  const [create, setCreate] = useState(false);
  const meters = list.data ?? [];
  return (
    <>
      <TopBar title={TITLE[moduleId] ?? 'Energie'} onBack={pop} />
      {list.data && meters.length === 0 && (
        <p className="muted">Lege deine Zähler an und trage regelmäßig die Stände ein, am besten monatlich. MyHome berechnet daraus deinen Verbrauch.</p>
      )}
      {meters.map((m) => (
        <Section key={m.id} title={`${m.label}${m.meter_no ? ` · Nr. ${m.meter_no}` : ''}`}>
          <Row title={m.last ? `${fmtVal(m.last.value)} ${m.unit}` : <span className="muted">Noch kein Zählerstand</span>}
            sub={m.last ? `${fmtDate(m.last.date)} · ${SOURCE_LABEL[m.last.source]}${m.perDay ? ` · Ø ${fmtUse(m.perDay, m.unit)} ${m.unit} am Tag` : ''}` : undefined}
            onClick={() => setOpen(m.id)} />
          <button type="button" className="btn secondary" aria-label={`${m.label}: Zählerstand erfassen`} onClick={() => setRead(m)}>Zählerstand erfassen</button>
        </Section>
      ))}
      <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Zähler anlegen</button>
      <p className="footnote">Verbräuche zwischen zwei Ablesungen werden gleichmäßig auf die Tage verteilt und als „verteilt“ gekennzeichnet. Gespeichert werden nur echte Zählerstände mit ihrer Herkunft.</p>
      {create && <MeterSheet kinds={kinds} onClose={() => setCreate(false)} />}
      {read && <ReadingSheet meter={read} onClose={() => setRead(null)} />}
      {open && <MeterDetail id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function MeterDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const meter = useAsync(() => app.meters.meter(id), [tick, id]);
  const readings = useAsync(() => app.meters.readings(id), [tick, id]);
  const months = useAsync(() => app.meters.monthly(id, today.slice(0, 7), 12), [tick, id]);
  const [mode, setMode] = useState<'lesen' | 'edit' | 'wechsel' | Reading | null>(null);
  const m = meter.data;
  if (!m) return null;
  const shown = (months.data ?? []).filter((x) => x.quantity !== null);
  const max = shown.reduce((a, x) => (toMilli(x.quantity!) > a ? toMilli(x.quantity!) : a), 0n);
  return (
    <Sheet label={m.label} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{m.label}</h2>
      <p className="small muted">{[METER_KIND[m.kind].label, m.meter_no ? `Nr. ${m.meter_no}` : null, m.installed_on ? `eingebaut ${fmtDate(m.installed_on)}` : null, m.removed_on ? `ausgebaut ${fmtDate(m.removed_on)}` : null, m.conversion ? `1 m³ ≈ ${fmtVal(m.conversion)} kWh` : null].filter(Boolean).join(' · ')}</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {!m.removed_on && <button type="button" className="btn" style={{ width: 'auto' }} onClick={() => setMode('lesen')}>Zählerstand erfassen</button>}
        <button type="button" className="chip" onClick={() => setMode('edit')}>Bearbeiten</button>
        {!m.removed_on && <button type="button" className="chip" onClick={() => setMode('wechsel')}>Zählerwechsel</button>}
        <button type="button" className="chip" onClick={async () => { await app.meters.deleteMeter(m.id); refresh(); toast('Zähler gelöscht (im Papierkorb)'); onClose(); }}>Löschen</button>
      </div>
      {shown.length > 0 && (
        <Section title="Verbrauch je Monat">
          {shown.map((x) => (
            <div className="row month-row" key={x.month}>
              <span className="month-label" style={{ whiteSpace: 'nowrap', minWidth: 64, color: 'inherit' }}>{monthLabel(x.month)}</span>
              <span className="grow"><div className="bar" aria-hidden="true"><span style={{ width: `${max ? Number((toMilli(x.quantity!) * 1000n) / max) / 10 : 0}%`, background: 'var(--accent)' }} /></div></span>
              <span className="num small" style={{ minWidth: 100, textAlign: 'right' }}>{fmtUse(x.quantity!, m.unit)} {m.unit}{x.estimated ? '*' : ''}</span>
            </div>
          ))}
          <p className="footnote">* verteilt: zwischen zwei Ablesungen gleichmäßig auf die Tage aufgeteilt, kein Messwert. Monate ohne Ablesung davor und danach fehlen.</p>
        </Section>
      )}
      <Section title="Zählerstände">
        {[...(readings.data ?? [])].reverse().map((r) => (
          <Row key={r.id} title={`${fmtVal(r.value)} ${m.unit}`} sub={[fmtDate(r.date), SOURCE_LABEL[r.source], r.reading_kind !== 'ablesung' ? READING_KIND_LABEL[r.reading_kind] : null, r.note].filter(Boolean).join(' · ')} onClick={() => setMode(r)} />
        ))}
        {readings.data && readings.data.length === 0 && <Row title={<span className="muted">Noch keine</span>} chevron={false} />}
      </Section>
      {mode === 'lesen' && <ReadingSheet meter={m} onClose={() => setMode(null)} />}
      {mode === 'edit' && <MeterSheet meter={m} kinds={[m.kind]} onClose={() => setMode(null)} />}
      {mode === 'wechsel' && <ReplaceSheet meter={m} onClose={() => setMode(null)} />}
      {mode && typeof mode === 'object' && <ReadingSheet meter={m} reading={mode} onClose={() => setMode(null)} />}
    </Sheet>
  );
}

function ReadingSheet({ meter, reading, onClose }: { meter: MeterView; reading?: Reading; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const [date, setDate] = useState(reading?.date ?? today);
  const [value, setValue] = useState(reading ? fmtVal(reading.value) : '');
  const [note, setNote] = useState(reading?.note ?? '');
  const [warn, setWarn] = useState<Issue[] | null>(null);
  const [err, setErr] = useState('');
  async function save(confirm = false) {
    setErr('');
    try {
      if (reading) await app.meters.updateReading(reading.id, { date, value, note, confirm, today });
      else await app.meters.addReading(meter.id, { date, value, note, confirm, today });
      refresh(); toast('Zählerstand gespeichert'); onClose();
    } catch (e) {
      if (e instanceof MeterWarning) setWarn(e.issues); else setErr((e as Error).message);
    }
  }
  return (
    <Sheet label={reading ? 'Zählerstand ändern' : 'Zählerstand erfassen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); setWarn(null); void save(); }}>
        <h2 style={{ margin: 0 }}>{meter.label}</h2>
        {meter.last && !reading && <p className="small muted">Zuletzt {fmtVal(meter.last.value)} {meter.unit} am {fmtDate(meter.last.date)}</p>}
        <div className="field"><label htmlFor="rv">Zählerstand ({meter.unit})</label><input id="rv" className="input" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => { setValue(e.target.value); setWarn(null); }} /></div>
        <div className="field"><label htmlFor="rd">Datum</label><input id="rd" className="input" type="date" value={date} onChange={(e) => { setDate(e.target.value); setWarn(null); }} /></div>
        <div className="field"><label htmlFor="rno">Notiz</label><input id="rno" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {reading && <p className="small muted">Herkunft: {SOURCE_LABEL[reading.source]}</p>}
        {err && <div className="error" role="alert">{err}</div>}
        {warn && (
          <div role="alert" className="card" style={{ borderColor: 'var(--warn)' }}>
            {warn.map((w) => <p key={w.code} className="small" style={{ margin: '4px 0' }}>{w.message}</p>)}
            <button type="button" className="btn secondary" onClick={() => void save(true)}>Trotzdem speichern</button>
          </div>
        )}
        {!warn && <button className="btn">Speichern</button>}
      </form>
      {reading && <button type="button" className="chip" style={{ marginTop: 8 }} onClick={async () => { await app.meters.deleteReading(reading.id); refresh(); toast('Zählerstand gelöscht'); onClose(); }}>Löschen</button>}
    </Sheet>
  );
}

function MeterSheet({ meter, kinds, onClose }: { meter?: MeterView; kinds: MeterKind[]; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const invOn = app.registry.isEnabled('home.inventory');
  const rooms = useAsync(() => (invOn ? app.inventory.rooms() : Promise.resolve([])), [tick]);
  const [kind, setKind] = useState<MeterKind>(meter?.kind ?? kinds[0]!);
  const [label, setLabel] = useState(meter?.label ?? '');
  const [no, setNo] = useState(meter?.meter_no ?? '');
  const [room, setRoom] = useState(meter?.room_id ?? '');
  const [installed, setInstalled] = useState(meter?.installed_on ?? '');
  const [conversion, setConversion] = useState(meter?.conversion ? fmtVal(meter.conversion) : '');
  const [notes, setNotes] = useState(meter?.notes ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try {
      const residenceId = meter?.residence_id ?? (invOn ? (await app.inventory.current())?.id ?? null : null);
      const i = { kind, label: label || null, meterNo: no, residenceId, roomId: room || null, installedOn: installed || null, conversion, notes };
      if (meter) await app.meters.updateMeter(meter.id, i, meter.version); else await app.meters.createMeter(i);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={meter ? 'Zähler bearbeiten' : 'Zähler anlegen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {kinds.length > 1 && (
          <div className="field"><label htmlFor="mk">Art</label>
            <select id="mk" className="input" value={kind} onChange={(e) => setKind(e.target.value as MeterKind)}>{kinds.map((k) => <option key={k} value={k}>{METER_KIND[k].label} ({METER_KIND[k].unit})</option>)}</select></div>
        )}
        <div className="field"><label htmlFor="ml">Bezeichnung</label><input id="ml" className="input" placeholder={METER_KIND[kind].label} value={label} onChange={(e) => setLabel(e.target.value)} /></div>
        <div className="field"><label htmlFor="mn">Zählernummer</label><input id="mn" className="input" autoComplete="off" value={no} onChange={(e) => setNo(e.target.value)} /></div>
        {invOn && (
          <div className="field"><label htmlFor="mr">Raum</label>
            <select id="mr" className="input" value={room} onChange={(e) => setRoom(e.target.value)}><option value="">ohne</option>{(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
        )}
        <div className="field"><label htmlFor="mi">Eingebaut am (optional)</label><input id="mi" className="input" type="date" value={installed} onChange={(e) => setInstalled(e.target.value)} /></div>
        {kind === 'gas' && <div className="field"><label htmlFor="mc">kWh je m³ (Brennwert × Zustandszahl, steht auf der Rechnung)</label><input id="mc" className="input" inputMode="decimal" placeholder="z. B. 10,2" value={conversion} onChange={(e) => setConversion(e.target.value)} /></div>}
        <div className="field"><label htmlFor="mno">Notizen</label><input id="mno" className="input" placeholder="z. B. Keller, Zähler links" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function ReplaceSheet({ meter, onClose }: { meter: MeterView; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [date, setDate] = useState(localToday());
  const [finalValue, setFinal] = useState('');
  const [no, setNo] = useState('');
  const [start, setStart] = useState('0');
  const [err, setErr] = useState('');
  return (
    <Sheet label="Zählerwechsel" onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        try { await app.meters.replaceMeter(meter.id, { date, finalValue, meterNo: no, startValue: start }); refresh(); toast('Neuer Zähler angelegt'); onClose(); } catch (x) { setErr((x as Error).message); }
      }}>
        <p className="small muted">Steht meist im Wechselprotokoll des Netzbetreibers bzw. Vermieters. Der Verbrauch wird über beide Zähler fortlaufend berechnet.</p>
        <div className="field"><label htmlFor="xd">Wechsel am</label><input id="xd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="xf">Endstand alter Zähler ({meter.unit})</label><input id="xf" className="input" inputMode="decimal" value={finalValue} onChange={(e) => setFinal(e.target.value)} /></div>
        <div className="field"><label htmlFor="xn">Nummer neuer Zähler</label><input id="xn" className="input" value={no} onChange={(e) => setNo(e.target.value)} /></div>
        <div className="field"><label htmlFor="xs">Anfangsstand neuer Zähler ({meter.unit})</label><input id="xs" className="input" inputMode="decimal" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Wechsel speichern</button>
      </form>
    </Sheet>
  );
}
