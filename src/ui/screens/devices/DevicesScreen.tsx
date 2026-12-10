import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDateTime, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { HEALTH_LABEL, KINDS, SECURITY_LABEL, TRIGGERABLE, commandsFor, securityOf, stateText, unitFactor, type Command, type Device, type Kind } from '../../../modules/devices/devices';

const SPEEDS = [1, 60, 3600] as const;
const fmtSim = (min: number) => { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? `${h} Std. ${m} Min.` : `${m} Min.`; };

/** Smart Home (Modul 23). */
export function DevicesScreen() {
  const { app, tick, pop, refresh } = useApp();
  const sim = app.dataspace === 'simulation';
  const list = useAsync(() => app.devices.list(), [tick]);
  const [open, setOpen] = useState<string | null>(null);
  const [add, setAdd] = useState(false);
  const [confirm, setConfirm] = useState<{ d: Device; cmd: Command; label: string } | null>(null);
  const devices = list.data ?? [];
  const groups = [...new Set(devices.map((d) => d.roomName ?? 'Ohne Raum'))];
  return (
    <>
      <TopBar title="Smart Home" onBack={pop} />
      {!sim && (
        <p className="muted">Noch keine echten Geräte verbunden. Home Assistant wird erst nach deiner Freigabe angebunden. Zum Ausprobieren wechselst du unter Einstellungen → Datenraum in den Simulationsraum.</p>
      )}
      {sim && <TimeLapse />}
      {devices.length > 0 && <Diagnosis />}
      {groups.map((g) => (
        <Section key={g} title={g}>
          {devices.filter((d) => (d.roomName ?? 'Ohne Raum') === g).map((d) => (
            <div key={d.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
              <button type="button" style={{ all: 'unset', flex: 1, cursor: 'pointer' }} onClick={() => setOpen(d.id)}>
                <span style={{ display: 'block' }}>{d.name} {d.adapter === 'simulator' && <span className="badge">simuliert</span>}</span>
                <span className="small muted" style={{ display: 'block', color: d.available ? undefined : 'var(--crit)' }} data-testid={`zustand-${d.name}`}>{d.available ? stateText(d.kind, d.state) : 'nicht erreichbar'}</span>
              </button>
              {d.available && commandsFor(d.kind, d.state).slice(0, 1).map((c) => (
                <CommandButton key={c.label} d={d} cmd={c.cmd} label={c.label} onConfirm={() => setConfirm({ d, cmd: c.cmd, label: c.label })} />
              ))}
            </div>
          ))}
        </Section>
      ))}
      {sim && list.data && devices.length === 0 && (
        <button type="button" className="btn secondary" onClick={async () => { await app.devices.seedDemo(); refresh(); }}>Beispielgeräte anlegen</button>
      )}
      {sim && <button className="btn" onClick={() => setAdd(true)}><Icon name="plus" size={18} /> Gerät hinzufügen</button>}
      <p className="footnote">Sicherheitsklassen: niedrig (Licht), mittel (Steckdosen, Saugroboter, Thermostat-Sollwert), hoch (Heizung aus, Türschloss, Wasserventil). Rauch- und Wassermelder sind nur lesend; MyHome ersetzt keinen zertifizierten Melder. „Hoch“ fragt jedes Mal nach Face ID oder Passphrase und wird nie automatisch ausgeführt. Jeder Befehl landet im Protokoll.</p>
      {add && <AddSheet onClose={() => setAdd(false)} />}
      {open && <DeviceSheet id={open} onClose={() => setOpen(null)} onConfirm={(d, cmd, label) => setConfirm({ d, cmd, label })} />}
      {confirm && <ConfirmSheet {...confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}

function CommandButton({ d, cmd, label, onConfirm, big }: { d: Device; cmd: Command; label: string; onConfirm: () => void; big?: boolean }) {
  const { app, refresh, toast } = useApp();
  const high = securityOf(d.kind, cmd) === 'hoch';
  return (
    <button type="button" className={big ? 'btn' : 'chip'} style={big ? { width: 'auto' } : undefined} aria-label={`${d.name}: ${label}`} onClick={async () => {
      if (high) { onConfirm(); return; }
      try { await app.devices.execute(d.id, cmd); refresh(); } catch (e) { toast((e as Error).message); refresh(); }
    }}>{high ? '🔒 ' : ''}{label}</button>
  );
}

function ConfirmSheet({ d, cmd, label, onClose }: { d: Device; cmd: Command; label: string; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  async function go(withFaceId: boolean) {
    setErr('');
    try {
      await app.confirmIdentity(withFaceId ? undefined : pass);
      await app.devices.execute(d.id, cmd, { confirmed: true });
      refresh(); toast(`${d.name}: ${label}`); onClose();
    } catch (e) { setErr((e as Error).message); refresh(); }
  }
  return (
    <Sheet label="Aktion bestätigen" onClose={onClose}>
      <h2 style={{ margin: 0 }}>{d.name}: {label}</h2>
      <p className="small">Sicherheitsklasse „hoch“. Bitte bestätige, dass du das bist.</p>
      {app.hasFaceId && <button type="button" className="btn" onClick={() => void go(true)}>Mit Face ID bestätigen</button>}
      <form onSubmit={(e) => { e.preventDefault(); void go(false); }}>
        <div className="field"><label htmlFor="cpp">Passphrase</label><input id="cpp" className="input" type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn secondary" disabled={!pass}>Mit Passphrase bestätigen</button>
      </form>
    </Sheet>
  );
}

function DeviceSheet({ id, onClose, onConfirm }: { id: string; onClose: () => void; onConfirm: (d: Device, cmd: Command, label: string) => void }) {
  const { app, tick, refresh, toast } = useApp();
  const dev = useAsync(() => app.devices.device(id), [tick, id]);
  const hist = useAsync(() => app.devices.history(id, 20), [tick, id]);
  const [edit, setEdit] = useState(false);
  const d = dev.data;
  if (!d) return null;
  const sim = d.adapter === 'simulator' && app.dataspace === 'simulation';
  const run = async (cmd: Command) => { try { await app.devices.execute(d.id, cmd); refresh(); } catch (e) { toast((e as Error).message); refresh(); } };
  return (
    <Sheet label={d.name} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{d.name}</h2>
      <p className="small muted">{[KINDS[d.kind].label, d.roomName, d.adapter === 'simulator' ? 'simuliert' : 'Home Assistant', d.last_seen ? `zuletzt ${fmtDateTime(d.last_seen)}` : null].filter(Boolean).join(' · ')}</p>
      <p data-testid="geraet-zustand">{d.available ? stateText(d.kind, d.state) : 'nicht erreichbar'}</p>
      {d.available && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {commandsFor(d.kind, d.state).map((c) => <CommandButton key={c.label} d={d} cmd={c.cmd} label={c.label} big onConfirm={() => onConfirm(d, c.cmd, c.label)} />)}
          {d.kind === 'licht' && [25, 50, 100].map((b) => <button key={b} type="button" className="chip" onClick={() => void run({ name: 'helligkeit', value: b })}>{b} %</button>)}
          {d.kind === 'thermostat' && (
            <>
              <button type="button" className="chip" aria-label="Soll 0,5 Grad kälter" onClick={() => void run({ name: 'sollwert', value: Number(d.state.setpoint) - 0.5 })}>− 0,5 °C</button>
              <button type="button" className="chip" aria-label="Soll 0,5 Grad wärmer" onClick={() => void run({ name: 'sollwert', value: Number(d.state.setpoint) + 0.5 })}>+ 0,5 °C</button>
            </>
          )}
        </div>
      )}
      <p className="small muted">{commandsFor(d.kind, d.state).map((c) => `${c.label}: ${SECURITY_LABEL[securityOf(d.kind, c.cmd)]}`).join(' · ')}</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={() => setEdit(true)}>Bearbeiten</button>
        {sim && TRIGGERABLE[d.kind] && d.available && (() => {
          const t = TRIGGERABLE[d.kind]!;
          const on = d.state[t.key] === true;
          return <button type="button" className="chip" onClick={async () => { try { await app.devices.simulateTrigger(d.id, !on); refresh(); } catch (e) { toast((e as Error).message); } }}>{on ? t.off : t.on}</button>;
        })()}
        {sim && <button type="button" className="chip" onClick={async () => { await app.devices.setAvailable(d.id, !d.available); refresh(); }}>{d.available ? 'Fehlerfall: Verbindung trennen' : 'Verbindung wiederherstellen'}</button>}
        <button type="button" className="chip" onClick={async () => { await app.devices.delete(d.id); refresh(); toast('Gerät entfernt (im Papierkorb)'); onClose(); }}>Entfernen</button>
      </div>
      {(d.kind === 'zaehler' || d.kind === 'sensor' || d.kind === 'thermostat') && <ValueTargets d={d} />}
      <Section title="Protokoll">
        {(hist.data ?? []).map((h) => (
          <Row key={h.id} title={h.kind === 'befehl' ? `${h.command}${h.data ? ` ${h.data.split('|')[0]}` : ''}: ${h.result}` : h.message ?? h.kind}
            sub={[fmtDateTime(h.at), h.actor, h.security ? `Klasse ${h.security}` : null, h.kind === 'befehl' ? h.message : null].filter(Boolean).join(' · ')}
            right={h.result !== 'ok' ? <span className={`badge ${h.result === 'fehler' ? 'crit' : 'warn'}`}>{h.result}</span> : undefined} chevron={false} />
        ))}
        {hist.data && hist.data.length === 0 && <Row title={<span className="muted">Noch nichts</span>} chevron={false} />}
      </Section>
      {edit && <EditSheet d={d} onClose={() => setEdit(false)} />}
    </Sheet>
  );
}

/** Verbindungsüberwachung und Diagnose (11.8): Erreichbarkeit, letzte Meldung, Batterie, Fehler der letzten 24 h. */
function Diagnosis() {
  const { app, tick } = useApp();
  const [show, setShow] = useState(false);
  const diag = useAsync(() => app.devices.diagnostics(new Date()), [tick]);
  const all = diag.data ?? [];
  const bad = all.filter((d) => d.health !== 'ok');
  return (
    <Section title="Diagnose" footer="Simulierte Geräte melden sich nur im Zeitraffer; „meldet sich nicht“ gilt deshalb nur für Home-Assistant-Geräte.">
      <Row title={bad.length ? `${bad.length} von ${all.length} Geräten auffällig` : `Alle ${all.length} Geräte in Ordnung`} sub={bad.slice(0, 3).map((d) => `${d.name}: ${HEALTH_LABEL[d.health]}`).join(' · ') || undefined}
        right={<button type="button" className="chip" onClick={() => setShow(!show)}>{show ? 'Weniger' : 'Details'}</button>} chevron={false} />
      {show && all.map((d) => (
        <Row key={d.id} title={d.name} chevron={false}
          sub={[HEALTH_LABEL[d.health], d.lastSeen ? `zuletzt ${fmtDateTime(d.lastSeen)}` : 'noch keine Meldung', d.battery != null ? `Batterie ${d.battery} %` : null, d.errors24h ? `${d.errors24h} Fehler (24 h)${d.lastError ? `: ${d.lastError}` : ''}` : null].filter(Boolean).join(' · ')}
          right={<span className={`badge ${d.health === 'ok' ? '' : d.health === 'nicht-erreichbar' ? 'crit' : 'warn'}`} data-testid="diagnose-status">{d.health === 'ok' ? 'ok' : HEALTH_LABEL[d.health]}</span>} />
      ))}
    </Section>
  );
}

/** Gerätewerte als Messwerte übernehmen (Zähler bzw. Raumklima). */
function ValueTargets({ d }: { d: Device }) {
  const { app, tick, refresh, toast } = useApp();
  const meters = useAsync(() => (d.kind === 'zaehler' ? app.meters.meters() : Promise.resolve([])), [tick, d.kind]);
  const fits = (meters.data ?? []).filter((m) => unitFactor(String(d.state.unit ?? ''), m.unit));
  const save = async (t: { meterId?: string | null; recordClimate?: boolean }) => {
    try { await app.devices.setValueTargets(d.id, t); refresh(); toast('Gespeichert'); } catch (e) { toast((e as Error).message); }
  };
  return (
    <Section title="Messwerte übernehmen">
      {d.kind === 'zaehler' ? (
        <div className="field" style={{ padding: '8px 16px' }}>
          <label htmlFor="vt-meter">Zählerstand täglich eintragen in</label>
          <select id="vt-meter" className="input" value={d.meter_id ?? ''} onChange={(e) => void save({ meterId: e.target.value || null })}>
            <option value="">nicht übernehmen</option>
            {fits.map((m) => <option key={m.id} value={m.id}>{m.label} ({m.unit})</option>)}
          </select>
          {meters.data && fits.length === 0 && <p className="small muted">Kein passender Zähler ({String(d.state.unit)}). Lege ihn unter Strom & Energie bzw. Wasser an.</p>}
        </div>
      ) : (
        <label className="row" style={{ gap: 8, alignItems: 'center', padding: '8px 16px' }}>
          <input type="checkbox" checked={Boolean(d.record_climate)} disabled={!d.room_id} onChange={(e) => void save({ recordClimate: e.target.checked })} />
          {d.room_id ? 'Alle 30 Minuten ins Raumklima übernehmen' : 'Für Raumklima-Werte zuerst einen Raum zuordnen'}
        </label>
      )}
      <p className="small muted" style={{ padding: '0 16px 8px' }}>Herkunft: {d.adapter === 'simulator' ? 'simuliert' : 'Gerät'}. Auffällige Werte werden nicht übernommen, sondern im Protokoll vermerkt.</p>
    </Section>
  );
}

function useRooms() {
  const { app, tick } = useApp();
  return useAsync(() => (app.registry.isEnabled('home.inventory') ? app.inventory.rooms() : Promise.resolve([])), [tick]);
}

function AddSheet({ onClose }: { onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const rooms = useRooms();
  const [kind, setKind] = useState<Kind>('licht');
  const [name, setName] = useState('');
  const [room, setRoom] = useState('');
  const [err, setErr] = useState('');
  return (
    <Sheet label="Gerät hinzufügen" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); try { await app.devices.create({ kind, name, roomId: room || null }); refresh(); toast('Simuliertes Gerät angelegt'); onClose(); } catch (x) { setErr((x as Error).message); } }}>
        <div className="field"><label htmlFor="dk">Art</label>
          <select id="dk" className="input" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{(Object.keys(KINDS) as Kind[]).map((k) => <option key={k} value={k}>{KINDS[k].label}</option>)}</select></div>
        <div className="field"><label htmlFor="dn">Name</label><input id="dn" className="input" placeholder={KINDS[kind].label} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="dr">Raum</label>
          <select id="dr" className="input" value={room} onChange={(e) => setRoom(e.target.value)}><option value="">ohne</option>{(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
        <p className="small muted">Im Simulationsraum entstehen nur simulierte Geräte. Echte Geräte kommen später aus Home Assistant.</p>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Hinzufügen</button>
      </form>
    </Sheet>
  );
}

function EditSheet({ d, onClose }: { d: Device; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const rooms = useRooms();
  const [name, setName] = useState(d.name);
  const [room, setRoom] = useState(d.room_id ?? '');
  const [err, setErr] = useState('');
  return (
    <Sheet label="Gerät bearbeiten" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); try { await app.devices.update(d.id, { name, roomId: room || null }, d.version); refresh(); toast('Gespeichert'); onClose(); } catch (x) { setErr((x as Error).message); } }}>
        <div className="field"><label htmlFor="en">Name</label><input id="en" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="er">Raum</label>
          <select id="er" className="input" value={room} onChange={(e) => setRoom(e.target.value)}><option value="">ohne</option>{(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

/** Zeitraffer: lässt simulierte Zeit laufen (1 s echt = Faktor × 1 s simuliert). Nur bei geöffneter App. */
function TimeLapse() {
  const { app, refresh, toast } = useApp();
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(60);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const busy = useRef(false);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        const minutes = speed / 60;
        const ev = await app.devices.tick(minutes, new Date());
        setElapsed((x) => x + minutes);
        ev.forEach((e) => toast(`${e.name}: ${e.event}`));
        refresh();
      } finally { busy.current = false; }
    }, 1000);
    return () => clearInterval(t);
  }, [running, speed, app, refresh, toast]);
  return (
    <Section title="Zeitraffer">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label="Geschwindigkeit">
        {SPEEDS.map((s) => <button key={s} type="button" className={`chip ${speed === s ? 'on' : ''}`} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s}×</button>)}
        <button type="button" className="chip" onClick={() => setRunning(!running)}>{running ? 'Zeitraffer anhalten' : 'Zeitraffer starten'}</button>
        <span className="small muted" data-testid="zeitraffer">{elapsed ? `+ ${fmtSim(elapsed)} simuliert` : '1 Sekunde = ' + (speed === 1 ? '1 Sekunde' : speed === 60 ? '1 Minute' : '1 Stunde')}</span>
      </div>
    </Section>
  );
}
