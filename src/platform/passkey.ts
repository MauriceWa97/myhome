import { fromBase64Url, randomBytes, toBase64Url } from '../core/crypto/encoding';

/**
 * Face ID über einen plattformgebundenen Passkey (WebAuthn) mit PRF-Erweiterung.
 * Die PRF-Ausgabe dient als Schlüsselmaterial (SICHERHEITSKONZEPT.md §3).
 * Auf iPhone zuverlässig ab iOS 18.4 (lt. Recherche, in Diagnose zu prüfen).
 */

type PrfResults = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };

export function passkeysAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;
}

export async function platformAuthenticatorAvailable(): Promise<boolean> {
  if (!passkeysAvailable()) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export interface PasskeyRegistration {
  credentialId: string;
  prfSalt: Uint8Array;
  prfOutput: Uint8Array;
}

export class PasskeyError extends Error {}

export async function registerPasskey(): Promise<PasskeyRegistration> {
  if (!passkeysAvailable()) throw new PasskeyError('Passkeys werden auf diesem Gerät nicht unterstützt');
  const prfSalt = randomBytes(32);
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: 'MyHome' },
      user: { id: randomBytes(16) as BufferSource, name: 'MyHome', displayName: 'MyHome' },
      challenge: randomBytes(32) as BufferSource,
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      timeout: 120_000,
      extensions: { prf: { eval: { first: prfSalt as BufferSource } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new PasskeyError('Passkey wurde nicht erstellt');
  const credentialId = toBase64Url(new Uint8Array(cred.rawId));
  const ext = cred.getClientExtensionResults() as PrfResults;
  if (ext.prf?.enabled === false) throw new PasskeyError('Dieses Gerät unterstützt die PRF-Erweiterung nicht');
  let first = ext.prf?.results?.first;
  if (!first) first = await evaluatePrfRaw(credentialId, prfSalt);
  return { credentialId, prfSalt, prfOutput: new Uint8Array(first) };
}

async function evaluatePrfRaw(credentialId: string, prfSalt: Uint8Array): Promise<ArrayBuffer> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32) as BufferSource,
      allowCredentials: [{ type: 'public-key', id: fromBase64Url(credentialId) as BufferSource }],
      userVerification: 'required',
      timeout: 120_000,
      extensions: { prf: { eval: { first: prfSalt as BufferSource } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  const first = (assertion?.getClientExtensionResults() as PrfResults | undefined)?.prf?.results?.first;
  if (!first) throw new PasskeyError('Face ID hat kein Schlüsselmaterial geliefert (PRF nicht unterstützt)');
  return first;
}

export async function evaluatePrf(credentialId: string, prfSalt: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await evaluatePrfRaw(credentialId, prfSalt));
}
