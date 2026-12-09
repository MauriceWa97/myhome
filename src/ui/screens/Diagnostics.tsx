import { useState } from 'react';
import { useApp } from '../AppContext';
import { Row, Section, TopBar } from '../components/common';
import { DEFAULT_ARGON2, deriveFromPassphrase } from '../../core/crypto/kdf';
import { aesDecrypt, aesEncrypt, importAesKey } from '../../core/crypto/aes';
import { randomBytes } from '../../core/crypto/encoding';
import { formatBytes, isStandalone, requestPersistence, storageEstimate } from '../../platform/storage';
import { platformAuthenticatorAvailable } from '../../platform/passkey';
import { recognizeText } from '../../platform/ocr';
import { APP_VERSION } from '../../app/version';

type Status = 'ok' | 'warn' | 'fail' | 'info';
interface Result { name: string; status: Status; detail: string }

/**
 * Technik-Spikes aus Phase 1 (ENTWICKLUNGSPLAN.md AP 1.2), direkt auf dem iPhone ausführbar.
 * Ergebnis lässt sich als Text kopieren und an die Entwicklung zurückgeben.
 */
export function Diagnostics() {
  const { app, pop, toast } = useApp();
  const [results, setResults] = useState<Result[]>([]);
  const [running, setRunning] = useState(false);

  async function run() {
    setRunning(true);
    const out: Result[] = [];
    const add = (r: Result) => { out.push(r); setResults([...out]); };
    const t = async <T,>(fn: () => Promise<T>) => { const s = performance.now(); const v = await fn(); return { v, ms: Math.round(performance.now() - s) }; };

    add({ name: 'Gerät', status: 'info', detail: navigator.userAgent });
    add({ name: 'Als Home-Bildschirm-App gestartet', status: isStandalone() ? 'ok' : 'warn', detail: isStandalone() ? 'ja' : 'nein – bitte über „Zum Home-Bildschirm“ installieren und von dort öffnen' });

    try {
      const key = await importAesKey(randomBytes(32));
      const data = randomBytes(1024 * 1024);
      const { ms } = await t(async () => aesDecrypt(key, await aesEncrypt(key, data)));
      add({ name: 'WebCrypto AES-256-GCM (1 MB)', status: 'ok', detail: `${ms} ms` });
    } catch (e) { add({ name: 'WebCrypto', status: 'fail', detail: String(e) }); }

    try {
      const { ms } = await t(() => deriveFromPassphrase('Diagnose-Test-Passphrase', randomBytes(16), DEFAULT_ARGON2));
      add({ name: `Argon2id (${DEFAULT_ARGON2.memoryKiB / 1024} MiB, ${DEFAULT_ARGON2.iterations} Durchläufe)`, status: ms < 3000 ? 'ok' : 'warn', detail: `${ms} ms (Ziel < 3000 ms)` });
    } catch (e) { add({ name: 'Argon2id', status: 'fail', detail: String(e) }); }

    try {
      const info = await app.dbInfo;
      add({ name: 'SQLite-Speicher', status: info.persistent ? 'ok' : 'fail', detail: `${info.vfs}, SQLite ${info.sqliteVersion}${info.persistent ? '' : ' – Daten gehen beim Schließen verloren!'}` });
      const { ms } = await t(async () => {
        await app.db.batch([
          { sql: 'CREATE TEMP TABLE IF NOT EXISTS diag (a INTEGER, b TEXT)' },
          ...Array.from({ length: 1000 }, (_, i) => ({ sql: 'INSERT INTO diag VALUES (?, ?)', params: [i, 'x'.repeat(100)] })),
        ]);
        await app.db.query('SELECT COUNT(*) FROM diag');
        await app.db.run('DROP TABLE diag');
      });
      add({ name: 'SQLite 1000 Einfügungen in einer Transaktion', status: ms < 1000 ? 'ok' : 'warn', detail: `${ms} ms` });
    } catch (e) { add({ name: 'SQLite', status: 'fail', detail: String(e) }); }

    const persisted = await requestPersistence();
    app.persistent = persisted;
    add({ name: 'Dauerhafter Speicher (persist)', status: persisted ? 'ok' : persisted === false ? 'warn' : 'info', detail: persisted === null ? 'API nicht verfügbar' : persisted ? 'gewährt' : 'nicht gewährt – Backups besonders wichtig' });
    const est = await storageEstimate();
    if (est) add({ name: 'Speicherkontingent', status: 'info', detail: `${formatBytes(est.usage)} belegt von ${formatBytes(est.quota)}` });

    try {
      const { ms } = await t(() => app.snapshot('diagnose-test'));
      add({ name: 'Verschlüsselte Speicherung (Export + AES + OPFS)', status: ms < 1000 ? 'ok' : 'warn', detail: `${ms} ms je Speichervorgang` });
    } catch (e) { add({ name: 'Verschlüsselte Speicherung', status: 'fail', detail: (e as Error).message }); }

    const pa = await platformAuthenticatorAvailable();
    add({ name: 'Face ID / Passkeys', status: pa ? 'ok' : 'warn', detail: pa ? 'Plattform-Authentifizierung verfügbar' : 'nicht verfügbar' });
    const keys = await app.keyring();
    if (keys.some((k) => k.kind === 'passkey')) {
      try {
        const { ms } = await t(() => app.verifyFaceId());
        add({ name: 'Face ID mit Schlüsselableitung (PRF)', status: 'ok', detail: `funktioniert (${ms} ms)` });
      } catch (e) { add({ name: 'Face ID mit Schlüsselableitung (PRF)', status: 'fail', detail: (e as Error).message }); }
    } else add({ name: 'Face ID mit Schlüsselableitung (PRF)', status: 'info', detail: 'Noch nicht eingerichtet – unter Sicherheit aktivieren, dann erneut testen' });

    try {
      const c = document.createElement('canvas'); c.width = 900; c.height = 300;
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 300); g.fillStyle = '#000';
      g.font = '44px sans-serif'; g.fillText('Testbeleg Diagnose', 40, 110); g.fillText('Summe 12,50 EUR', 40, 210);
      const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Bild nicht erzeugt'))), 'image/png'));
      const r = await recognizeText(blob);
      const ok = /Summe/.test(r.text) && /12,50/.test(r.text);
      add({ name: 'Texterkennung (lokal, synthetischer Beleg)', status: ok && r.ms < 15000 ? 'ok' : 'warn', detail: `${ok ? 'erkannt' : 'nicht vollständig erkannt'} in ${r.ms} ms (inkl. Laden; Ziel < 15000 ms), Sicherheit ${r.confidence} %` });
    } catch (e) { add({ name: 'Texterkennung', status: 'fail', detail: (e as Error).message }); }

    const w = window as unknown as Record<string, unknown>;
    add({ name: 'Mitteilungen (Web Push)', status: 'Notification' in w && 'PushManager' in w ? 'ok' : 'info', detail: 'Notification' in w ? `verfügbar, Berechtigung: ${(w.Notification as { permission: string }).permission}` : 'nicht verfügbar (nur als installierte App)' });
    const canShareFiles = !!(navigator as Navigator & { canShare?: (d: ShareData) => boolean }).canShare?.({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] });
    add({ name: 'Teilen von Dateien (Backup in „Dateien“)', status: canShareFiles ? 'ok' : 'warn', detail: canShareFiles ? 'möglich' : 'nur Download' });
    const cam = typeof navigator.mediaDevices?.getUserMedia === 'function';
    add({ name: 'Kamera-Zugriff', status: cam ? 'ok' : 'warn', detail: cam ? 'API vorhanden' : 'nicht verfügbar' });
    add({ name: 'Native Barcode-Erkennung', status: 'BarcodeDetector' in w ? 'ok' : 'info', detail: 'BarcodeDetector' in w ? 'vorhanden' : 'nicht vorhanden – JS-Bibliothek nötig (erwartet)' });
    add({ name: 'Web NFC', status: 'NDEFReader' in w ? 'ok' : 'info', detail: 'NDEFReader' in w ? 'vorhanden' : 'nicht vorhanden (erwartet) – Umweg über Kurzbefehle' });
    setRunning(false);
  }

  function copy() {
    const text = [`MyHome ${APP_VERSION} – Diagnose ${new Date().toLocaleString('de-DE')}`, ...results.map((r) => `[${r.status}] ${r.name}: ${r.detail}`)].join('\n');
    navigator.clipboard?.writeText(text).then(() => toast('Bericht kopiert'), () => toast('Kopieren nicht möglich'));
  }

  const badge = (s: Status) => <span className={`badge ${s === 'ok' ? 'ok' : s === 'warn' ? 'warn' : s === 'fail' ? 'crit' : ''}`}>{s === 'ok' ? 'OK' : s === 'warn' ? 'Achtung' : s === 'fail' ? 'Fehler' : 'Info'}</span>;

  return (
    <>
      <TopBar title="Technik-Diagnose" large={false} onBack={pop} />
      <p className="footnote">Prüft, ob dieses iPhone alle Grundlagen für MyHome unterstützt. Keine Daten werden gesendet.</p>
      <button className="btn" disabled={running} onClick={run}>{running ? 'Läuft …' : 'Diagnose starten'}</button>
      {results.length > 0 && (
        <>
          <Section>
            {results.map((r, i) => <Row key={i} title={r.name} sub={r.detail} right={badge(r.status)} chevron={false} />)}
          </Section>
          {!running && <button className="btn secondary" onClick={copy}>Bericht kopieren</button>}
        </>
      )}
    </>
  );
}
