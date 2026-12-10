import { useEffect, useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDateTime, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { TRIGGER_KEYS, allCommands, securityOf, type Device } from '../../../modules/devices/devices';
import type { Action, Condition, Op, Rule, Run, Scene, Trigger, Value, Warning } from '../../../modules/automations/automations';

type View = 'szenen' | 'regeln' | 'verlauf';
const DAYS: [number, string][] = [[1, 'Mo'], [2, 'Di'], [3, 'Mi'], [4, 'Do'], [5, 'Fr'], [6, 'Sa'], [7, 'So']];
const RESULT: Record<Run['result'], string> = { ok: 'ok', teilweise: 'teilweise', uebersprungen: 'übersprungen', abgelehnt: 'abgelehnt', fehler: 'Fehler' };
const badge = (r: Run['result']) => (r === 'ok' ? 'ok' : r === 'uebersprungen' ? '' : r === 'teilweise' || r === 'abgelehnt' ? 'warn' : 'crit');

/** Automatisierungen (Modul 24): Szenen, Regeln, Verlauf. */
export function AutomationsScreen() {
  const { app, pop } = useApp();
  const [view, setView] = useState<View>('szenen');
  return (
    <>
      <TopBar title="Automatisierungen" onBack={pop} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Ansicht">
        {([['szenen', 'Szenen'], ['regeln', 'Regeln'], ['verlauf', 'Verlauf']] as [View, string][]).map(([k, l]) => (
          <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'szenen' && <Scenes />}
      {view === 'regeln' && <Rules />}
      {view === 'verlauf' && <History />}
      <p className="footnote">
        Regeln laufen nur, solange MyHome geöffnet und entsperrt ist. Was zuverlässig rund um die Uhr laufen soll, gehört später in Home Assistant.
        Aktionen der Klasse „hoch“ (Heizung aus, Türschloss, Wasserventil) sind in Regeln nicht erlaubt; in Szenen fragen sie nach Face ID oder Passphrase.
        {app.dataspace !== 'simulation' && ' Zum Ausprobieren eignet sich der Simulationsraum.'}
      </p>
    </>
  );
}

function useDevices() {
  const { app, tick } = useApp();
  return useAsync(() => app.devices.list(), [tick]);
}

function Scenes() {
  const { app, tick, refresh, toast } = useApp();
  const list = useAsync(() => app.automations.scenes(), [tick]);
  const [edit, setEdit] = useState<Scene | 'neu' | null>(null);
  const [confirm, setConfirm] = useState<Scene | null>(null);
  const run = async (s: Scene) => {
    if (await app.automations.sceneNeedsConfirm(s.id)) return setConfirm(s);
    const r = await app.automations.runScene(s.id);
    refresh(); toast(`${s.name}: ${RESULT[r.result]}`);
  };
  return (
    <>
      <Section title="Szenen">
        {(list.data ?? []).map((s) => (
          <div key={s.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
            <button type="button" style={{ all: 'unset', flex: 1, cursor: 'pointer' }} onClick={() => setEdit(s)}>
              <span style={{ display: 'block' }}>{s.name}</span>
              <span className="small muted" style={{ display: 'block' }}>{s.actions.length} {s.actions.length === 1 ? 'Aktion' : 'Aktionen'}</span>
            </button>
            <button type="button" className="chip" aria-label={`Szene ${s.name} ausführen`} onClick={() => void run(s)}>Ausführen</button>
          </div>
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch keine Szenen</span>} chevron={false} />}
      </Section>
      <button className="btn" onClick={() => setEdit('neu')}><Icon name="plus" size={18} /> Szene anlegen</button>
      {edit && <SceneSheet scene={edit === 'neu' ? null : edit} onClose={() => setEdit(null)} />}
      {confirm && <ConfirmScene scene={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}

function ConfirmScene({ scene, onClose }: { scene: Scene; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  async function go(face: boolean) {
    setErr('');
    try {
      await app.confirmIdentity(face ? undefined : pass);
      const r = await app.automations.runScene(scene.id, { confirmed: true });
      refresh(); toast(`${scene.name}: ${RESULT[r.result]}`); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Szene bestätigen" onClose={onClose}>
      <h2 style={{ margin: 0 }}>{scene.name}</h2>
      <p className="small">Die Szene enthält Aktionen der Sicherheitsklasse „hoch“. Bitte bestätige, dass du das bist.</p>
      {app.hasFaceId && <button type="button" className="btn" onClick={() => void go(true)}>Mit Face ID bestätigen</button>}
      <form onSubmit={(e) => { e.preventDefault(); void go(false); }}>
        <div className="field"><label htmlFor="scpp">Passphrase</label><input id="scpp" className="input" type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn secondary" disabled={!pass}>Mit Passphrase bestätigen</button>
      </form>
    </Sheet>
  );
}

/** Auswahl von Aktionen (Gerät + Befehl, optional Szene). */
function ActionEditor({ actions, onChange, devices, scenes, forRule }: { actions: Action[]; onChange: (a: Action[]) => void; devices: Device[]; scenes: Scene[]; forRule: boolean }) {
  const [dev, setDev] = useState('');
  const [cmd, setCmd] = useState(0);
  const d = devices.find((x) => x.id === dev);
  const cmds = d ? allCommands(d.kind).filter((c) => !forRule || securityOf(d.kind, c.cmd) !== 'hoch') : [];
  const label = (a: Action) => {
    if ('sceneId' in a) return `Szene „${scenes.find((s) => s.id === a.sceneId)?.name ?? '?'}“`;
    const x = devices.find((y) => y.id === a.deviceId);
    const c = x ? allCommands(x.kind).find((y) => y.cmd.name === a.cmd.name && String(y.cmd.value ?? '') === String(a.cmd.value ?? '')) : null;
    return `${x?.name ?? 'Gerät fehlt'}: ${c?.label ?? a.cmd.name}${x && securityOf(x.kind, a.cmd) === 'hoch' ? ' 🔒' : ''}`;
  };
  return (
    <fieldset className="field" style={{ border: 0, padding: 0 }}>
      <legend>Aktionen</legend>
      {actions.map((a, i) => (
        <div key={i} className="row" style={{ gap: 8, alignItems: 'center' }}>
          <span style={{ flex: 1 }}>{label(a)}</span>
          <button type="button" className="chip" aria-label={`Aktion ${i + 1} entfernen`} onClick={() => onChange(actions.filter((_, j) => j !== i))}>Entfernen</button>
        </div>
      ))}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <select className="input" aria-label="Gerät für Aktion" value={dev} onChange={(e) => { setDev(e.target.value); setCmd(0); }}>
          <option value="">Gerät wählen …</option>
          {devices.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        {d && (
          <select className="input" aria-label="Befehl" value={cmd} onChange={(e) => setCmd(Number(e.target.value))}>
            {cmds.map((c, i) => <option key={c.label} value={i}>{c.label}</option>)}
          </select>
        )}
        <button type="button" className="chip" disabled={!d || !cmds[cmd]} onClick={() => { const c = cmds[cmd]; if (d && c) { onChange([...actions, { deviceId: d.id, cmd: c.cmd }]); setDev(''); } }}>Aktion hinzufügen</button>
      </div>
      {forRule && scenes.length > 0 && (
        <select className="input" aria-label="Szene als Aktion" value="" onChange={(e) => { if (e.target.value) onChange([...actions, { sceneId: e.target.value }]); }}>
          <option value="">Szene hinzufügen …</option>
          {scenes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
    </fieldset>
  );
}

function SceneSheet({ scene, onClose }: { scene: Scene | null; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const devices = useDevices();
  const [name, setName] = useState(scene?.name ?? '');
  const [actions, setActions] = useState<Action[]>(scene?.actions ?? []);
  const [err, setErr] = useState('');
  return (
    <Sheet label={scene ? 'Szene bearbeiten' : 'Neue Szene'} onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault(); setErr('');
        try {
          if (scene) await app.automations.updateScene(scene.id, { name, actions }, scene.version);
          else await app.automations.createScene({ name, actions });
          refresh(); toast('Szene gespeichert'); onClose();
        } catch (x) { setErr((x as Error).message); }
      }}>
        <div className="field"><label htmlFor="scn">Name</label><input id="scn" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Filmabend" /></div>
        <ActionEditor actions={actions} onChange={setActions} devices={devices.data ?? []} scenes={[]} forRule={false} />
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
        {scene && <button type="button" className="btn secondary" onClick={async () => { try { await app.automations.deleteScene(scene.id); refresh(); toast('Szene gelöscht'); onClose(); } catch (x) { setErr((x as Error).message); } }}>Löschen</button>}
      </form>
    </Sheet>
  );
}

function Rules() {
  const { app, tick, refresh } = useApp();
  const list = useAsync(async () => Promise.all((await app.automations.rules()).map(async (r) => ({ r, t: await app.automations.describeTrigger(r.trigger) }))), [tick]);
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<Rule | 'neu' | null>(null);
  const [warn, setWarn] = useState<{ rule: Rule; w: Warning[] } | null>(null);
  const toggle = async (r: Rule) => {
    const w = await app.automations.setEnabled(r.id, !r.enabled);
    if (w.length) setWarn({ rule: r, w });
    refresh();
  };
  return (
    <>
      <Section title="Regeln">
        {(list.data ?? []).map(({ r, t }) => (
          <div key={r.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
            <button type="button" style={{ all: 'unset', flex: 1, cursor: 'pointer' }} onClick={() => setOpen(r.id)}>
              <span style={{ display: 'block' }}>{r.name}</span>
              <span className="small muted" style={{ display: 'block' }}>{t}</span>
            </button>
            <button type="button" className={`chip ${r.enabled ? 'on' : ''}`} aria-pressed={Boolean(r.enabled)} aria-label={`Regel ${r.name} aktiv`} onClick={() => void toggle(r)}>{r.enabled ? 'Aktiv' : 'Aus'}</button>
          </div>
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch keine Regeln</span>} chevron={false} />}
      </Section>
      <button className="btn" onClick={() => setEdit('neu')}><Icon name="plus" size={18} /> Regel anlegen</button>
      {open && <RuleSheet id={open} onClose={() => setOpen(null)} onEdit={(r) => { setOpen(null); setEdit(r); }} />}
      {edit && <RuleEditor rule={edit === 'neu' ? null : edit} onClose={() => setEdit(null)} />}
      {warn && (
        <Sheet label="Warnungen" onClose={() => setWarn(null)}>
          <h2 style={{ margin: 0 }}>{warn.rule.name}</h2>
          <p className="small">Vor dem Aktivieren bitte prüfen:</p>
          <ul>{warn.w.map((w, i) => <li key={i}><strong>{w.kind === 'schleife' ? 'Schleife' : 'Konflikt'}:</strong> {w.text}</li>)}</ul>
          <p className="small muted">Der Schleifenschutz bricht Ketten nach 3 Regeln und bei mehr als 3 Auslösungen pro Minute ab.</p>
          <button className="btn" onClick={async () => { await app.automations.setEnabled(warn.rule.id, true, { acceptWarnings: true }); refresh(); setWarn(null); }}>Trotzdem aktivieren</button>
          <button className="btn secondary" onClick={() => setWarn(null)}>Nicht aktivieren</button>
        </Sheet>
      )}
    </>
  );
}

function RunList({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((h) => (
        <Row key={h.id} title={`${h.mode === 'trockenlauf' ? 'Trockenlauf' : 'Ausführung'} · ${h.trigger ?? ''}`}
          sub={[fmtDateTime(h.at), ...h.details.map((d) => `${d.device}: ${d.command} ${d.result === 'geplant' ? '(geplant)' : d.result === 'ok' ? '✓' : `– ${d.message ?? d.result}`}`)].join(' · ')}
          right={<span className={`badge ${badge(h.result)}`}>{RESULT[h.result]}</span>} chevron={false} />
      ))}
      {runs.length === 0 && <Row title={<span className="muted">Noch nichts</span>} chevron={false} />}
    </>
  );
}

function RuleSheet({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (r: Rule) => void }) {
  const { app, tick, refresh, toast } = useApp();
  const rule = useAsync(() => app.automations.rule(id), [tick, id]);
  const hist = useAsync(() => app.automations.history({ ruleId: id, limit: 10 }), [tick, id]);
  const r = rule.data;
  if (!r) return null;
  return (
    <Sheet label={r.name} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{r.name}</h2>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={async () => { const x = await app.automations.runRule(id, { dryRun: true }); refresh(); toast(`Trockenlauf: ${RESULT[x.result]}`); }}>Trockenlauf</button>
        <button type="button" className="chip" onClick={async () => { const x = await app.automations.runRule(id); refresh(); toast(`Ausgeführt: ${RESULT[x.result]}`); }}>Jetzt ausführen</button>
        <button type="button" className="chip" onClick={() => onEdit(r)}>Bearbeiten</button>
        <button type="button" className="chip" onClick={async () => { await app.automations.deleteRule(id); refresh(); toast('Regel gelöscht'); onClose(); }}>Löschen</button>
      </div>
      <Section title="Verlauf"><RunList runs={hist.data ?? []} /></Section>
      <button type="button" className="btn secondary" onClick={onClose}>Schließen</button>
    </Sheet>
  );
}

function RuleEditor({ rule, onClose }: { rule: Rule | null; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const devices = useDevices();
  const scenes = useAsync(() => app.automations.scenes(), [tick]);
  const [name, setName] = useState(rule?.name ?? '');
  const [type, setType] = useState<Trigger['type']>(rule?.trigger.type ?? 'zeit');
  const [time, setTime] = useState(rule?.trigger.type === 'zeit' ? rule.trigger.time : '07:00');
  const [days, setDays] = useState<number[]>(rule?.trigger.type === 'zeit' ? rule.trigger.days : [1, 2, 3, 4, 5]);
  const [dev, setDev] = useState(rule?.trigger.type === 'zustand' ? rule.trigger.deviceId : '');
  const [key, setKey] = useState(rule?.trigger.type === 'zustand' ? rule.trigger.key : '');
  const [op, setOp] = useState<Op>(rule?.trigger.type === 'zustand' ? rule.trigger.op : '=');
  const [val, setVal] = useState(rule?.trigger.type === 'zustand' ? String(rule.trigger.value) : 'true');
  const [presence, setPresence] = useState<'anwesend' | 'abwesend'>(rule?.trigger.type === 'anwesenheit' ? rule.trigger.status : 'abwesend');
  const win = rule?.conditions.find((c): c is Extract<Condition, { type: 'zeitfenster' }> => c.type === 'zeitfenster');
  const [useWin, setUseWin] = useState(Boolean(win));
  const [from, setFrom] = useState(win?.from ?? '06:00');
  const [to, setTo] = useState(win?.to ?? '22:00');
  const [actions, setActions] = useState<Action[]>(rule?.actions ?? []);
  const [err, setErr] = useState('');
  const d = (devices.data ?? []).find((x) => x.id === dev);
  const keys = d ? TRIGGER_KEYS[d.kind] : [];
  const k = keys.find((x) => x.key === key);
  useEffect(() => { if (d && !keys.some((x) => x.key === key) && keys[0]) { setKey(keys[0].key); setVal(keys[0].type === 'bool' ? 'true' : keys[0].options?.[0]?.[0] ?? ''); setOp('='); } }, [d, key, keys]);
  const trigger = (): Trigger => {
    if (type === 'zeit') return { type, time, days };
    if (type === 'manuell') return { type };
    if (type === 'anwesenheit') return { type, status: presence };
    const value: Value = k?.type === 'bool' ? val === 'true' : k?.type === 'number' ? Number(val.replace(',', '.')) : val;
    return { type, deviceId: dev, key, op: k?.type === 'number' ? op : '=', value };
  };
  return (
    <Sheet label={rule ? 'Regel bearbeiten' : 'Neue Regel'} onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault(); setErr('');
        const input = { name, trigger: trigger(), conditions: useWin ? [{ type: 'zeitfenster' as const, from, to }] : [], actions };
        try {
          if (rule) await app.automations.updateRule(rule.id, input, rule.version);
          else await app.automations.createRule(input);
          refresh(); toast('Regel gespeichert (noch nicht aktiv)'); onClose();
        } catch (x) { setErr((x as Error).message); }
      }}>
        <div className="field"><label htmlFor="rn">Name</label><input id="rn" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Morgenlicht" /></div>
        <div className="field"><label htmlFor="rt">Auslöser</label>
          <select id="rt" className="input" value={type} onChange={(e) => setType(e.target.value as Trigger['type'])}>
            <option value="zeit">Uhrzeit</option><option value="zustand">Gerätezustand</option><option value="anwesenheit">Anwesenheit</option><option value="manuell">nur von Hand</option>
          </select>
        </div>
        {type === 'anwesenheit' && (
          <div className="segmented" role="group" aria-label="Anwesenheit">
            <button type="button" className={presence === 'abwesend' ? 'on' : ''} aria-pressed={presence === 'abwesend'} onClick={() => setPresence('abwesend')}>Wohnung verlassen</button>
            <button type="button" className={presence === 'anwesend' ? 'on' : ''} aria-pressed={presence === 'anwesend'} onClick={() => setPresence('anwesend')}>Wohnung erreicht</button>
          </div>
        )}
        {type === 'zeit' && (
          <>
            <div className="field"><label htmlFor="rtime">Uhrzeit</label><input id="rtime" className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></div>
            <div className="row" style={{ gap: 4, flexWrap: 'wrap' }} role="group" aria-label="Wochentage">
              {DAYS.map(([n, l]) => <button key={n} type="button" className={`chip ${days.includes(n) ? 'on' : ''}`} aria-pressed={days.includes(n)} onClick={() => setDays(days.includes(n) ? days.filter((x) => x !== n) : [...days, n].sort())}>{l}</button>)}
            </div>
          </>
        )}
        {type === 'zustand' && (
          <>
            <div className="field"><label htmlFor="rdev">Gerät</label>
              <select id="rdev" className="input" value={dev} onChange={(e) => setDev(e.target.value)}>
                <option value="">Gerät wählen …</option>
                {(devices.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </div>
            {d && (
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <select className="input" aria-label="Zustand" value={key} onChange={(e) => setKey(e.target.value)}>{keys.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>
                {k?.type === 'number' && <select className="input" aria-label="Vergleich" value={op} onChange={(e) => setOp(e.target.value as Op)}><option value=">">über</option><option value="<">unter</option><option value="=">gleich</option></select>}
                {k?.type === 'bool' && <select className="input" aria-label="Wert" value={val} onChange={(e) => setVal(e.target.value)}><option value="true">ja</option><option value="false">nein</option></select>}
                {k?.type === 'number' && <input className="input" aria-label="Wert" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} />}
                {k?.type === 'text' && <select className="input" aria-label="Wert" value={val} onChange={(e) => setVal(e.target.value)}>{k.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
              </div>
            )}
          </>
        )}
        <label className="row" style={{ gap: 8, alignItems: 'center' }}><input type="checkbox" checked={useWin} onChange={(e) => setUseWin(e.target.checked)} /> Nur in einem Zeitfenster</label>
        {useWin && (
          <div className="row" style={{ gap: 8 }}>
            <input className="input" type="time" aria-label="Zeitfenster von" value={from} onChange={(e) => setFrom(e.target.value)} />
            <input className="input" type="time" aria-label="Zeitfenster bis" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        )}
        <ActionEditor actions={actions} onChange={setActions} devices={devices.data ?? []} scenes={scenes.data ?? []} forRule />
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function History() {
  const { app, tick } = useApp();
  const runs = useAsync(() => app.automations.history({ limit: 40 }), [tick]);
  return <Section title="Letzte Ausführungen"><RunList runs={runs.data ?? []} /></Section>;
}
