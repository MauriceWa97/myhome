import type { SqlDatabase } from '../core/db/types';
import { WorkerDatabase } from '../core/db/workerDatabase';
import { migrate, schemaVersions } from '../core/db/migrations';
import { DATASPACE_FILES, type Dataspace } from '../core/dataspace';
import { EntityStore } from '../core/repo/entityStore';
import { ModuleRegistry } from '../core/modules/registry';
import { MODULES } from '../modules/catalog';
import { Settings } from '../core/settings';
import { logger } from '../core/log';
import { uuidv7, nowIso } from '../core/ids';
import { DEFAULT_ARGON2 } from '../core/crypto/kdf';
import {
  newMasterSecret, newRecoveryKey, openSession, unwrapSecret, wrapWithPasskeyPrf, wrapWithPassphrase, wrapWithRecovery,
  type UnlockInput, type VaultSession, type WrappedSecret,
} from '../core/crypto/keyring';
import { createBackup, openBackup, backupFileName, type BackupHeader } from '../core/backup/backupFormat';
import { fromBase64 } from '../core/crypto/encoding';
import { evaluatePrf, registerPasskey } from '../platform/passkey';
import { requestPersistence, writeLocalSnapshot } from '../platform/storage';
import { evaluateNotices } from '../core/notices';
import { APP_VERSION } from './version';

export interface BackupRecord {
  at: string;
  name: string;
  size: number;
  verified: boolean;
}

/**
 * Zentrale Anwendungsschicht: verbindet Datenbank, Schlüssel, Module und Backup.
 * Die Produktiv-DB enthält den Schlüsselbund; der Simulationsraum ist eine eigene DB-Datei.
 */
export class AppService {
  readonly registry = new ModuleRegistry(MODULES);
  private prodDb!: SqlDatabase;
  private activeDb!: SqlDatabase;
  dataspace: Dataspace = 'produktiv';
  session: VaultSession | null = null;
  persistent: boolean | null = null;

  static async start(): Promise<AppService> {
    const app = new AppService();
    app.prodDb = await app.openAndMigrate('produktiv');
    app.activeDb = app.prodDb;
    logger.attach(app.prodDb);
    app.registry.applyEnabled(await app.prodSettings.get<string[] | null>('modules.enabled', null));
    app.persistent = await requestPersistence();
    logger.info('app', 'gestartet', `Version ${APP_VERSION}`);
    return app;
  }

  private async openAndMigrate(ds: Dataspace): Promise<SqlDatabase> {
    const db = await WorkerDatabase.open(DATASPACE_FILES[ds]);
    const result = await migrate(db, this.registry.migrationSets(), async () => {
      const ok = await writeLocalSnapshot(`vor-migration-${ds}.sqlite3`, await db.exportBytes());
      logger.info('migration', ok ? 'sicherungskopie-erstellt' : 'sicherungskopie-nicht-moeglich');
    });
    if (result.applied.length) logger.info('migration', 'angewendet', result.applied.map((a) => `${a.module}@${a.version}`).join(','));
    return db;
  }

  get db() { return this.activeDb; }
  get store() { return new EntityStore(this.activeDb, this.dataspace); }
  get settings() { return new Settings(this.activeDb); }
  /** Geräte- und Sicherheitseinstellungen liegen immer im Produktivraum. */
  get prodSettings() { return new Settings(this.prodDb); }
  get dbInfo() { return this.activeDb.info(); }

  // ---------- Schlüsselbund ----------
  async keyring(): Promise<(WrappedSecret & { id: string; label: string })[]> {
    const rows = await this.prodDb.query<{ id: string; label: string; data: string }>('SELECT id, label, data FROM keyring ORDER BY created_at');
    return rows.map((r) => ({ ...(JSON.parse(r.data) as WrappedSecret), id: r.id, label: r.label }));
  }

  async isSetUp() {
    return (await this.keyring()).some((k) => k.kind === 'passphrase');
  }

  private async storeKey(w: WrappedSecret, label: string) {
    await this.prodDb.run('INSERT INTO keyring (id, kind, label, data, created_at) VALUES (?, ?, ?, ?, ?)', [uuidv7(), w.kind, label, JSON.stringify(w), nowIso()]);
  }

  /** Ersteinrichtung. Gibt den Wiederherstellungsschlüssel zur Anzeige zurück. */
  async setup(passphrase: string): Promise<{ recoveryDisplay: string; secret: Uint8Array }> {
    if (await this.isSetUp()) throw new Error('MyHome ist bereits eingerichtet');
    const secret = newMasterSecret();
    const rk = newRecoveryKey();
    await this.storeKey(await wrapWithPassphrase(secret, passphrase, DEFAULT_ARGON2), 'Passphrase');
    await this.storeKey(await wrapWithRecovery(secret, rk.bytes), 'Wiederherstellungsschlüssel');
    rk.bytes.fill(0);
    this.session = await openSession(secret);
    logger.info('sicherheit', 'eingerichtet');
    return { recoveryDisplay: rk.display, secret };
  }

