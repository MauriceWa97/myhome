import { SCENARIOS, type SimReport } from '../../sim/simulator';
import { useState } from 'react';
import { useApp } from '../AppContext';
import { Row, Section, TopBar, useAsync, fmtDateTime, Sheet } from '../components/common';
import { AREA_LABEL } from '../../core/modules/types';
import { logger } from '../../core/log';
import { saveFile, pickFile } from '../../platform/files';
import { readBackupHeader } from '../../core/backup/backupFormat';
import { parseRecoveryKey } from '../../core/crypto/keyring';
import { formatBytes, isStandalone, storageEstimate } from '../../platform/storage';
import { platformAuthenticatorAvailable } from '../../platform/passkey';
import { APP_VERSION, BUILD_TIME } from '../../app/version';
import { Diagnostics } from './Diagnostics';
import { ShortcutsPage } from './Shortcuts';
import type { BackupRecord } from '../../app/appService';

export function Settings({ page }: { page?: string }) {
  const { pop, push } = useApp();
  if (page === 'module') return <ModulesPage />;
  if (page === 'sicherheit') return <SecurityPage />;
  if (page === 'backup') return <BackupPage />;
  if (page === 'datenraum') return <DataspacePage />;
  if (page === 'papierkorb') return <TrashPage />;
  if (page === 'protokoll') return <LogPage />;
  if (page === 'diagnose') return <Diagnostics />;
  if (page === 'kurzbefehle') return <ShortcutsPage />;
  if (page === 'info') return <InfoPage />;
  const go = (p: string) => () => push({ kind: 'settings', page: p });
  return (
    <>
      <TopBar title="Einstellungen" large={false} onBack={pop} />
      <Section>
        <Row icon="grid" color="#5e5ce6" title="Module" onClick={go('module')} />
        <Row icon="shield" color="#30d158" title="Sicherheit & Face ID" onClick={go('sicherheit')} />
        <Row icon="backup" color="#0a84ff" title="Backup & Wiederherstellung" onClick={go('backup')} />
        <Row icon="flask" color="#ff375f" title="Datenraum & Simulation" onClick={go('datenraum')} />
        <Row icon="trash" color="#8e8e93" title="Papierkorb" onClick={go('papierkorb')} />
        <Row icon="link" color="#64d2ff" title="Kurzbefehle & Links" sub="Schnellerfassung über Siri, NFC, Kurzbefehle" onClick={go('kurzbefehle')} />
      </Section>
      <Section>
        <Row icon="list" color="#8e8e93" title="Fehlerprotokoll" onClick={go('protokoll')} />
        <Row icon="storage" color="#ff9f0a" title="Technik-Diagnose" sub="Tests für dieses iPhone" onClick={go('diagnose')} />
        <Row icon="info" color="#8e8e93" title="Über MyHome" onClick={go('info')} />
      </Section>
    </>
  );
}

function ModulesPage() {
  const { app, pop, refresh, toast } = useApp();
  const [, force] = useState(0);
  const groups = Object.entries(AREA_LABEL).map(([area, label]) => ({ area, label, mods: app.registry.all().filter((m) => m.area === area && m.nr > 0) }));
  function set(id: string, on: boolean) {
    try {
      const saved = app.setModuleEnabled(id, on);
      force((x) => x + 1);
      saved.then(refresh, (e: Error) => toast(`Speichern fehlgeschlagen: ${e.message}`));
    } catch (e) {
      toast((e as Error).message);
    }
  }
  return (
    <>
      <TopBar title="Module" large={false} onBack={pop} />
      <p className="footnote">Deaktivierte Module verschwinden aus Navigation, Dashboard, Suche und Hinweisen. Ihre Daten bleiben erhalten.</p>
      {groups.filter((g) => g.mods.length).map((g) => (
        <Section key={g.area} title={g.label}>
          {g.mods.map((m) => {
            const reason = app.registry.isEnabled(m.id) ? app.registry.canDisable(m.id) : null;
            return (
              <Row key={m.id} title={`${String(m.nr).padStart(2, '0')} · ${m.name}`} sub={reason ?? `Phase ${m.phase}`} chevron={false}
                right={<input type="checkbox" className="toggle" aria-label={m.name} checked={app.registry.isEnabled(m.id)} disabled={!!reason} onChange={(e) => set(m.id, e.target.checked)} />} />
            );
          })}
        </Section>
      ))}
    </>
  );
}

