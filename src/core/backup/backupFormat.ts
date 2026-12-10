import { aesDecrypt, aesEncrypt } from '../crypto/aes';
import { concatBytes, randomBytes, sha256Hex, toBase64, fromBase64, utf8 } from '../crypto/encoding';
import { openSession, unwrapSecret, type UnlockInput, type VaultSession, type WrappedSecret } from '../crypto/keyring';
import { uuidv7 } from '../ids';

/**
 * Backup-Format v1 (BACKUPKONZEPT.md §2):
 *   "MYHOMEBK" | u32 Header-Länge | Header-JSON (Klartext) | Blöcke
 *   Block: u32 Länge | AES-256-GCM(Nonce || Chiffrat)
 * Die AAD jedes Blocks bindet Header-Hash, Blocknummer und Endkennzeichen
 * → Manipulation, Vertauschen und Abschneiden werden erkannt.
 */
const MAGIC = utf8.encode('MYHOMEBK');
export const BACKUP_FORMAT_VERSION = 1;
const CHUNK = 4 * 1024 * 1024;

export interface BackupHeader {
  format: 'myhome-backup';
  formatVersion: number;
  backupId: string;
  appVersion: string;
  createdAt: string;
  dataspace: string;
  schemaVersions: Record<string, number>;
  backupSalt: string;
  keys: WrappedSecret[]; // nur Passphrase und Wiederherstellungsschlüssel
  chunkCount: number;
}

export interface BackupFile {
  name: string;
  bytes: Uint8Array;
}

interface Manifest {
  files: { name: string; size: number; sha256: string }[];
}

export class BackupError extends Error {}

function u32(n: number) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, false);
  return b;
}
function readU32(b: Uint8Array, o: number) {
  if (o + 4 > b.length) throw new BackupError('Backup-Datei ist unvollständig');
  return new DataView(b.buffer, b.byteOffset + o, 4).getUint32(0, false);
}

const aad = (headerHash: string, i: number, last: boolean) => utf8.encode(`myhome-backup/v1|${headerHash}|${i}|${last ? 1 : 0}`);

export async function createBackup(opts: {
  session: VaultSession;
  keys: WrappedSecret[];
  files: BackupFile[];
  appVersion: string;
  dataspace: string;
  schemaVersions: Record<string, number>;
  now?: Date;
}): Promise<{ bytes: Uint8Array; header: BackupHeader }> {
  if (opts.dataspace !== 'produktiv') throw new BackupError('Nur der Produktivraum wird gesichert');
  const keys = opts.keys.filter((k) => k.kind === 'passphrase' || k.kind === 'recovery');
  if (!keys.some((k) => k.kind === 'passphrase')) throw new BackupError('Passphrase-Schlüssel fehlt');

  const manifest: Manifest = { files: [] };
  for (const f of opts.files) manifest.files.push({ name: f.name, size: f.bytes.length, sha256: await sha256Hex(f.bytes) });
  const mBytes = utf8.encode(JSON.stringify(manifest));
  const payload = concatBytes(u32(mBytes.length), mBytes, ...opts.files.map((f) => f.bytes));

  const chunkCount = Math.max(1, Math.ceil(payload.length / CHUNK));
  const salt = randomBytes(16);
  const header: BackupHeader = {
    format: 'myhome-backup',
    formatVersion: BACKUP_FORMAT_VERSION,
    backupId: uuidv7(),
    appVersion: opts.appVersion,
    createdAt: (opts.now ?? new Date()).toISOString(),
    dataspace: opts.dataspace,
    schemaVersions: opts.schemaVersions,
    backupSalt: toBase64(salt),
    keys,
    chunkCount,
  };
  const hBytes = utf8.encode(JSON.stringify(header));
  const hHash = await sha256Hex(hBytes);
  const key = await opts.session.deriveBackupKey(salt);
  const parts: Uint8Array[] = [MAGIC, u32(hBytes.length), hBytes];
  for (let i = 0; i < chunkCount; i++) {
    const ct = await aesEncrypt(key, payload.subarray(i * CHUNK, (i + 1) * CHUNK), aad(hHash, i, i === chunkCount - 1));
    parts.push(u32(ct.length), ct);
  }
  return { bytes: concatBytes(...parts), header };
}

