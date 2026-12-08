import { useEffect, useRef, useState } from 'react';
import { useAppService } from '../useAppService';
import { Icon } from '../components/Icon';
import { useAsync } from '../components/common';
import { parseRecoveryKey } from '../../core/crypto/keyring';

export function Lock({ onUnlocked }: { onUnlocked: () => void }) {
  const app = useAppService();
  const keys = useAsync(() => app.keyring(), []);
  const hasFaceId = !!keys.data?.some((k) => k.kind === 'passkey');
  const [mode, setMode] = useState<'pass' | 'recovery'>('pass');
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fails = useRef(0);
  const tried = useRef(false);

  async function faceId() {
    setErr(''); setBusy(true);
    try {
      await app.unlockWithFaceId();
      onUnlocked();
    } catch (e) {
      setErr(`Face ID: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  // Face ID beim Öffnen einmal automatisch anbieten
  useEffect(() => {
    if (hasFaceId && !tried.current) { tried.current = true; faceId(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasFaceId]);

  async function submit() {
    setErr(''); setBusy(true);
    try {
      if (mode === 'pass') await app.unlock({ kind: 'passphrase', passphrase: value });
      else await app.unlock({ kind: 'recovery', key: parseRecoveryKey(value) });
      fails.current = 0;
      setValue('');
      onUnlocked();
    } catch {
      fails.current++;
      // Verzögerung nach wiederholten Fehlversuchen
      await new Promise((r) => setTimeout(r, Math.min(30_000, 500 * 2 ** Math.max(0, fails.current - 3))));
      setErr(mode === 'pass' ? 'Passphrase ist falsch.' : 'Wiederherstellungsschlüssel ist falsch.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fullscreen">
      <div className="logo"><Icon name="lock" size={36} color="#fff" /></div>
      <h1>MyHome ist gesperrt</h1>
      {hasFaceId && <button className="btn" disabled={busy} onClick={faceId}><Icon name="faceid" size={20} /> Mit Face ID entsperren</button>}
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="field">
          <label htmlFor="unlock">{mode === 'pass' ? 'Passphrase' : 'Wiederherstellungsschlüssel'}</label>
          <input id="unlock" className="input" type={mode === 'pass' ? 'password' : 'text'} autoComplete={mode === 'pass' ? 'current-password' : 'off'} autoCapitalize="characters" value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        {err && <div className="error">{err}</div>}
        <button className={hasFaceId ? 'btn secondary' : 'btn'} disabled={busy || !value}>{busy ? 'Prüfe …' : 'Entsperren'}</button>
      </form>
      <button className="back" style={{ alignSelf: 'center' }} onClick={() => { setMode(mode === 'pass' ? 'recovery' : 'pass'); setValue(''); setErr(''); }}>
        {mode === 'pass' ? 'Passphrase vergessen? Wiederherstellungsschlüssel nutzen' : 'Mit Passphrase entsperren'}
      </button>
    </div>
  );
}
