import { aesDecrypt, aesEncrypt, importAesKey } from './crypto/aes';
import { fromBase64, randomBytes, sha256Hex, toBase64, utf8 } from './crypto/encoding';
import type { BlobStore } from './db/encryptedFile';
import type { SqlDatabase } from './db/types';
import type { EntityStore } from './repo/entityStore';
import { uuidv7 } from './ids';

/**
 * Verschlüsselte Dokumentablage (Kern-Entität `document`, DATENMODELL.md §5, SICHERHEITSKONZEPT.md §2).
 * Jede Datei bekommt einen eigenen zufälligen AES-256-GCM-Schlüssel; dieser wird mit dem
 * Datenschlüssel umschlossen in der (selbst verschlüsselten) Datenbank gespeichert.
 * Die Datei liegt nur verschlüsselt im privaten Dateisystem unter `docs/<Datenraum>/<storage_key>.bin`.
 * Gleiche Dateien (SHA-256 des Inhalts) werden nur einmal gespeichert und mehrfach verknüpft.
 */

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const DOCUMENT_MIME: Record<string, string> = {
  'application/pdf': 'PDF', 'image/jpeg': 'Foto', 'image/png': 'Bild', 'image/webp': 'Bild', 'image/heic': 'Foto', 'image/heif': 'Foto', 'image/gif': 'Bild', 'text/plain': 'Text',
};
export const DOCUMENT_CATEGORY_LABEL: Record<string, string> = {
  rechnung: 'Rechnung & Beleg', vertrag: 'Vertrag', versicherung: 'Versicherung', bank: 'Bank & Kontoauszug', steuer: 'Steuer',
  garantie: 'Garantie & Kaufbeleg', wohnung: 'Wohnung', gesundheit: 'Gesundheit', ausweis: 'Ausweis & Urkunde', anleitung: 'Bedienungsanleitung', sonstiges: 'Sonstiges',
};
export const RELATION_LABEL: Record<string, string> = { beleg: 'Beleg', vertrag: 'Vertragsunterlage', dokument: 'Dokument', anleitung: 'Bedienungsanleitung' };

export class DocumentError extends Error {}

export interface DocumentRow {
  id: string;
  title: string;
  mime: string;
  size: number;
  sha256: string;
  storage_key: string;
  wrapped_file_key: string;
  ocr_text: string | null;
  category: string | null;
  issued_at: string | null;
  created_at: string;
  version: number;
}
export interface DocumentInfo extends Omit<DocumentRow, 'wrapped_file_key'> { links: number }
export interface DocumentLink { entity_type: string; entity_id: string; relation: string }

const KEY_AAD = (k: string) => utf8.encode(`myhome/doc-key/v1|${k}`);
const FILE_AAD = (k: string) => utf8.encode(`myhome/doc/v1|${k}`);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;