export function readBackupHeader(bytes: Uint8Array): { header: BackupHeader; headerBytes: Uint8Array; bodyOffset: number } {
  if (bytes.length < 12 || utf8.decode(bytes.subarray(0, 8)) !== 'MYHOMEBK') throw new BackupError('Keine MyHome-Backup-Datei');
  const len = readU32(bytes, 8);
  const headerBytes = bytes.subarray(12, 12 + len);
  if (headerBytes.length !== len) throw new BackupError('Backup-Datei ist unvollständig');
  let header: BackupHeader;
  try {
    header = JSON.parse(utf8.decode(headerBytes));
  } catch {
    throw new BackupError('Backup-Kopf ist beschädigt');
  }
  if (header.format !== 'myhome-backup') throw new BackupError('Unbekanntes Format');
  if (header.formatVersion > BACKUP_FORMAT_VERSION) throw new BackupError('Backup stammt aus einer neueren App-Version');
  return { header, headerBytes, bodyOffset: 12 + len };
}

/** Entschlüsselt und prüft ein Backup vollständig. Verändert keine Daten. */
export async function openBackup(bytes: Uint8Array, input: UnlockInput): Promise<{ header: BackupHeader; files: BackupFile[]; session: VaultSession }> {
  const { header } = readBackupHeader(bytes);
  const entry = header.keys.find((k) => k.kind === input.kind);
  if (!entry) throw new BackupError('Dieses Backup enthält keinen passenden Schlüssel');
  const secret = await unwrapSecret(entry, input);
  const session = await openSession(secret);
  secret.fill(0);
  const files = await decryptBody(bytes, session);
  return { header, files, session };
}

/**
 * Integritätsprüfung mit der entsperrten Sitzung (11.1): entschlüsselt alle Blöcke und
 * prüft jede Prüfsumme, ohne Passphrase-Eingabe. Gleiche Prüfung wie bei der Wiederherstellung.
 */
export async function verifyBackupWithSession(bytes: Uint8Array, session: VaultSession): Promise<{ header: BackupHeader; files: { name: string; size: number }[] }> {
  const { header } = readBackupHeader(bytes);
  const files = await decryptBody(bytes, session);
  return { header, files: files.map((f) => ({ name: f.name, size: f.bytes.length })) };
}

async function decryptBody(bytes: Uint8Array, session: VaultSession): Promise<BackupFile[]> {
  const { header, headerBytes, bodyOffset } = readBackupHeader(bytes);
  const key = await session.deriveBackupKey(fromBase64(header.backupSalt));
  const hHash = await sha256Hex(headerBytes);
  const chunks: Uint8Array[] = [];
  let o = bodyOffset;
  for (let i = 0; i < header.chunkCount; i++) {
    const len = readU32(bytes, o);
    const ct = bytes.subarray(o + 4, o + 4 + len);
    if (ct.length !== len) throw new BackupError('Backup-Datei ist unvollständig');
    try {
      chunks.push(await aesDecrypt(key, ct, aad(hHash, i, i === header.chunkCount - 1)));
    } catch {
      throw new BackupError('Backup ist beschädigt oder gehört zu einem anderen Schlüssel');
    }
    o += 4 + len;
  }
  if (o !== bytes.length) throw new BackupError('Unerwartete Daten am Ende der Backup-Datei');
  const payload = concatBytes(...chunks);
  const mLen = readU32(payload, 0);
  const manifest: Manifest = JSON.parse(utf8.decode(payload.subarray(4, 4 + mLen)));
  const files: BackupFile[] = [];
  let p = 4 + mLen;
  for (const f of manifest.files) {
    const b = payload.slice(p, p + f.size);
    if (b.length !== f.size || (await sha256Hex(b)) !== f.sha256) throw new BackupError(`Prüfsumme falsch: ${f.name}`);
    files.push({ name: f.name, bytes: b });
    p += f.size;
  }
  return files;
}

export function backupFileName(h: BackupHeader): string {
  return `MyHome-Backup_${h.createdAt.replace(/[:]/g, '-').replace(/\..+$/, '')}.myhome-backup`;
}
