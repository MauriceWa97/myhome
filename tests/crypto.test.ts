import { describe, expect, it } from 'vitest';
import { FAST_ARGON2 } from './helpers';
import { newMasterSecret, newRecoveryKey, openSession, parseRecoveryKey, unwrapSecret, wrapWithPasskeyPrf, wrapWithPassphrase, wrapWithRecovery } from '../src/core/crypto/keyring';
import { aesDecrypt, aesEncrypt, DecryptError, openString, sealString } from '../src/core/crypto/aes';
import { checkPassphrase } from '../src/core/crypto/kdf';
import { randomBytes, utf8, toBase32, fromBase32 } from '../src/core/crypto/encoding';

describe('Schlüsselverwaltung', () => {
  it('entsperrt mit Passphrase, Wiederherstellungsschlüssel und Passkey-PRF', async () => {
    const secret = newMasterSecret();
    const pw = await wrapWithPassphrase(secret, 'korrekt pferd batterie heftklammer', FAST_ARGON2);
    const rk = newRecoveryKey();
    const rec = await wrapWithRecovery(secret, rk.bytes);
    const prf = randomBytes(32);
    const pk = await wrapWithPasskeyPrf(secret, prf, 'cred', randomBytes(32));
    expect(await unwrapSecret(pw, { kind: 'passphrase', passphrase: 'korrekt pferd batterie heftklammer' })).toEqual(secret);
    expect(await unwrapSecret(rec, { kind: 'recovery', key: parseRecoveryKey(rk.display.toLowerCase()) })).toEqual(secret);
    expect(await unwrapSecret(pk, { kind: 'passkey', prfOutput: prf })).toEqual(secret);
  });
  it('lehnt falsche Passphrase ab', async () => {
    const pw = await wrapWithPassphrase(newMasterSecret(), 'richtige passphrase 1', FAST_ARGON2);
    await expect(unwrapSecret(pw, { kind: 'passphrase', passphrase: 'falsche passphrase 1' })).rejects.toBeInstanceOf(DecryptError);
  });
  it('erkennt manipulierte umschlossene Schlüssel', async () => {
    const pw = await wrapWithPassphrase(newMasterSecret(), 'richtige passphrase 1', FAST_ARGON2);
    const tampered = { ...pw, wrapped: pw.wrapped.slice(0, -4) + (pw.wrapped.endsWith('AAAA') ? 'BBBB' : 'AAAA') };
    await expect(unwrapSecret(tampered, { kind: 'passphrase', passphrase: 'richtige passphrase 1' })).rejects.toThrow();
  });
  it('leitet gleiche Arbeitsschlüssel aus gleichem Geheimnis ab', async () => {
    const secret = newMasterSecret();
    const a = await openSession(secret), b = await openSession(secret);
    const sealed = await sealString(a.dataKey, 'DE89 3704 0044 0532 0130 00', 'account.iban');
    expect(await openString(b.dataKey, sealed, 'account.iban')).toBe('DE89 3704 0044 0532 0130 00');
    await expect(openString(b.dataKey, sealed, 'anderer.kontext')).rejects.toBeInstanceOf(DecryptError);
  });
  it('erzeugt für gleiche Klartexte unterschiedliche Chiffrate', async () => {
    const { dataKey } = await openSession(newMasterSecret());
    const a = await aesEncrypt(dataKey, utf8.encode('x')), b = await aesEncrypt(dataKey, utf8.encode('x'));
    expect(a).not.toEqual(b);
    expect(utf8.decode(await aesDecrypt(dataKey, a))).toBe('x');
  });
  it('Wiederherstellungsschlüssel ist gut lesbar und robust', () => {
    const rk = newRecoveryKey();
    expect(rk.display).toMatch(/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
    expect(parseRecoveryKey(rk.display.replace(/-/g, ' '))).toEqual(rk.bytes);
    const b = randomBytes(32);
    expect(fromBase32(toBase32(b), 32)).toEqual(b);
  });
  it('erzeugt auch große Zufallspuffer (> 64 KiB, Grenze von getRandomValues)', () => {
    const b = randomBytes(1024 * 1024 + 7);
    expect(b.length).toBe(1024 * 1024 + 7);
    expect(b.subarray(b.length - 1000).some((x) => x !== 0)).toBe(true);
  });
  it('prüft Passphrasen-Mindestanforderungen', () => {
    expect(checkPassphrase('kurz').ok).toBe(false);
    expect(checkPassphrase('aaaaaaaaaaaaaa').ok).toBe(false);
    expect(checkPassphrase('vier wörter sind gut').ok).toBe(true);
  });
});
