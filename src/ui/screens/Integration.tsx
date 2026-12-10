import { useState } from 'react';
import { useApp } from '../AppContext';
import { Row, Section, TopBar, useAsync, fmtDateTime, localToday } from '../components/common';
import { QuickLinkSheet, describe } from './QuickLink';
import { FIELDS, type Typ } from './Shortcuts';
import { QUICK_TYPE_LABEL, type QuickIntent } from '../../core/quickLink';
import { TAG_ACTION_TYPES, tagCommand, tagIntent } from '../../core/nfc';
import { SOURCE_LABEL, type PresencePrefs } from '../../core/presence';
import { QUICK_ACTIONS, type WidgetPrivacy } from '../../core/widgetData';
import { saveFile } from '../../platform/files';
import { CONN_LABEL, ROUTE_LABEL, VIA_LABEL, type Route, type Via } from '../../modules/devices/remote';

const copyText = async (s: string, toast: (m: string) => void, ok: string) => {
  try { await navigator.clipboard.writeText(s); toast(ok); } catch { toast('Kopieren nicht möglich'); }
};

/** NFC-Tags (11.6): Zuordnungen verwalten, simulieren, Verlauf. */
export function NfcPage() {
  const { app, pop, tick, refresh, toast } = useApp();
  const today = localToday();
  const tags = useAsync(() => app.nfc.list(today), [tick]);
  const log = useAsync(() => app.nfc.log(), [tick]);
  const [run, setRun] = useState<QuickIntent | null>(null);
  const [name, setName] = useState('');
  const [typ, setTyp] = useState<Typ>('einkauf');
  const [vals, setVals] = useState<Record<string, string>>({});
  const types = TAG_ACTION_TYPES.filter((t): t is Typ => t in FIELDS);
  async function create() {
    try {
      await app.nfc.create(name, { typ, ...Object.fromEntries(FIELDS[typ].map(([k]) => [k, vals[`${typ}.${k}`] ?? ''])) }, today);
      setName(''); setVals({}); refresh(); toast('Tag angelegt – jetzt in Kurzbefehle verknüpfen');
    } catch (e) { toast((e as Error).message); }
  }
  async function simulate(id: string) {
    try { const r = await app.nfc.resolve(id, today, { simulated: true }); setRun(r.intent); refresh(); } catch (e) { toast((e as Error).message); }
  }
  return (
    <>
      <TopBar title="NFC-Tags" large={false} onBack={pop} />
      <p className="footnote">Safari kann NFC nicht lesen; die App Kurzbefehle schon. Pro Tag eine persönliche Automation „NFC“: Tag scannen → Aktion „Text“ mit dem Befehl des Tags → „In Zwischenablage kopieren“ → MyHome öffnen → + → „Aus Kurzbefehl einfügen“. Auf dem Tag wird nichts gespeichert; MyHome führt nichts ohne deine Bestätigung aus. Reale Tests mit Tags folgen nach Freigabe.</p>
      <Section title="Deine Tags">
        {tags.data?.length === 0 && <div className="row muted">Noch keine Tags.</div>}
        {(tags.data ?? []).map((t) => {
          let label = '';
          try { label = describe(tagIntent(t, today)); } catch { label = 'ungültig'; }
          return (
            <div key={t.id} className="row" style={{ flexWrap: 'wrap' }} data-testid="nfc-tag">
              <div className="grow"><div>{t.name}</div><div className="sub">{label}{t.lastUsedAt ? ` · zuletzt ${fmtDateTime(t.lastUsedAt)}` : ''}</div></div>
              <div style={{ display: 'flex', gap: 6, width: '100%', marginTop: 6, flexWrap: 'wrap' }}>
                <button className="chip" onClick={() => void simulate(t.id)}>Simulieren</button>
                <button className="chip" onClick={() => void copyText(tagCommand(t.id), toast, 'Befehl kopiert')}>Befehl kopieren</button>
                <button className="chip" aria-label={`Tag ${t.name} löschen`} onClick={async () => { await app.nfc.remove(t.id, today); refresh(); }}>Löschen</button>
              </div>
            </div>
          );
        })}
      </Section>
      <Section title="Neues Tag">
        <div style={{ padding: '8px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="field"><label htmlFor="nfc-name">Name</label><input id="nfc-name" className="input" placeholder="z. B. Waschmaschine" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label htmlFor="nfc-typ">Aktion</label>
            <select id="nfc-typ" className="input" value={typ} onChange={(e) => setTyp(e.target.value as Typ)}>
              {types.map((t) => <option key={t} value={t}>{QUICK_TYPE_LABEL[t]}</option>)}
            </select>
          </div>
          {FIELDS[typ].map(([k, label, hint]) => (
            <div className="field" key={`${typ}.${k}`}><label htmlFor={`nfc-${k}`}>{label}</label>
              <input id={`nfc-${k}`} className="input" placeholder={hint} value={vals[`${typ}.${k}`] ?? ''} onChange={(e) => setVals({ ...vals, [`${typ}.${k}`]: e.target.value })} />
            </div>
          ))}
          <button className="btn" disabled={!name.trim()} onClick={() => void create()}>Tag anlegen</button>
          <span className="small muted">Beispiele: Waschmaschine → Öffnen „waesche“ · Kühlschrank → Öffnen „vorraete“ · Wohnungstür → Anwesenheit „abwesend“ · Stromzähler → Zählerstand „Strom“ · Bad → Öffnen „putzen“.</span>
        </div>
      </Section>
      <Section title="Verlauf">
        {(log.data ?? []).length === 0 && <div className="row muted">Noch nichts ausgelöst.</div>}
        {(log.data ?? []).slice(0, 20).map((e, i) => <Row key={i} title={e.name} sub={`${fmtDateTime(e.at)} · ${e.result}${e.note ? ` · ${e.note}` : ''}`} chevron={false} />)}
      </Section>
      {run && <QuickLinkSheet intent={run} source="nfc" onClose={() => { setRun(null); refresh(); }} />}
    </>
  );
}

/** Anwesenheit (11.7): Status, manuelle Steuerung, Einstellungen, einmalige Standortprüfung, Verlauf. */
export function PresencePage() {
  const { app, pop, tick, refresh, toast, push } = useApp();
  const state = useAsync(() => app.presence.state(), [tick]);
  const prefs = useAsync(() => app.presence.prefs(), [tick]);
  const log = useAsync(() => app.presence.log(), [tick]);
  const [local, setLocal] = useState<PresencePrefs | null>(null);
  const p = local ?? prefs.data;
  const sim = app.dataspace === 'simulation';
  const set = async (patch: Partial<PresencePrefs>) => { if (p) setLocal({ ...p, ...patch }); setLocal(await app.presence.setPrefs(patch)); };
  const report = async (status: 'anwesend' | 'abwesend', source: 'manuell' | 'simuliert') => {
    const r = await app.presence.report(status, source);
    refresh();
    toast(r.result === 'uebernommen' ? (status === 'abwesend' ? 'Abwesend' : 'Zu Hause') : r.result === 'wartet' ? `Wartet: ${r.note}` : r.result === 'unveraendert' ? 'Unverändert' : `Verworfen: ${r.note}`);
  };
  const locate = (fn: (pos: GeolocationPosition) => Promise<void>) => {
    if (!navigator.geolocation) { toast('Standort ist hier nicht verfügbar'); return; }
    navigator.geolocation.getCurrentPosition((pos) => { void fn(pos); }, (e) => toast(e.code === 1 ? 'Standortzugriff abgelehnt' : 'Standort nicht ermittelbar'), { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  };
  const s = state.data;
  return (
    <>
      <TopBar title="Anwesenheit" large={false} onBack={pop} />
      {s && (
        <Section title="Status" footer="MyHome verfolgt deinen Standort nicht. Wechsel kommen von dir, aus einem Kurzbefehl (Standort-Automation „Ankommen/Verlassen“ von iOS übergibt nur den Status) oder später aus Home Assistant.">
          <Row title="Aktuell" chevron={false} right={<span className={`badge ${s.status === 'anwesend' ? 'ok' : s.status === 'abwesend' ? 'warn' : ''}`} data-testid="anwesenheit-status">{s.status === 'anwesend' ? 'zu Hause' : s.status === 'abwesend' ? 'unterwegs' : 'unbekannt'}</span>} />
          {s.since && <Row title="Seit" chevron={false} right={<span className="small muted">{fmtDateTime(s.since)}{s.source ? ` · ${SOURCE_LABEL[s.source]}` : ''}</span>} />}
          {s.pending && <Row title="Wartet" chevron={false} right={<span className="small muted">{s.pending.status} ab {fmtDateTime(s.pending.due)}</span>} />}
        </Section>
      )}
      <div style={{ display: 'flex', gap: 8, margin: '0 16px' }}>
        <button className="btn" onClick={() => void report('anwesend', 'manuell')}>Ich bin zu Hause</button>
        <button className="btn secondary" onClick={() => void report('abwesend', 'manuell')}>Ich bin weg</button>
      </div>
      {sim && (
        <Section title="Simulation" footer="Wie ein Kurzbefehl, mit Wartezeit und Flatterschutz. Nur im Simulationsraum.">
          <div style={{ display: 'flex', gap: 8, padding: '8px 16px' }}>
            <button className="chip" onClick={() => void report('abwesend', 'simuliert')}>Verlassen simulieren</button>
            <button className="chip" onClick={() => void report('anwesend', 'simuliert')}>Ankommen simulieren</button>
            <button className="chip" onClick={async () => { if (await app.presence.tick(new Date(Date.now() + 61 * 60_000))) refresh(); else toast('Nichts wartet'); }}>Wartezeit überspringen</button>
          </div>
        </Section>
      )}
      <Section title="Regeln" footer="Abwesenheit kann Szenen auslösen (Heizung absenken, Licht aus, Steckdosen aus, Saugroboter). Echte Geräte schaltet MyHome erst nach Freigabe F-HW-1.">
        <Row icon="flask" color="#bf5af2" title="Automatisierungen öffnen" sub="Auslöser „Anwesenheit“ wählen" onClick={() => push({ kind: 'module', id: 'smarthome.automations' })} />
      </Section>
      {p && (
        <Section title="Schutz vor Fehlauslösung">
          <NumRow label="Verlassen wirksam nach (Min.)" value={p.leaveDelayMin} min={0} max={60} onChange={(v) => void set({ leaveDelayMin: v })} />
          <NumRow label="Ankommen wirksam nach (Min.)" value={p.arriveDelayMin} min={0} max={60} onChange={(v) => void set({ arriveDelayMin: v })} />
          <NumRow label="Mindestabstand zwischen Wechseln (Min.)" value={p.minSwitchMin} min={0} max={120} onChange={(v) => void set({ minSwitchMin: v })} />
        </Section>
      )}
      {p && (
        <Section title="Wohnungsstandort (optional)" footer="Nur für die einmalige Prüfung auf Tipp. Gespeichert wird der Wohnungsstandort (gerundet auf etwa 10 m), nie deine Positionen unterwegs.">
          <Row title="Standort" chevron={false} right={<span className="small muted">{p.home ? 'hinterlegt' : 'nicht hinterlegt'}</span>} />
          <NumRow label="Radius (m)" value={p.radiusM} min={50} max={2000} onChange={(v) => void set({ radiusM: v })} />
          <div style={{ display: 'flex', gap: 8, padding: '8px 16px', flexWrap: 'wrap' }}>
            <button className="chip" onClick={() => locate(async (pos) => { await set({ home: { lat: pos.coords.latitude, lon: pos.coords.longitude } }); toast('Wohnungsstandort gespeichert'); })}>Hier ist meine Wohnung</button>
            {p.home && <button className="chip" onClick={() => locate(async (pos) => { const r = await app.presence.checkPosition({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracyM: pos.coords.accuracy }); refresh(); toast(r?.result === 'verworfen' ? `Keine Änderung: ${r.note}` : `Geprüft: ${r?.status}`); })}>Standort jetzt prüfen</button>}
            {p.home && <button className="chip" onClick={() => void set({ home: null })}>Standort entfernen</button>}
          </div>
        </Section>
      )}
      <Section title="Kurzbefehle" footer="In Kurzbefehle → Automation → „Ankommen“ bzw. „Verlassen“ (Ort: deine Wohnung, „Sofort ausführen“): Text mit dem Befehl → In Zwischenablage kopieren → MyHome öffnen. Zuverlässiger ohne Öffnen der App: später über die Home-Assistant-App (Zonen).">
        <div style={{ display: 'flex', gap: 8, padding: '8px 16px', flexWrap: 'wrap' }}>
          <button className="chip" onClick={() => void copyText('myhome:typ=anwesenheit&status=abwesend', toast, 'Befehl „Verlassen“ kopiert')}>Befehl „Verlassen“ kopieren</button>
          <button className="chip" onClick={() => void copyText('myhome:typ=anwesenheit&status=anwesend', toast, 'Befehl „Ankommen“ kopiert')}>Befehl „Ankommen“ kopieren</button>
        </div>
      </Section>
      <Section title="Verlauf">
        {(log.data ?? []).length === 0 && <div className="row muted">Noch keine Wechsel.</div>}
        {(log.data ?? []).slice(0, 20).map((e, i) => <Row key={i} title={`${e.status} · ${SOURCE_LABEL[e.source]}`} sub={`${fmtDateTime(e.at)} · ${e.result}${e.note ? ` · ${e.note}` : ''}`} chevron={false} />)}
      </Section>
    </>
  );
}

function NumRow({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  return (
    <label className="row">
      <span className="grow">{label}</span>
      <input className="input" style={{ width: 72, textAlign: 'right' }} inputMode="numeric" aria-label={label} value={v} onChange={(e) => setV(e.target.value)}
        onBlur={() => { const n = Number(v); if (Number.isInteger(n) && n >= min && n <= max) onChange(n); else setV(String(value)); }} />
    </label>
  );
}

/** Widgets (11.5): Vorschau, Datenschutz-Stufe, Momentaufnahme für Widget-Apps – ausdrücklich Ersatzlösung. */
export function WidgetsPage() {
  const { app, pop, toast } = useApp();
  const [privacy, setPrivacy] = useState<WidgetPrivacy>('neutral');
  const snap = useAsync(() => app.widgetSnapshot(privacy), [privacy]);
  const s = snap.data;
  async function exportJson() {
    if (!s) return;
    const r = await saveFile(new TextEncoder().encode(JSON.stringify(s, null, 2)), 'myhome-widget.json', 'application/json');
    if (r !== 'abgebrochen') toast('Momentaufnahme gesichert');
  }
  return (
    <>
      <TopBar title="Widgets" large={false} onBack={pop} />
      <p className="footnote"><b>Ersatzlösung:</b> iOS erlaubt Web-Apps keine Widgets auf Home- oder Sperrbildschirm; dafür braucht es eine native App (gesonderte Freigabe). Möglich sind: das Kurzbefehle-Widget für Schnellzugriffe und eine Momentaufnahme für eine kostenlose Widget-App. Die Vorschau zeigt, was ein Widget anzeigen würde.</p>
      <div className="segmented" role="group" aria-label="Datenschutz" style={{ margin: '8px 16px' }}>
        <button className={privacy === 'neutral' ? 'on' : ''} aria-pressed={privacy === 'neutral'} onClick={() => setPrivacy('neutral')}>Ohne Beträge und Namen</button>
        <button className={privacy === 'detailliert' ? 'on' : ''} aria-pressed={privacy === 'detailliert'} onClick={() => setPrivacy('detailliert')}>Ausführlich</button>
      </div>
      {privacy === 'detailliert' && <p className="footnote" role="alert">Ausführlich zeigt Beträge, Aufgaben und Artikel. Auf dem Sperrbildschirm und in iCloud wären sie für andere lesbar.</p>}
      <div className="grid" style={{ margin: '8px 0' }} data-testid="widget-vorschau">
        {s && ([s.finanzen, s.organisation, s.haushalt, s.smarthome].filter(Boolean) as { title: string; lines: string[] }[]).map((w) => (
          <div key={w.title} className="tile">
            <h3>{w.title}</h3>
            {w.lines.map((l, i) => <div key={i} className="small">{l}</div>)}
          </div>
        ))}
        {s && (
          <div className="tile">
            <h3>{s.schnellzugriff.title}</h3>
            {s.schnellzugriff.actions.map((a) => <div key={a.label} className="small">{a.label}</div>)}
          </div>
        )}
      </div>
      {s && <p className="footnote">{s.note}</p>}
      <Section title="Schnellzugriff-Widget (Kurzbefehle)" footer="Lege die Kurzbefehle aus der Anleitung an (Ausgabe erfassen, Aufgabe erstellen, Einkaufsliste öffnen, MyHome öffnen) und füge auf dem Home-Bildschirm das Widget „Kurzbefehle“ hinzu. Ein Tipp legt den Befehl in die Zwischenablage und öffnet MyHome.">
        {QUICK_ACTIONS.map((a) => <Row key={a.label} title={a.label} sub={a.command} chevron={false} right={<button className="chip" onClick={() => void copyText(a.command, toast, 'Befehl kopiert')}>Kopieren</button>} />)}
      </Section>
      <Section title="Momentaufnahme für Widget-Apps" footer="Datei „myhome-widget.json“ (Format myhome-widget/1) in iCloud Drive sichern; eine kostenlose Widget-App wie Scriptable kann sie anzeigen (Vorlage in docs/WIDGETS.md). Sie aktualisiert sich nicht von selbst. Die gleiche Schnittstelle kann eine spätere native App nutzen.">
        <button className="btn" style={{ margin: '8px 16px', width: 'calc(100% - 32px)' }} disabled={!s} onClick={() => void exportJson()}>Momentaufnahme sichern</button>
      </Section>
    </>
  );
}

/** Fernzugriff (11.9): Adressen für Heimnetz und unterwegs, Status. Verbindung erst nach Freigabe F-HW-1. */
export function RemotePage() {
  const { app, pop, tick, refresh, toast } = useApp();
  const profiles = useAsync(() => app.remoteProfiles(), [tick]);
  const status = app.remoteStatus();
  return (
    <>
      <TopBar title="Fernzugriff" onBack={pop} />
      <Section title="Status" footer="MyHome verbindet sich erst mit Home Assistant, wenn du reale Geräte freigibst (F-HW-1). Dann wird zuerst die Heimnetz-Adresse versucht, unterwegs die zweite; bei Abbruch verbindet die App mit wachsenden Wartezeiten neu.">
        <Row title="Home Assistant" sub={status.route ? ROUTE_LABEL[status.route] : 'kein Weg aktiv'} chevron={false} right={<span className="badge" data-testid="fern-status">{CONN_LABEL[status.state]}</span>} />
      </Section>
      {profiles.data && (['lokal', 'fern'] as Route[]).map((r) => <RouteForm key={`${r}:${profiles.data?.find((p) => p.route === r)?.url ?? ''}`} route={r} current={profiles.data?.find((p) => p.route === r) ?? null} onSaved={(m) => { refresh(); toast(m); }} app={app} />)}
      <Section title="Sicherheit">
        <p className="small" style={{ margin: '8px 16px' }}>Nur https-Adressen (die App läuft über HTTPS). Zugangsdaten gehören nie in die Adresse; der Zugangstoken wird erst nach der Freigabe abgefragt und nur im verschlüsselten Datenbestand gehalten. Empfohlen ist Tailscale: Home Assistant bleibt aus dem Internet unerreichbar, nur deine Geräte sehen es (Entscheidungsvorlage Fernzugriff, E-10 offen). Ein Tunnel oder VPN wird nicht von MyHome eingerichtet.</p>
      </Section>
    </>
  );
}

function RouteForm({ route, current, onSaved, app }: { route: Route; current: { url: string; via: Via } | null; onSaved: (m: string) => void; app: ReturnType<typeof useApp>['app'] }) {
  const [url, setUrl] = useState(current?.url ?? '');
  const [via, setVia] = useState<Via>(current?.via ?? (route === 'lokal' ? 'heimnetz' : 'tailscale'));
  const [err, setErr] = useState<string | null>(null);
  const id = `fern-${route}`;
  return (
    <Section title={ROUTE_LABEL[route]}>
      <div style={{ padding: '0 16px' }}>
        <div className="field"><label htmlFor={`${id}-url`}>Adresse {ROUTE_LABEL[route]}</label>
          <input id={`${id}-url`} className="input" inputMode="url" autoCapitalize="off" placeholder={route === 'lokal' ? 'https://homeassistant.local:8123' : 'https://ha.dein-netz.ts.net'} value={url} onChange={(e) => { setUrl(e.target.value); setErr(null); }} /></div>
        <div className="field"><label htmlFor={`${id}-via`}>Verbindungsweg {ROUTE_LABEL[route]}</label>
          <select id={`${id}-via`} className="input" value={via} onChange={(e) => setVia(e.target.value as Via)}>
            {(Object.keys(VIA_LABEL) as Via[]).map((v) => <option key={v} value={v}>{VIA_LABEL[v]}</option>)}
          </select></div>
        {err && <p className="small" role="alert" style={{ color: 'var(--crit)' }}>{err}</p>}
        <div className="row" style={{ gap: 8, margin: '8px 0' }}>
          <button type="button" className="btn" style={{ width: 'auto' }} onClick={async () => { try { await app.setRemoteProfile(route, { url, via }); onSaved('Adresse gespeichert'); } catch (e) { setErr((e as Error).message); } }}>Speichern</button>
          {current && <button type="button" className="btn secondary" style={{ width: 'auto' }} onClick={async () => { await app.setRemoteProfile(route, null); setUrl(''); onSaved('Adresse entfernt'); }}>Entfernen</button>}
        </div>
      </div>
    </Section>
  );
}
