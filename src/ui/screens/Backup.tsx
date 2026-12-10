import { useState } from 'react';
import { useApp } from '../AppContext';
import { Row, Section, TopBar, useAsync, fmtDateTime, Sheet } from '../components/common';
import { logger } from '../../core/log';
import { saveFile, pickFile } from '../../platform/files';
import { readBackupHeader } from '../../core/backup/backupFormat';
import { parseRecoveryKey } from '../../core/crypto/keyring';
import { formatBytes } from '../../platform/storage';
import { REASON_LABEL, type AutoBackupPrefs, type BackupHealth, type BackupInterval } from '../../core/backup/autoBackup';
import type { BackupRecord } from '../../app/appService';

const HEALTH: Record<BackupHealth, { label: string; cls: string }> = {
  ok: { label: 'Aktuell', cls: 'ok' },
  'extern-faellig': { label: 'iCloud-Kopie fällig', cls: 'warn' },
  veraltet: { label: 'Überfällig', cls: 'warn' },
  fehler: { label: 'Fehler', cls: 'crit' },
  keine: { label: 'Keine Sicherung', cls: 'crit' },
};
const INTERVALS: { v: BackupInterval; label: string }[] = [{ v: 'taeglich', label: 'Täglich' }, { v: 'woechentlich', label: 'Wöchentlich' }, { v: 'manuell', label: 'Nur manuell' }];

const ago = (days: number | null) => (days === null ? 'noch nie' : days < 1 / 24 ? 'gerade eben' : days < 1 ? `vor ${Math.round(days * 24)} Std.` : `vor ${Math.floor(days)} Tagen`);

