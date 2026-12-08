import type { WrappedSecret } from './keyring';

/**
 * Schlüsselbund-Datei (SICHERHEITSKONZEPT.md §2). Liegt unverschlüsselt neben der
 * verschlüsselten Datenbank, weil sie zum Entsperren gebraucht wird. Sie enthält nur
 * umschlossene Geheimnisse (AES-GCM), niemals Klartext-Schlüssel.
 */
export type KeyEntry = WrappedSecret & { id: string; label: string; createdAt: string };

export interface KeyringFile {
  format: 'myhome-keyring';
  v: 1;
  entries: KeyEntry[];
}

export const KEYRING_FILE = 'keyring.json';
export const KEYRING_LOCAL_STORAGE = 'myhome.keyring';

export function serializeKeyring(entries: KeyEntry[]): string {
  const f: KeyringFile = { format: 'myhome-keyring', v: 1, entries };
  return JSON.stringify(f);
}

const KINDS = new Set(['passphrase', 'recovery', 'passkey']);

/** Liest und prüft eine Schlüsselbund-Datei. Wirft bei beschädigtem Inhalt. */
export function parseKeyring(text: string): KeyEntry[] {
  let f: KeyringFile;
  try {
    f = JSON.parse(text);
  } catch {
    throw new Error('Schlüsselbund ist beschädigt');
  }
  if (f?.format !== 'myhome-keyring' || f.v !== 1 || !Array.isArray(f.entries)) throw new Error('Schlüsselbund hat ein unbekanntes Format');
  for (const e of f.entries) {
    if (!KINDS.has(e.kind) || typeof e.salt !== 'string' || typeof e.wrapped !== 'string' || typeof e.id !== 'string') {
      throw new Error('Schlüsselbund enthält ungültige Einträge');
    }
  }
  return f.entries;
}

/** Wählt die gültige Quelle: OPFS-Datei bevorzugt, sonst Kopie im localStorage. */
export function pickKeyring(opfs: string | null, local: string | null): { entries: KeyEntry[]; source: 'opfs' | 'local' | 'keine' } {
  if (opfs) {
    try {
      return { entries: parseKeyring(opfs), source: 'opfs' };
    } catch (e) {
      if (!local) throw e;
    }
  }
  if (local) return { entries: parseKeyring(local), source: 'local' };
  return { entries: [], source: 'keine' };
}