export class DocumentStore {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
    private readonly blobs: BlobStore,
    private readonly dataKey: CryptoKey,
    private readonly dataspace: string,
  ) {}

  static blobName(dataspace: string, storageKey: string) { return `docs/${dataspace}/${storageKey}.bin`; }
  private path(k: string) { return DocumentStore.blobName(this.dataspace, k); }

  /**
   * Legt ein Dokument an. Ist derselbe Inhalt schon vorhanden (nicht im Papierkorb),
   * wird das vorhandene Dokument zurückgegeben (`duplicate: true`) und nur verknüpft.
   */
  async add(input: { bytes: Uint8Array; title: string; mime: string; category?: string | null; issuedAt?: string | null; text?: string | null }, link?: { entityType: string; entityId: string; relation?: string }): Promise<{ id: string; duplicate: boolean }> {
    const title = clean(input.title);
    if (!title) throw new DocumentError('Titel fehlt');
    if (!(input.mime in DOCUMENT_MIME)) throw new DocumentError('Dateityp wird nicht unterstützt (PDF, Foto/Bild oder Text)');
    if (input.bytes.length === 0) throw new DocumentError('Die Datei ist leer');
    if (input.bytes.length > MAX_DOCUMENT_BYTES) throw new DocumentError('Datei zu groß (höchstens 25 MB)');
    if (input.category && !(input.category in DOCUMENT_CATEGORY_LABEL)) throw new DocumentError('Kategorie ungültig');
    if (input.issuedAt && !DATE.test(input.issuedAt)) throw new DocumentError('Datum ungültig');
    const sha = await sha256Hex(input.bytes);
    const [dup] = await this.db.query<{ id: string }>('SELECT id FROM document WHERE sha256 = ? AND deleted_at IS NULL LIMIT 1', [sha]);
    if (dup) {
      if (link) await this.link(dup.id, link.entityType, link.entityId, link.relation);
      return { id: dup.id, duplicate: true };
    }
    const storageKey = uuidv7();
    const fileKeyRaw = randomBytes(32);
    const fileKey = await importAesKey(fileKeyRaw);
    const cipher = await aesEncrypt(fileKey, input.bytes, FILE_AAD(storageKey));
    const wrapped = toBase64(await aesEncrypt(this.dataKey, fileKeyRaw, KEY_AAD(storageKey)));
    fileKeyRaw.fill(0);
    await this.blobs.write(this.path(storageKey), cipher);
    let id: string;
    try {
      id = await this.store.create('document', {
        title, mime: input.mime, size: input.bytes.length, sha256: sha, storage_key: storageKey, wrapped_file_key: wrapped,
        ocr_text: clean(input.text), category: input.category ?? 'sonstiges', issued_at: input.issuedAt || null,
      });
    } catch (e) {
      await this.blobs.remove(this.path(storageKey));
      throw e;
    }
    if (link) await this.link(id, link.entityType, link.entityId, link.relation);
    return { id, duplicate: false };
  }

  private async row(id: string): Promise<DocumentRow> {
    const [r] = await this.db.query<DocumentRow>('SELECT * FROM document WHERE id = ?', [id]);
    if (!r) throw new DocumentError('Dokument nicht gefunden');
    return r;
  }

  private async fileKey(r: Pick<DocumentRow, 'storage_key' | 'wrapped_file_key'>, key = this.dataKey) {
    const raw = await aesDecrypt(key, fromBase64(r.wrapped_file_key), KEY_AAD(r.storage_key));
    try { return await importAesKey(raw); } finally { raw.fill(0); }
  }

  /** Entschlüsselt den Inhalt und prüft ihn gegen die gespeicherte Prüfsumme. */
  async read(id: string): Promise<{ bytes: Uint8Array; doc: DocumentRow }> {
    const r = await this.row(id);
    const cipher = await this.blobs.read(this.path(r.storage_key));
    if (!cipher) throw new DocumentError('Datei fehlt im Speicher. Bitte aus einem Backup wiederherstellen.');
    let bytes: Uint8Array;
    try {
      bytes = await aesDecrypt(await this.fileKey(r), cipher, FILE_AAD(r.storage_key));
    } catch {
      throw new DocumentError('Datei ist beschädigt oder wurde verändert');
    }
    if ((await sha256Hex(bytes)) !== r.sha256) throw new DocumentError('Prüfsumme stimmt nicht');
    return { bytes, doc: r };
  }

  async update(id: string, patch: { title: string; category?: string | null; issuedAt?: string | null; text?: string | null }, version?: number) {
    const title = clean(patch.title);
    if (!title) throw new DocumentError('Titel fehlt');
    if (patch.category && !(patch.category in DOCUMENT_CATEGORY_LABEL)) throw new DocumentError('Kategorie ungültig');
    if (patch.issuedAt && !DATE.test(patch.issuedAt)) throw new DocumentError('Datum ungültig');
    await this.store.update('document', id, { title, category: patch.category ?? 'sonstiges', issued_at: patch.issuedAt || null, ocr_text: clean(patch.text) }, version);
  }

  /** In den Papierkorb. Die verschlüsselte Datei bleibt bis zum endgültigen Löschen erhalten. */
  async delete(id: string) {
    await this.store.softDelete('document', id);
  }

  async list(opts: { category?: string | null; includeDeleted?: boolean } = {}): Promise<DocumentInfo[]> {
    const where = ['1 = 1'];
    const params: string[] = [];
    if (!opts.includeDeleted) where.push('d.deleted_at IS NULL');
    if (opts.category) { where.push('d.category = ?'); params.push(opts.category); }
    return this.db.query<DocumentInfo>(`
      SELECT d.id, d.title, d.mime, d.size, d.sha256, d.storage_key, d.ocr_text, d.category, d.issued_at, d.created_at, d.version,
        (SELECT COUNT(*) FROM link l WHERE l.to_type = 'document' AND l.to_id = d.id) AS links
      FROM document d WHERE ${where.join(' AND ')} ORDER BY COALESCE(d.issued_at, substr(d.created_at, 1, 10)) DESC, d.created_at DESC`, params);
  }

  async get(id: string): Promise<DocumentInfo | null> {
    return (await this.list({ includeDeleted: true })).find((d) => d.id === id) ?? null;
  }

  async link(documentId: string, entityType: string, entityId: string, relation = 'beleg') {
    await this.store.link(entityType, entityId, 'document', documentId, relation);
  }

  async unlink(documentId: string, entityType: string, entityId: string) {
    await this.db.run("DELETE FROM link WHERE from_type = ? AND from_id = ? AND to_type = 'document' AND to_id = ?", [entityType, entityId, documentId]);
  }

  /** Dokumente, die an einem Eintrag hängen (ohne Papierkorb). */
  async documentsFor(entityType: string, entityId: string): Promise<(DocumentInfo & { relation: string })[]> {
    return this.db.query<DocumentInfo & { relation: string }>(`
      SELECT d.id, d.title, d.mime, d.size, d.sha256, d.storage_key, d.ocr_text, d.category, d.issued_at, d.created_at, d.version, l.relation,
        (SELECT COUNT(*) FROM link x WHERE x.to_type = 'document' AND x.to_id = d.id) AS links
      FROM link l JOIN document d ON d.id = l.to_id
      WHERE l.from_type = ? AND l.from_id = ? AND l.to_type = 'document' AND d.deleted_at IS NULL ORDER BY l.created_at`, [entityType, entityId]);
  }

  /** Einträge, mit denen ein Dokument verknüpft ist. */
  async linksOf(documentId: string): Promise<DocumentLink[]> {
    return this.db.query<DocumentLink>("SELECT from_type AS entity_type, from_id AS entity_id, relation FROM link WHERE to_type = 'document' AND to_id = ? ORDER BY created_at", [documentId]);
  }

  /** Entfernt verschlüsselte Dateien endgültig gelöschter Dokumente. */
  async removeFiles(storageKeys: string[]) {
    for (const k of storageKeys) {
      const [still] = await this.db.query<{ id: string }>('SELECT id FROM document WHERE storage_key = ?', [k]);
      if (!still) await this.blobs.remove(this.path(k));
    }
  }

  /** Verschlüsselte Dateien aller Dokumente (auch im Papierkorb) für das Backup. */
  async exportFiles(): Promise<{ name: string; bytes: Uint8Array }[]> {
    const rows = await this.db.query<{ storage_key: string }>('SELECT storage_key FROM document');
    const out: { name: string; bytes: Uint8Array }[] = [];
    for (const r of rows) {
      const b = await this.blobs.read(this.path(r.storage_key));
      if (b) out.push({ name: `docs/${r.storage_key}.bin`, bytes: b });
    }
    return out;
  }

  /** Schreibt Dateien aus einem Backup zurück (vorhandene Dateien bleiben unverändert). */
  async importFiles(files: { name: string; bytes: Uint8Array }[]) {
    for (const f of files) {
      const m = /^docs\/([0-9a-f-]{36})\.bin$/.exec(f.name);
      if (m) await this.blobs.write(this.path(m[1]!), f.bytes);
    }
  }

  /** Nach Schlüsselwechsel (Wiederherstellung von anderer Einrichtung): Dateischlüssel neu umschließen. */
  async rewrapKeys(oldKey: CryptoKey, newKey: CryptoKey) {
    const rows = await this.db.query<{ id: string; storage_key: string; wrapped_file_key: string }>('SELECT id, storage_key, wrapped_file_key FROM document');
    for (const r of rows) {
      const raw = await aesDecrypt(oldKey, fromBase64(r.wrapped_file_key), KEY_AAD(r.storage_key));
      const wrapped = toBase64(await aesEncrypt(newKey, raw, KEY_AAD(r.storage_key)));
      raw.fill(0);
      await this.db.run('UPDATE document SET wrapped_file_key = ? WHERE id = ?', [wrapped, r.id]);
    }
  }

  async usage(): Promise<{ count: number; bytes: number }> {
    const [r] = await this.db.query<{ count: number; bytes: number | null }>('SELECT COUNT(*) AS count, SUM(size) AS bytes FROM document WHERE deleted_at IS NULL');
    return { count: r?.count ?? 0, bytes: r?.bytes ?? 0 };
  }
}