export function BackupPage() {
  const { app, pop, tick, refresh, toast } = useApp();
  const history = useAsync(() => app.prodSettings.get<BackupRecord[]>('backup.history', []), [tick]);
  const status = useAsync(() => app.backupStatus(), [tick]);
  const prefs = useAsync(() => app.autoBackup.prefs(), [tick]);
  const state = useAsync(() => app.autoBackup.state(), [tick]);
  const reminder = useAsync(async () => (await app.assistant.prefs()).params['core.backup-alt']?.tage ?? 7, [tick]);
  const [busy, setBusy] = useState<string | null>(null);
  const [restore, setRestore] = useState<{ bytes: Uint8Array; mode: 'pruefen' | 'wiederherstellen' } | null>(null);

  async function guard(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try { await fn(); } catch (e) {
      logger.error('backup', 'fehlgeschlagen', (e as Error).message);
      toast(`Fehlgeschlagen: ${(e as Error).message}`);
    } finally { setBusy(null); refresh(); }
  }

  /** Datei über das Teilen-Blatt sichern und als iCloud-Kopie vermerken. */
  async function exportBytes(bytes: Uint8Array, name: string, at: string, autoId?: string) {
    const result = await saveFile(bytes, name);
    if (result === 'abgebrochen') { toast('Nicht gespeichert'); return; }
    await app.recordBackup({ at, name, size: bytes.length, verified: !!autoId });
    if (autoId) await app.autoBackup.markExported(autoId);
    toast('Gesichert – bitte in „Dateien“ → iCloud Drive ablegen');
  }

  const create = () => guard('erstellen', async () => {
    const b = await app.createBackup();
    readBackupHeader(b.bytes);
    await exportBytes(b.bytes, b.name, b.header.createdAt);
  });
  const exportLatest = (id?: string) => guard('export', async () => {
    const f = await app.autoBackupFile(id);
    const entry = (await app.autoBackup.state()).entries.find((e) => e.id === f.id)!;
    await exportBytes(f.bytes, f.name, entry.at, f.id);
  });
  const runNow = () => guard('auto', async () => {
    const e = await app.autoBackup.maybeRun('manuell');
    toast(e ? `Sicherung erstellt und geprüft (${formatBytes(e.size)})` : 'Keine Sicherung nötig');
  });
  const check = (id: string) => guard('pruefen', async () => {
    await app.autoBackup.check(id);
    toast('Sicherung vollständig geprüft: in Ordnung');
  });
  const restoreAuto = (id: string) => guard('lesen', async () => {
    const { bytes } = await app.autoBackup.read(id);
    setRestore({ bytes, mode: 'wiederherstellen' });
  });
  const [localPrefs, setLocalPrefs] = useState<AutoBackupPrefs | null>(null);
  async function setPref(patch: Partial<AutoBackupPrefs>) {
    if (prefs.data) setLocalPrefs({ ...(localPrefs ?? prefs.data), ...patch });
    setLocalPrefs(await app.autoBackup.setPrefs(patch));
  }
  async function setReminder(v: number) {
    try { await app.assistant.setParam('core.backup-alt', 'tage', v); refresh(); } catch (e) { toast((e as Error).message); }
  }

  async function choose(mode: 'pruefen' | 'wiederherstellen') {
    const f = await pickFile('.myhome-backup,application/octet-stream');
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    try { readBackupHeader(bytes); setRestore({ bytes, mode }); } catch (e) { toast((e as Error).message); }
  }

  const st = status.data;
  const p = localPrefs ?? prefs.data;
  const entries = state.data?.entries ?? [];
  return (
    <>
      <TopBar title="Backup" large={false} onBack={pop} />
      {st && (
        <Section title="Status" footer="Automatische Sicherungen liegen verschlüsselt in MyHome auf diesem iPhone. Gegen Verlust oder Austausch des iPhones hilft nur eine Kopie in iCloud Drive – iOS erlaubt Web-Apps dort kein Speichern ohne deinen Tipp.">
          <Row title="Zustand" chevron={false} right={<span className={`badge ${HEALTH[st.health].cls}`} data-testid="backup-health">{HEALTH[st.health].label}</span>} />
          <Row title="Letzte automatische Sicherung" chevron={false} right={<span className="muted small">{ago(st.autoAgeDays)}</span>} />
          <Row title="Letzte Kopie in iCloud/Dateien" chevron={false} right={<span className="muted small">{ago(st.externalAgeDays)}</span>} />
          {st.lastError && st.health === 'fehler' && <Row title="Fehler" sub={`${fmtDateTime(st.lastError.at)} · ${st.lastError.message}`} chevron={false} />}
        </Section>
      )}
      <button className="btn" disabled={!!busy || !entries.some((e) => e.verifiedAt)} onClick={() => exportLatest()}>{busy === 'export' ? 'Bitte warten …' : 'Neueste Sicherung in iCloud ablegen'}</button>
      <button className="btn secondary" disabled={!!busy} onClick={runNow}>{busy === 'auto' ? 'Sichere …' : 'Jetzt automatisch sichern'}</button>

      {p && (
        <Section title="Automatik" footer="Gesichert wird nur, solange MyHome geöffnet und entsperrt ist; im Hintergrund lässt iOS Web-Apps nicht arbeiten. „Beim Verlassen“ kann iOS abbrechen – die vorherige geprüfte Version bleibt immer erhalten.">
          <div className="segmented" role="group" aria-label="Rhythmus" style={{ margin: '8px 16px' }}>
            {INTERVALS.map((i) => <button key={i.v} className={p.interval === i.v ? 'on' : ''} aria-pressed={p.interval === i.v} onClick={() => setPref({ interval: i.v })}>{i.label}</button>)}
          </div>
          <Toggle label="Beim Öffnen, wenn fällig" checked={p.onOpen} onChange={(v) => setPref({ onOpen: v })} />
          <Toggle label="Nach Änderungen (höchstens stündlich)" checked={p.onChange} onChange={(v) => setPref({ onChange: v })} />
          <Toggle label="Beim Verlassen der App" checked={p.onHide} onChange={(v) => setPref({ onHide: v })} />
          <NumberRow label="Versionen behalten" value={p.keepCount} min={1} max={30} onChange={(v) => setPref({ keepCount: v })} />
          <NumberRow label="Höchstens aufbewahren (Tage)" value={p.keepDays} min={1} max={365} onChange={(v) => setPref({ keepDays: v })} />
          {reminder.data !== undefined && <NumberRow label="iCloud-Erinnerung nach (Tagen)" value={reminder.data} min={1} max={60} onChange={setReminder} />}
        </Section>
      )}

      <Section title="Versionen auf diesem iPhone" footer="Die neueste geprüfte Version wird nie automatisch gelöscht.">
        {entries.length === 0 && <div className="row muted">Noch keine automatische Sicherung.</div>}
        {entries.map((e) => (
          <div key={e.id} className="row" style={{ flexWrap: 'wrap' }} data-testid="auto-version">
            <div className="grow">
              <div>{fmtDateTime(e.at)}</div>
              <div className="sub">{REASON_LABEL[e.reason]} · {formatBytes(e.size)} · v{e.appVersion}{e.exportedAt ? ' · in iCloud abgelegt' : ''}</div>
            </div>
            {e.verifiedAt && <span className="badge ok">geprüft</span>}
            <div style={{ display: 'flex', gap: 6, width: '100%', marginTop: 6 }}>
              <button className="chip" disabled={!!busy} onClick={() => exportLatest(e.id)}>In iCloud</button>
              <button className="chip" disabled={!!busy} onClick={() => check(e.id)}>Prüfen</button>
              <button className="chip" disabled={!!busy} onClick={() => restoreAuto(e.id)}>Wiederherstellen</button>
            </div>
          </div>
        ))}
      </Section>

      <Section title="Backup-Datei">
        <button className="btn" disabled={!!busy} onClick={create}>{busy === 'erstellen' ? 'Erstelle Backup …' : 'Backup jetzt erstellen'}</button>
        <button className="btn secondary" onClick={() => choose('pruefen')}>Backup-Datei prüfen</button>
        <button className="btn danger" onClick={() => choose('wiederherstellen')}>Aus Backup wiederherstellen</button>
      </Section>
      <p className="footnote">Backups sind mit deinem Schlüssel verschlüsselt und lassen sich nur mit Passphrase oder Wiederherstellungsschlüssel öffnen – auch auf einem neuen iPhone.</p>
      <Section title="Verlauf (iCloud/Dateien)">
        {(history.data ?? []).length === 0 && <div className="row muted">Noch keine Backups.</div>}
        {(history.data ?? []).map((h) => <Row key={h.at + h.name} title={fmtDateTime(h.at)} sub={`${h.name} · ${formatBytes(h.size)}`} chevron={false} right={h.verified ? <span className="badge ok">geprüft</span> : undefined} />)}
      </Section>
      {restore && <RestoreSheet {...restore} onClose={() => setRestore(null)} onDone={(msg) => { setRestore(null); toast(msg); refresh(); }} />}
    </>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="row">
      <span className="grow">{label}</span>
      <input type="checkbox" className="toggle" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
    </label>
  );
}

function NumberRow({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  return (
    <label className="row">
      <span className="grow">{label}</span>
      <input className="input" style={{ width: 72, textAlign: 'right' }} inputMode="numeric" aria-label={label} value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => { const n = Number(v); if (Number.isInteger(n) && n >= min && n <= max) onChange(n); else setV(String(value)); }} />
    </label>
  );
}

export function RestoreSheet({ bytes, mode, onClose, onDone }: { bytes: Uint8Array; mode: 'pruefen' | 'wiederherstellen'; onClose: () => void; onDone: (msg: string) => void }) {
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
