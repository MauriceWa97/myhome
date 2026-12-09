import { aesDecrypt, aesEncrypt, DecryptError } from '../crypto/aes';
import { concatBytes, utf8 } from '../crypto/encoding';

/**
 * Verschlüsselte Ablage der Datenbankdatei (SICHERHEITSKONZEPT.md §4, E-05).
 *
 * Dateiformat: "MYHOMEDB" (8 Byte) | Formatversion (1 Byte) | Generation (u64, Big Endian)
 *              | AES-256-GCM(Nonce || Chiffrat inkl. Tag)
 * AAD bindet Format, Datenraum/Zweck und Generation, damit Dateien nicht vertauscht
 * oder alte Stände unbemerkt als neu ausgegeben werden können.
 *
 * Zwei abwechselnd beschriebene Slots (a/b): Bricht ein Schreibvorgang ab, bleibt der
 * vorherige Slot gültig. Beim Laden gewinnt die höchste gültig entschlüsselte Generation.
 */

export const DB_FILE_MAGIC = 'MYHOMEDB';
export const DB_FILE_VERSION = 1;
const HEADER_LEN = 8 + 1 + 8;

/** Minimale Dateiablage (OPFS im Worker, In-Memory in Tests). Namen dürfen "/" enthalten. */
export interface BlobStore {
  read(name: string): Promise<Uint8Array | null>;
  write(name: string, bytes: Uint8Array): Promise<void>;
  remove(name: string): Promise<void>;
  /** Dateinamen (ohne Ordner) direkt in einem Ordner. */
  list?(dir: string): Promise<string[]>;
}

export class DbFileError extends Error {}

const aad = (context: string, generation: bigint) => utf8.encode(`myhome-db/v${DB_FILE_VERSION}|${context}|${generation}`);

export async function sealDbFile(key: CryptoKey, context: string, generation: bigint, plain: Uint8Array): Promise<Uint8Array> {
  const header = new Uint8Array(HEADER_LEN);
  header.set(utf8.encode(DB_FILE_MAGIC), 0);
  header[8] = DB_FILE_VERSION;
  new DataView(header.buffer).setBigUint64(9, generation, false);
  return concatBytes(header, await aesEncrypt(key, plain, aad(context, generation)));
}

export function readDbFileHeader(bytes: Uint8Array): { version: number; generation: bigint } {
  if (bytes.length < HEADER_LEN || utf8.decode(bytes.subarray(0, 8)) !== DB_FILE_MAGIC) throw new DbFileError('Keine MyHome-Datenbankdatei');
  const version = bytes[8]!;
  if (version > DB_FILE_VERSION) throw new DbFileError('Datenbankdatei stammt aus einer neueren App-Version');
  const generation = new DataView(bytes.buffer, bytes.byteOffset + 9, 8).getBigUint64(0, false);
  return { version, generation };
}

export async function openDbFile(key: CryptoKey, context: string, bytes: Uint8Array): Promise<{ generation: bigint; plain: Uint8Array }> {
  const { generation } = readDbFileHeader(bytes);
  const plain = await aesDecrypt(key, bytes.subarray(HEADER_LEN), aad(context, generation));
  return { generation, plain };
}

const SLOTS = ['a', 'b'] as const;
type Slot = (typeof SLOTS)[number];

/** Verwaltet die beiden Slots eines Datenraums. */
export class EncryptedDbFile {
  private generation = 0n;
  private slot: Slot | null = null;

  constructor(
    private readonly store: BlobStore,
    private key: CryptoKey,
    private readonly dataspace: string,
  ) {}

  private name(slot: Slot) {
    return `${this.dataspace}.${slot}.db.enc`;
  }

  /**
   * Lädt den neuesten gültigen Stand. `null`, wenn noch keine Datei existiert.
   * Existieren Dateien, ist aber keine gültig, wird abgebrochen – niemals still eine
   * leere Datenbank anlegen (möglicher Datenverlust).
   */
  async load(): Promise<Uint8Array | null> {
    let best: { slot: Slot; generation: bigint; plain: Uint8Array } | null = null;
    let found = 0;
    let lastError: unknown;
    for (const slot of SLOTS) {
      const bytes = await this.store.read(this.name(slot));
      if (!bytes || bytes.length === 0) continue;
      found++;
      try {
        const r = await openDbFile(this.key, this.dataspace, bytes);
        if (!best || r.generation > best.generation) best = { slot, ...r };
      } catch (e) {
        lastError = e;
      }
    }
    if (!best) {
      if (found === 0) return null;
      if (lastError instanceof DecryptError) throw new DbFileError('Datenbank konnte nicht entschlüsselt werden');
      throw lastError instanceof Error ? lastError : new DbFileError('Datenbankdatei ist beschädigt');
    }
    this.generation = best.generation;
    this.slot = best.slot;
    return best.plain;
  }

  /** Schreibt einen neuen Stand in den jeweils anderen Slot. */
  async save(plain: Uint8Array): Promise<void> {
    const next: Slot = this.slot === 'a' ? 'b' : 'a';
    const generation = this.generation + 1n;
    await this.store.write(this.name(next), await sealDbFile(this.key, this.dataspace, generation, plain));
    this.generation = generation;
    this.slot = next;
  }

  /** Wechselt den Schlüssel (z. B. nach Wiederherstellung eines Backups) und speichert sofort neu. */
  async rekey(key: CryptoKey, plain: Uint8Array): Promise<void> {
    this.key = key;
    await this.save(plain);
    // Den anderen Slot (alter Schlüssel) ebenfalls überschreiben, damit beim Laden kein Fehlversuch bleibt.
    await this.save(plain);
  }

  get currentGeneration() {
    return this.generation;
  }

  /** Verschlüsselte Sicherungskopie (vor Migration, Update, Wiederherstellung). */
  async writeSnapshot(name: string, plain: Uint8Array): Promise<string> {
    const file = `snapshots/${this.dataspace}-${name}.db.enc`;
    await this.store.write(file, await sealDbFile(this.key, `snapshot|${this.dataspace}`, 1n, plain));
    return file;
  }
}

/** In-Memory-Ablage für Tests und als Fallback ohne OPFS. */
export class MemoryBlobStore implements BlobStore {
  readonly files = new Map<string, Uint8Array>();
  async read(name: string) {
    return this.files.get(name)?.slice() ?? null;
  }
  async write(name: string, bytes: Uint8Array) {
    this.files.set(name, bytes.slice());
  }
  async remove(name: string) {
    this.files.delete(name);
  }
  async list(dir: string) {
    const p = dir.replace(/\/$/, '') + '/';
    return [...this.files.keys()].filter((k) => k.startsWith(p) && !k.slice(p.length).includes('/')).map((k) => k.slice(p.length));
  }
}
