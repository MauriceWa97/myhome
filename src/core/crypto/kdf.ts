import { argon2id } from 'hash-wasm';
import { importAesKey } from './aes';
import { utf8 } from './encoding';

export interface Argon2Params {
  alg: 'argon2id';
  memoryKiB: number;
  iterations: number;
  parallelism: number;
}

/** Standardparameter (SICHERHEITSKONZEPT.md §2). Auf dem iPhone in der Diagnose messbar. */
export const DEFAULT_ARGON2: Argon2Params = { alg: 'argon2id', memoryKiB: 65536, iterations: 3, parallelism: 1 };

export async function deriveFromPassphrase(passphrase: string, salt: Uint8Array, p: Argon2Params): Promise<CryptoKey> {
  const raw = await argon2id({
    password: utf8.encode(passphrase.normalize('NFC')),
    salt,
    parallelism: p.parallelism,
    iterations: p.iterations,
    memorySize: p.memoryKiB,
    hashLength: 32,
    outputType: 'binary',
  });
  try {
    return await importAesKey(raw);
  } finally {
    raw.fill(0);
  }
}

export interface PassphraseCheck {
  ok: boolean;
  message?: string;
}

export function checkPassphrase(p: string): PassphraseCheck {
  const s = p.normalize('NFC');
  if ([...s].length < 12) return { ok: false, message: 'Mindestens 12 Zeichen (oder 5 Wörter) verwenden.' };
  if (/^(.)\1+$/.test(s)) return { ok: false, message: 'Bitte keine Wiederholung eines Zeichens.' };
  return { ok: true };
}
