import { useState } from 'react';
import { useAppService } from '../useAppService';
import { checkPassphrase } from '../../core/crypto/kdf';
import { platformAuthenticatorAvailable } from '../../platform/passkey';
import { Icon } from '../components/Icon';
import { useAsync } from '../components/common';

/** Ersteinrichtung: Passphrase → Wiederherstellungsschlüssel → optional Face ID. */
export function Setup({ onDone, fromLink = false, handover = null }: { onDone: () => void; fromLink?: boolean; handover?: string | null }) {
  const app = useAppService();
  const [step, setStep] = useState<'intro' | 'pass' | 'recovery' | 'faceid'>('intro');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [recovery, setRecovery] = useState('');
  const [secret, setSecret] = useState<Uint8Array | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const faceIdAvail = useAsync(platformAuthenticatorAvailable, []);

  const check = checkPassphrase(p1);

  async function create() {
    setErr('');
    if (!check.ok) return setErr(check.message ?? '');
    if (p1 !== p2) return setErr('Die Passphrasen stimmen nicht überein.');
    setBusy(true);
    try {
      const r = await app.setup(p1);
      setRecovery(r.recoveryDisplay);
      setSecret(r.secret);
      setP1(''); setP2('');
      setStep('recovery');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function faceId() {
    if (!secret) return;
    setBusy(true); setErr('');
    try {
      await app.enableFaceId(secret);
      setSecret(null);
      onDone();
    } catch (e) {
      setErr(`Face ID konnte nicht eingerichtet werden: ${(e as Error).message}. Du kannst es später in den Einstellungen erneut versuchen.`);
    } finally {
      setBusy(false);
    }
  }

  function skipFaceId() {
    secret?.fill(0);
    setSecret(null);
    onDone();
  }

  return (
    <div className="fullscreen">
      <div className="logo"><Icon name="zuhause" size={40} color="#fff" /></div>
      {step === 'intro' && (
        <>
          <h1>Willkommen bei MyHome</h1>
          {fromLink && (
            <div className="tile breit" role="alert" data-testid="link-in-safari" style={{ minHeight: 0 }}>
              <b>Link in Safari geöffnet?</b>
              <span className="small">Du hast MyHome über einen Link oder Kurzbefehl geöffnet, aber hier ist noch nichts eingerichtet. Wenn du MyHome schon auf dem Home-Bildschirm nutzt, hat iOS den Link in Safari statt in der App geöffnet. Safari und die App haben getrennte Daten. Richte hier nichts ein.</span>
              {handover && (
                <>
                  <span className="small"><b>Eintrag übergeben:</b> 1. „Eintrag kopieren“ tippen · 2. MyHome über das Symbol auf dem Home-Bildschirm öffnen · 3. + → „Aus Kurzbefehl einfügen“. Safari speichert dabei nichts.</span>
                  <button type="button" className="btn" data-testid="uebergabe-kopieren" onClick={async () => {
                    try { await navigator.clipboard.writeText(handover); setCopied(true); } catch { setCopied(false); setErr('Kopieren nicht möglich'); }
                  }}>{copied ? 'Kopiert – jetzt MyHome öffnen' : 'Eintrag kopieren'}</button>
                </>
              )}
            </div>
          )}
          <p className="muted center">Deine Daten bleiben verschlüsselt auf diesem iPhone. Zum Schutz legst du jetzt eine Passphrase fest und erhältst einen Wiederherstellungsschlüssel.</p>
          <button className="btn" onClick={() => setStep('pass')}>Einrichten</button>
        </>
      )}
      {step === 'pass' && (
        <form onSubmit={(e) => { e.preventDefault(); create(); }}>
          <h1>Passphrase festlegen</h1>
          <p className="muted center small">Mindestens 12 Zeichen. Gut merkbar sind mehrere Wörter, z. B. „Kaffee Fahrrad Wolke Tisch“.</p>
          <div className="field">
            <label htmlFor="p1">Passphrase</label>
            <input id="p1" className="input" type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="p2">Wiederholen</label>
            <input id="p2" className="input" type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} />
          </div>
          {p1 && !check.ok && <div className="small muted">{check.message}</div>}
          {err && <div className="error">{err}</div>}
          <button className="btn" disabled={busy || !p1 || !p2}>{busy ? 'Schlüssel wird erzeugt …' : 'Weiter'}</button>
        </form>
      )}
      {step === 'recovery' && (
        <>
          <h1>Wiederherstellungsschlüssel</h1>
          <p className="muted center small">Damit kommst du an deine Daten, falls du die Passphrase vergisst. Schreibe ihn ab oder drucke ihn aus und bewahre ihn sicher auf. Er wird <b>nur jetzt</b> angezeigt.</p>
          <div className="recovery" aria-label="Wiederherstellungsschlüssel">{recovery}</div>
          <label className="row" style={{ padding: '14px 0' }}>
            <input type="checkbox" className="toggle" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span className="grow small">Ich habe den Schlüssel sicher notiert. Ohne Passphrase und ohne diesen Schlüssel sind die Daten nicht wiederherstellbar.</span>
          </label>
          <button className="btn" disabled={!confirmed} onClick={() => { setRecovery(''); setStep('faceid'); }}>Weiter</button>
        </>
      )}
      {step === 'faceid' && (
        <>
          <h1>Mit Face ID entsperren?</h1>
          <p className="muted center small">MyHome legt dafür einen Passkey an. Face ID gibt den Schlüssel zu deinen Daten frei, die Passphrase bleibt als Ersatz.</p>
          {faceIdAvail.data === false && <p className="error small">Auf diesem Gerät/Browser ist kein Face ID für Web-Apps verfügbar.</p>}
          {err && <div className="error small">{err}</div>}
          <button className="btn" disabled={busy || faceIdAvail.data === false} onClick={faceId}><Icon name="faceid" size={20} /> Face ID einrichten</button>
          <button className="btn secondary" onClick={skipFaceId}>Später</button>
        </>
      )}
    </div>
  );
}
