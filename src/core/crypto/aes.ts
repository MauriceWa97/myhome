import { concatBytes, fromBase64, randomBytes, toBase64, utf8 } from './encoding';

/** AES-256-GCM über WebCrypto. Ausgabe: Nonce (12 Byte) || Chiffrat inkl. Tag. */
export async function aesEncrypt(key: CryptoKey, plaintext: Uint8Array, aad?: Uint8Array): Promise<Uint8Array> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, ...(aad ? { additionalData: aad as BufferSource } : {}) },
    key,
    plaintext as BufferSource,
  );
  return concatBytes(iv, new Uint8Array(ct));
}

export class DecryptError extends Error {
  constructor() {
    super('Entschlüsselung fehlgeschlagen (falscher Schlüssel oder veränderte Daten)');
  }
}

export async function aesDecrypt(key: CryptoKey, data: Uint8Array, aad?: Uint8Array): Promise<Uint8Array> {
  if (data.length < 12 + 16) throw new DecryptError();
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: data.subarray(0, 12) as BufferSource, ...(aad ? { additionalData: aad as BufferSource } : {}) },
      key,
      data.subarray(12) as BufferSource,
    );
    return new Uint8Array(pt);
  } catch {
    throw new DecryptError();
  }
}

export async function importAesKey(raw: Uint8Array, extractable = false): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, extractable, ['encrypt', 'decrypt']);
}

/** Leitet per HKDF-SHA-256 einen AES-256-GCM-Schlüssel ab. */
export async function hkdfAesKey(ikm: CryptoKey | Uint8Array, salt: Uint8Array, info: string): Promise<CryptoKey> {
  const base = ikm instanceof Uint8Array
    ? await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveKey'])
    : ikm;
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: utf8.encode(info) as BufferSource },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Verschlüsselt ein einzelnes Textfeld (für sensible Felder, DATENMODELL.md §1). */
export async function sealString(key: CryptoKey, plaintext: string, context: string): Promise<string> {
  return 'v1:' + toBase64(await aesEncrypt(key, utf8.encode(plaintext), utf8.encode(context)));
}

export async function openString(key: CryptoKey, sealed: string, context: string): Promise<string> {
  if (!sealed.startsWith('v1:')) throw new Error('Unbekanntes Format');
  return utf8.decode(await aesDecrypt(key, fromBase64(sealed.slice(3)), utf8.encode(context)));
}