  async unlock(input: UnlockInput): Promise<void> {
    const entry = (await this.keyring()).find((k) => k.kind === input.kind);
    if (!entry) throw new Error('Kein passender Schlüssel eingerichtet');
    const secret = await unwrapSecret(entry, input);
    this.session = await openSession(secret);
    secret.fill(0);
    logger.info('sicherheit', 'entsperrt', input.kind);
  }

  async unlockWithFaceId(): Promise<void> {
    const entry = (await this.keyring()).find((k) => k.kind === 'passkey');
    if (!entry?.credentialId || !entry.prfSalt) throw new Error('Face ID ist nicht eingerichtet');
    const prfOutput = await evaluatePrf(entry.credentialId, fromBase64(entry.prfSalt));
    await this.unlock({ kind: 'passkey', prfOutput });
  }

  /** Richtet Face ID ein. Benötigt das Hauptgeheimnis (direkt nach Einrichtung oder per Passphrase). */
  async enableFaceId(secretOrPassphrase: Uint8Array | string): Promise<void> {
    let secret: Uint8Array;
    if (typeof secretOrPassphrase === 'string') {
      const entry = (await this.keyring()).find((k) => k.kind === 'passphrase')!;
      secret = await unwrapSecret(entry, { kind: 'passphrase', passphrase: secretOrPassphrase });
    } else secret = secretOrPassphrase;
    try {
      const reg = await registerPasskey();
      await this.prodDb.run("DELETE FROM keyring WHERE kind = 'passkey'");
      await this.storeKey(await wrapWithPasskeyPrf(secret, reg.prfOutput, reg.credentialId, reg.prfSalt), 'Face ID (Passkey)');
      reg.prfOutput.fill(0);
      logger.info('sicherheit', 'faceid-eingerichtet');
    } finally {
      secret.fill(0);
    }
  }

  async disableFaceId() {
    await this.prodDb.run("DELETE FROM keyring WHERE kind = 'passkey'");
  }

  lock() {
    this.session = null;
    logger.info('sicherheit', 'gesperrt');
  }

  // ---------- Module ----------
  /** Ändert die Aktivierung sofort (synchron) und speichert sie anschließend. */
  setModuleEnabled(id: string, on: boolean): Promise<void> {
    this.registry.setEnabled(id, on);
    return this.prodSettings.set('modules.enabled', this.registry.enabledIds());
  }

  // ---------- Datenräume ----------
  async switchDataspace(ds: Dataspace) {
    if (ds === this.dataspace) return;
    if (this.activeDb !== this.prodDb) await this.activeDb.close();
    this.activeDb = ds === 'produktiv' ? this.prodDb : await this.openAndMigrate('simulation');
    this.dataspace = ds;
    logger.info('datenraum', 'gewechselt', ds);
  }

  // ---------- Backup ----------
  async createBackup(): Promise<{ bytes: Uint8Array; name: string; header: BackupHeader }> {
    if (!this.session) throw new Error('Gesperrt');
    const { bytes, header } = await createBackup({
      session: this.session,
      keys: await this.keyring(),
      files: [{ name: 'db.sqlite3', bytes: await this.prodDb.exportBytes() }],
      appVersion: APP_VERSION,
      dataspace: 'produktiv',
      schemaVersions: await schemaVersions(this.prodDb),
    });
    return { bytes, name: backupFileName(header), header };
  }

  async recordBackup(rec: BackupRecord) {
    const s = this.prodSettings;
    const list = await s.get<BackupRecord[]>('backup.history', []);
    await s.set('backup.history', [rec, ...list].slice(0, 50));
    await s.set('backup.lastAt', rec.at);
    logger.info('backup', 'erstellt', `${rec.size} Bytes`);
  }

  async verifyBackup(bytes: Uint8Array, input: UnlockInput) {
    const { header, files } = await openBackup(bytes, input);
    return { header, files: files.map((f) => ({ name: f.name, size: f.bytes.length })) };
  }

  /** Stellt ein Backup wieder her. Vorher wird der aktuelle Stand lokal gesichert. */
  async restoreBackup(bytes: Uint8Array, input: UnlockInput) {
    const { header, files } = await openBackup(bytes, input);
    const dbFile = files.find((f) => f.name === 'db.sqlite3');
    if (!dbFile) throw new Error('Backup enthält keine Datenbank');
    await writeLocalSnapshot('vor-wiederherstellung.sqlite3', await this.prodDb.exportBytes());
    await this.prodDb.importBytes(dbFile.bytes);
    await migrate(this.prodDb, this.registry.migrationSets());
    if (this.dataspace !== 'produktiv') await this.switchDataspace('produktiv');
    this.registry.applyEnabled(await this.prodSettings.get<string[] | null>('modules.enabled', null));
    await this.unlock(input);
    logger.info('backup', 'wiederhergestellt', header.backupId);
    return header;
  }

  // ---------- Hinweise ----------
  async refreshNotices() {
    await evaluateNotices(this.activeDb, this.registry, {
      lastBackupAt: await this.prodSettings.get<string | null>('backup.lastAt', null),
      persistentStorage: this.persistent,
    });
  }
}
