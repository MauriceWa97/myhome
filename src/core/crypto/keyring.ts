import { aesDecrypt, aesEncrypt, hkdfAesKey } from './aes';
import { deriveFromPassphrase, type Argon2Params } from './kdf';
import { fromBase32, fromBase64, randomBytes, toBase32, toBase64, utf8 } from './encoding';

/**
 * Schlüsselhierarchie (SICHERHEITSKONZEPT.md §2):
 * Hauptgeheimnis (32 Byte, zufällig) → per HKDF abgeleitete Arbeitsschlüssel.
 * Das Hauptgeheimnis wird mit mehreren Schlüsseln umschlossen gespeichert
 * (Passphrase, Wiederherstellungsschlüssel, Passkey/Face ID).
 */

export type WrapKind = 'passphrase' | 'recovery' | 'passkey';

export interface WrappedSecret {
  v: 1;
  kind: WrapKind;
  salt: string; // base64
  wrapped: string; // base64 (Nonce || Chiffrat)
  argon2?: Argon2Params;
  credentialId?: string; // base64url, nur passkey
  prfSalt?: string; // base64, nur passkey
}

const AAD = (kind: WrapKind) => utf8.encode(`myhome/keyring/${kind}/v1`);
const SECRET_LEN = 32;

export function newMasterSecret(): Uint8Array {
  return randomBytes(SECRET_LEN);
}

export async function wrapWithPassphrase(secret: Uint8Array, passphrase: string, argon2: Argon2Params): Promise<WrappedSecret> {
  const salt = randomBytes(16);
  const kek = await deriveFromPassphrase(passphrase, salt, argon2);
  return { v: 1, kind: 'passphrase', salt: toBase64(salt), argon2, wrapped: toBase64(await aesEncrypt(kek, secret, AAD('passphrase'))) };
}

/** Wiederherstellungsschlüssel: 32 Zufallsbytes, als Crockford-Base32 in 4er-Gruppen angezeigt. */
export function newRecoveryKey(): { bytes: Uint8Array; display: string } {
  const bytes = randomBytes(32);
  const display = toBase32(bytes).match(/.{1,4}/g)!.join('-');
  return { bytes, display };
}

export const parseRecoveryKey = (display: string) => fromBase32(display, 32);

export async function wrapWithRecovery(secret: Uint8Array, recovery: Uint8Array): Promise<WrappedSecret> {
  const salt = randomBytes(16);
  const kek = await hkdfAesKey(recovery, salt, 'myhome/keyring/recovery/v1');
  return { v: 1, kind: 'recovery', salt: toBase64(salt), wrapped: toBase64(await aesEncrypt(kek, secret, AAD('recovery'))) };
}

export async function wrapWithPasskeyPrf(secret: Uint8Array, prfOutput: Uint8Array, credentialId: string, prfSalt: Uint8Array): Promise<WrappedSecret> {
  const salt = randomBytes(16);
  const kek = await hkdfAesKey(prfOutput, salt, 'myhome/keyring/passkey/v1');
  return {
    v: 1, kind: 'passkey', salt: toBase64(salt), credentialId, prfSalt: toBase64(prfSalt),
    wrapped: toBase64(await aesEncrypt(kek, secret, AAD('passkey'))),
  };
}

export type UnlockInput =
  | { kind: 'passphrase'; passphrase: string }
  | { kind: 'recovery'; key: Uint8Array }
  | { kind: 'passkey'; prfOutput: Uint8Array };

/** Entschlüsselt das Hauptgeheimnis. Wirft DecryptError bei falscher Eingabe. */
export async function unwrapSecret(entry: WrappedSecret, input: UnlockInput): Promise<Uint8Array> {
  if (entry.kind !== input.kind) throw new Error('Falscher Schlüsseltyp');
  const salt = fromBase64(entry.salt);
  let kek: CryptoKey;
  if (input.kind === 'passphrase') {
    if (!entry.argon2) throw new Error('Argon2-Parameter fehlen');
    kek = await deriveFromPassphrase(input.passphrase, salt, entry.argon2);
  } else if (input.kind === 'recovery') {
    kek = await hkdfAesKey(input.key, salt, 'myhome/keyring/recovery/v1');
  } else {
    kek = await hkdfAesKey(input.prfOutput, salt, 'myhome/keyring/passkey/v1');
  }
  return aesDecrypt(kek, fromBase64(entry.wrapped), AAD(entry.kind));
}

/** Entsperrte Sitzung: nur nicht exportierbare, abgeleitete Schlüssel im Speicher. */
export interface VaultSession {
  dataKey: CryptoKey;
  /** Schlüssel für die verschlüsselte Datenbankdatei (E-05). */
  dbKey: CryptoKey;
  deriveBackupKey(salt: Uint8Array): Promise<CryptoKey>;
}

export async function openSession(secret: Uint8Array): Promise<VaultSession> {
  const base = await crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveKey']);
  const dataKey = await hkdfAesKey(base, new Uint8Array(32), 'myhome/data/v1');
  const dbKey = await hkdfAesKey(base, new Uint8Array(32), 'myhome/db/v1');
  return {
    dataKey,
    dbKey,
    deriveBackupKey: (salt) => hkdfAesKey(base, salt, 'myhome/backup/v1'),
  };
}