function SecurityPage() {
  const { app, pop, tick, refresh, toast, lockNow } = useApp();
  const keys = useAsync(() => app.keyring(), [tick]);
  const autoLock = useAsync(() => app.prodSettings.get<number>('security.autoLockSeconds', 60), [tick]);
  const avail = useAsync(platformAuthenticatorAvailable, []);
  const [ask, setAsk] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const hasFaceId = !!keys.data?.some((k) => k.kind === 'passkey');

  async function enable() {
    setBusy(true);
    try {
      await app.enableFaceId(pw);
      setAsk(false); setPw('');
      toast('Face ID eingerichtet');
      refresh();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title="Sicherheit" large={false} onBack={pop} />
      <Section title="Entsperren" footer={avail.data === false ? 'Face ID für Web-Apps ist auf diesem Gerät nicht verfügbar.' : 'Face ID nutzt einen Passkey mit Schlüsselableitung (PRF). Die Passphrase bleibt als Ersatz.'}>
        <Row title="Face ID" sub={hasFaceId ? 'eingerichtet' : 'nicht eingerichtet'} chevron={false}
          right={<input type="checkbox" className="toggle" aria-label="Face ID" checked={hasFaceId} disabled={avail.data === false}
            onChange={async (e) => { if (e.target.checked) setAsk(true); else { await app.disableFaceId(); refresh(); } }} />} />
        {(keys.data ?? []).map((k) => <Row key={k.id} title={k.label} sub={k.kind === 'passphrase' ? `Argon2id, ${Math.round((k.argon2?.memoryKiB ?? 0) / 1024)} MiB` : k.kind} chevron={false} />)}
      </Section>
      <Section title="Automatische Sperre" footer="Beim Wechsel in eine andere App wird MyHome nach dieser Zeit gesperrt; die Schlüssel werden aus dem Speicher entfernt.">
        <div className="row">
          <div className="segmented" style={{ flex: 1 }}>
            {[0, 60, 300, 900].map((s) => (
              <button key={s} className={autoLock.data === s ? 'on' : ''} onClick={async () => { await app.setAutoLockSeconds(s); refresh(); }}>
                {s === 0 ? 'Sofort' : `${s / 60} Min.`}
              </button>
            ))}
          </div>
        </div>
      </Section>
      <button className="btn secondary" style={{ marginTop: 24 }} onClick={lockNow}>Jetzt sperren</button>
      {ask && (
        <Sheet label="Face ID einrichten" onClose={() => setAsk(false)}>
          <form onSubmit={(e) => { e.preventDefault(); enable(); }}>
            <div className="field"><label htmlFor="pwf">Zur Bestätigung Passphrase eingeben</label>
              <input id="pwf" className="input" type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></div>
            <button className="btn" disabled={busy || !pw}>{busy ? 'Bitte warten …' : 'Face ID einrichten'}</button>
          </form>
        </Sheet>
      )}
    </>
  );
}

function BackupPage() {
  const { app, pop, tick, refresh, toast } = useApp();
  const history = useAsync(() => app.prodSettings.get<BackupRecord[]>('backup.history', []), [tick]);
  const [busy, setBusy] = useState(false);
  const [restore, setRestore] = useState<{ bytes: Uint8Array; mode: 'pruefen' | 'wiederherstellen' } | null>(null);

  async function create() {
    setBusy(true);
    try {
      const b = await app.createBackup();
      // Sofort-Prüfung: Kopf lesbar, Größe plausibel (volle Testentschlüsselung über „Backup prüfen“)
      readBackupHeader(b.bytes);
      const result = await saveFile(b.bytes, b.name);
      if (result === 'abgebrochen') { toast('Backup nicht gespeichert'); return; }
      await app.recordBackup({ at: b.header.createdAt, name: b.name, size: b.bytes.length, verified: false });
      toast('Backup erstellt – bitte in „Dateien“ (iCloud Drive) sichern');
      refresh();
    } catch (e) {
      logger.error('backup', 'fehlgeschlagen', (e as Error).name);
      toast(`Backup fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function choose(mode: 'pruefen' | 'wiederherstellen') {
    const f = await pickFile('.myhome-backup,application/octet-stream');
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    try {
      readBackupHeader(bytes);
      setRestore({ bytes, mode });
    } catch (e) {
      toast((e as Error).message);
    }
  }

  return (
    <>
      <TopBar title="Backup" large={false} onBack={pop} />
      <p className="footnote">Backups sind mit deinem Schlüssel verschlüsselt und lassen sich nur mit Passphrase oder Wiederherstellungsschlüssel öffnen. Automatische Cloud-Backups folgen nach Entscheidung E-06.</p>
      <button className="btn" disabled={busy} onClick={create}>{busy ? 'Erstelle Backup …' : 'Backup jetzt erstellen'}</button>
      <button className="btn secondary" onClick={() => choose('pruefen')}>Backup-Datei prüfen</button>
      <button className="btn danger" onClick={() => choose('wiederherstellen')}>Aus Backup wiederherstellen</button>
      <Section title="Verlauf">
        {(history.data ?? []).length === 0 && <div className="row muted">Noch keine Backups.</div>}
        {(history.data ?? []).map((h) => <Row key={h.at} title={fmtDateTime(h.at)} sub={`${h.name} · ${formatBytes(h.size)}`} chevron={false} right={h.verified ? <span className="badge ok">geprüft</span> : undefined} />)}
      </Section>
      {restore && <RestoreSheet {...restore} onClose={() => setRestore(null)} onDone={(msg) => { setRestore(null); toast(msg); refresh(); }} />}
    </>
  );
}

function RestoreSheet({ bytes, mode, onClose, onDone }: { bytes: Uint8Array; mode: 'pruefen' | 'wiederherstellen'; onClose: () => void; onDone: (msg: string) => void }) {
  const { app } = useApp();
  const { header } = readBackupHeader(bytes);
  const [kind, setKind] = useState<'passphrase' | 'recovery'>('passphrase');
  const [value, setValue] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function run() {
    setBusy(true); setErr('');
    try {
      const input = kind === 'passphrase' ? { kind, passphrase: value } as const : { kind, key: parseRecoveryKey(value) } as const;
      if (mode === 'pruefen') {
        const r = await app.verifyBackup(bytes, input);
        const hist = await app.prodSettings.get<BackupRecord[]>('backup.history', []);
        await app.prodSettings.set('backup.history', hist.map((h) => (h.at === header.createdAt ? { ...h, verified: true } : h)));
        onDone(`Backup in Ordnung: ${r.files.map((f) => `${f.name} (${formatBytes(f.size)})`).join(', ')}`);
      } else {
        await app.restoreBackup(bytes, input);
        onDone('Wiederherstellung abgeschlossen. Der vorherige Stand wurde lokal gesichert.');
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet label={mode === 'pruefen' ? 'Backup prüfen' : 'Wiederherstellen'} onClose={onClose}>
      <div className="group">
        <Row title="Erstellt" right={<span className="muted">{fmtDateTime(header.createdAt)}</span>} chevron={false} />
        <Row title="App-Version" right={<span className="muted">{header.appVersion}</span>} chevron={false} />
      </div>
      <div className="segmented" style={{ marginTop: 12 }}>
        <button className={kind === 'passphrase' ? 'on' : ''} onClick={() => setKind('passphrase')}>Passphrase</button>
        <button className={kind === 'recovery' ? 'on' : ''} onClick={() => setKind('recovery')}>Wiederherstellungsschlüssel</button>
      </div>
      <div className="field"><input className="input" aria-label="Schlüssel" type={kind === 'passphrase' ? 'password' : 'text'} value={value} onChange={(e) => setValue(e.target.value)} /></div>
      {mode === 'wiederherstellen' && (
        <label className="row" style={{ padding: '8px 0' }}>
          <input type="checkbox" className="toggle" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
          <span className="grow small">Aktuelle Daten durch dieses Backup ersetzen. Der jetzige Stand wird vorher lokal gesichert.</span>
        </label>
      )}
      {err && <div className="error">{err}</div>}
      <button className={mode === 'pruefen' ? 'btn' : 'btn danger'} disabled={busy || !value || (mode === 'wiederherstellen' && !confirm)} onClick={run}>
        {busy ? 'Bitte warten …' : mode === 'pruefen' ? 'Prüfen' : 'Wiederherstellen'}
      </button>
    </Sheet>
  );
}

function DataspacePage() {
  const { app, pop, refresh, toast } = useApp();
  const [confirm, setConfirm] = useState(false);
  const sim = app.dataspace === 'simulation';
  async function switchTo() {
    await app.switchDataspace(sim ? 'produktiv' : 'simulation');
    setConfirm(false);
    refresh();
    toast(sim ? 'Zurück bei deinen persönlichen Daten' : 'Simulationsraum aktiv');
  }
  return (
    <>
      <TopBar title="Datenraum" large={false} onBack={pop} />
      <Section footer="Der Simulationsraum ist eine eigene, getrennte Datenbank für Tests ohne echte Geräte. Simulationsdaten gelangen nie in deine persönlichen Daten und nie in Backups.">
        <Row title="Aktiver Datenraum" right={<span className={`badge ${sim ? 'crit' : 'ok'}`}>{sim ? 'Simulation' : 'Persönlich'}</span>} chevron={false} />
      </Section>
      {sim && <SimulatorSection />}
      <button className={sim ? 'btn' : 'btn danger'} style={{ marginTop: 20 }} onClick={() => setConfirm(true)}>{sim ? 'Zu persönlichen Daten wechseln' : 'Simulationsraum öffnen'}</button>
      {confirm && (
        <Sheet label="Datenraum wechseln" onClose={() => setConfirm(false)}>
          <p>{sim ? 'Simulationsraum verlassen und persönliche Daten öffnen?' : 'In den Simulationsraum wechseln? Alles, was du dort anlegst, ist als Simulation gekennzeichnet.'}</p>
          <button className="btn" onClick={switchTo}>Wechseln</button>
          <button className="btn secondary" onClick={() => setConfirm(false)}>Abbrechen</button>
        </Sheet>
      )}
    </>
  );
}

function SimulatorSection() {
  const { app, refresh, toast } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<SimReport | null>(null);
  const [err, setErr] = useState('');
  async function run(id: string) {
    setBusy(id); setErr('');
    try { const r = await app.simulator.run(id, new Date()); setReport(r); refresh(); toast('Simulation erzeugt'); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  }
  return (
    <>
      <Section title="Simulator" footer="Erzeugt mit festem Startwert immer dieselben Daten: Wohnung, Räume, Zähler mit Ablesungen, Tarife und Raumklima, alle mit Herkunft „simuliert“. Danach findest du sie unter Zuhause. Läuft nur hier im Simulationsraum.">
        {SCENARIOS.map((sc) => (
          <Row key={sc.id} title={sc.name} sub={sc.description} right={busy === sc.id ? <span className="badge">läuft …</span> : undefined} onClick={busy ? undefined : () => void run(sc.id)} />
        ))}
      </Section>
      {err && <div className="error" role="alert">{err}</div>}
      <button className="btn secondary" disabled={!!busy} onClick={async () => { await app.simulator.clear(); refresh(); setReport(null); toast('Simulationsdaten geleert'); }}>Simulationsdaten leeren</button>
      {report && (
        <Sheet label="Simulationsbericht" onClose={() => setReport(null)}>
          <h2 style={{ margin: 0 }}>{report.scenario}</h2>
          <p className="small muted">{report.rooms} Räume · {report.meters} Zähler · {report.meterReadings} Zählerstände · {report.tariffs} Tarife · {report.climateReadings} Raumklima-Werte</p>
          {report.faults.length > 0 && (
            <Section title="Fehlerfälle">
              {report.faults.map((f) => (
                <Row key={f.fault} title={`${FAULT_LABEL[f.fault]}: ${f.caught ? 'abgefangen' : 'nicht abgefangen'}`} sub={f.message} right={<span className={`badge ${f.caught ? 'ok' : 'crit'}`}>{f.caught ? 'ok' : 'Fehler'}</span>} chevron={false} />
              ))}
            </Section>
          )}
          <button className="btn" onClick={() => setReport(null)}>Schließen</button>
        </Sheet>
      )}
    </>
  );
}
const FAULT_LABEL = { sprung: 'Tippfehler (Sprung)', ruecksetzung: 'Zähler zurückgesetzt', unplausibel: '−40 °C im Wohnzimmer', zukunft: 'Datum in der Zukunft' } as const;

function TrashPage() {
  const { app, pop, tick, refresh, toast } = useApp();
  const items = useAsync(() => app.store.trash(), [tick]);
  return (
    <>
      <TopBar title="Papierkorb" large={false} onBack={pop} />
      <p className="footnote">Einträge werden nach 30 Tagen endgültig gelöscht.</p>
      <Section>
        {(items.data ?? []).length === 0 && <div className="row muted">Der Papierkorb ist leer.</div>}
        {(items.data ?? []).map((t) => (
          <Row key={t.table + t.id} title={t.title || '(ohne Titel)'} sub={`${t.label} · gelöscht ${fmtDateTime(t.deleted_at)}`} chevron={false}
            right={<>
              <button className="iconbtn" onClick={async () => { await app.restore(t.table, t.id); refresh(); toast('Wiederhergestellt'); }}>Wiederherstellen</button>
              <button className="iconbtn" style={{ color: 'var(--crit)' }} onClick={async () => { await app.purge(t.table, t.id); refresh(); }}>Löschen</button>
            </>} />
        ))}
      </Section>
    </>
  );
}

function LogPage() {
  const { pop } = useApp();
  const entries = useAsync(() => logger.entries(), []);
  return (
    <>
      <TopBar title="Fehlerprotokoll" large={false} onBack={pop} />
      <p className="footnote">Das Protokoll enthält keine persönlichen Inhalte, nur technische Ereignisse.</p>
      <Section>
        {(entries.data ?? []).map((e, i) => (
          <Row key={i} title={`${e.module}: ${e.event}`} sub={`${fmtDateTime(e.at)}${e.detail ? ' · ' + e.detail : ''}`} chevron={false}
            right={<span className={`badge ${e.level === 'fehler' ? 'crit' : e.level === 'warnung' ? 'warn' : ''}`}>{e.level}</span>} />
        ))}
      </Section>
    </>
  );
}

function InfoPage() {
  const { app, pop } = useApp();
  const info = useAsync(() => app.dbInfo, []);
  const est = useAsync(storageEstimate, []);
  return (
    <>
      <TopBar title="Über MyHome" large={false} onBack={pop} />
      <Section>
        <Row title="Version" right={<span className="muted">{APP_VERSION}</span>} chevron={false} />
        <Row title="Build" right={<span className="muted small">{fmtDateTime(BUILD_TIME)}</span>} chevron={false} />
        <Row title="SQLite" right={<span className="muted">{info.data?.sqliteVersion}</span>} chevron={false} />
        <Row title="Speicher" right={<span className="muted">{info.data?.vfs}{info.data?.persistent ? '' : ' (flüchtig!)'}</span>} chevron={false} />
        <Row title="Belegt" right={<span className="muted">{est.data ? `${formatBytes(est.data.usage)} von ${formatBytes(est.data.quota)}` : '–'}</span>} chevron={false} />
        <Row title="Als App installiert" right={<span className="muted">{isStandalone() ? 'ja' : 'nein'}</span>} chevron={false} />
      </Section>
    </>
  );
}
