import type { SqlDatabase } from '../core/db/types';
import { normalizeProfiles, validateProfile, type ConnStatus, type RemoteProfile, type Route, type Via } from '../modules/devices/remote';
import { VaultFiles, WorkerDatabase, type LegacyData } from '../core/db/workerDatabase';
import { migrate, schemaVersions } from '../core/db/migrations';
import type { Dataspace } from '../core/dataspace';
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
import { createBackup, openBackup, backupFileName, verifyBackupWithSession, type BackupHeader } from '../core/backup/backupFormat';
import { AutoBackup, backupStatus, type AutoBackupReason } from '../core/backup/autoBackup';
import { storageEstimate } from '../platform/storage';
import { fromBase64 } from '../core/crypto/encoding';
import { evaluatePrf, registerPasskey } from '../platform/passkey';
import { requestPersistence } from '../platform/storage';
import { KEYRING_FILE, KEYRING_LOCAL_STORAGE, pickKeyring, serializeKeyring, type KeyEntry } from '../core/crypto/keyringFile';
import { evaluateNotices, openNotices } from '../core/notices';
import { weeklyReview } from '../core/weeklyReview';
import { Presence } from '../core/presence';
import { NfcTags } from '../core/nfc';
import { buildSnapshot, type WidgetFull, type WidgetPrivacy } from '../core/widgetData';
import { formatMoney, sum as sumMoney, money as toMoney } from '../core/money';
import { addToHistory, dueAlarms, fromCalendar, fromNotices, fromPantry, fromReceivables, normalizeNotifyPrefs, remindersIcs, upcomingAlarms, type HistoryEntry, type NotifyPrefs, type Reminder } from '../core/notify';
import { makeTemplate, validTemplates, type QuickTemplate } from '../core/quickLink';
import { Assistant, BADGE_MODES, badgeCount, type BadgeMode } from '../core/assistant';
import { setBadge } from '../platform/badge';
import { APP_VERSION } from './version';
import { Ledger } from '../modules/finance/ledger';
import { Planning } from '../modules/planning/planning';
import { Contracts } from '../modules/contracts/contracts';
import { DocumentStore } from '../core/documents';
import { Insurance } from '../modules/insurance/insurance';
import { Orders } from '../modules/orders/orders';
import { Wishlist } from '../modules/wishlist/wishlist';
import { Tasks } from '../core/tasks';
import { Calendar } from '../modules/calendar/calendar';
import { Inventory } from '../modules/inventory/inventory';
import { Warranty } from '../modules/warranty/warranty';
import { Manuals } from '../modules/manuals/manuals';
import { Maintenance } from '../modules/maintenance/maintenance';
import { Lease } from '../modules/lease/lease';
import { Movein } from '../modules/movein/movein';
import { Emergency } from '../modules/emergency/emergency';
import { Pantry } from '../modules/pantry/pantry';
import { Shopping } from '../modules/shopping/shopping';
import { Recipes } from '../modules/recipes/recipes';
import { Cleaning } from '../modules/cleaning/cleaning';
import { Laundry } from '../modules/laundry/laundry';
import { Meters } from '../core/meters';
import { EnergyCosts } from '../core/energyCosts';
import { Climate } from '../modules/climate/climate';
import { Simulator } from '../sim/simulator';
import { Devices } from '../modules/devices/devices';
import { DomainEvents } from '../core/events';
import { Automations } from '../modules/automations/automations';
import { Waste } from '../modules/waste/waste';
import { localDate } from '../modules/core';

export interface BackupRecord {
  at: string;
  name: string;
  size: number;
  verified: boolean;
}

/**
 * Zentrale Anwendungsschicht: verbindet Datenbank, Schlüssel, Module und Backup.
 *
 * Ablauf (E-05): Schlüsselbund-Datei laden → einrichten/entsperren → verschlüsselte
 * Datenbank öffnen und migrieren. Vor dem Entsperren ist keine Datenbank geöffnet;
 * beim Sperren wird sie geschlossen und der Schlüssel verworfen.
 */
export class AppService {
  readonly registry = new ModuleRegistry(MODULES);
  /** Domain-Events (nur im Speicher). */
  readonly events = new DomainEvents();
  private readonly vault = new VaultFiles();
  private keys: KeyEntry[] = [];
  private legacy: LegacyData | null = null;
  private prodDb: WorkerDatabase | null = null;
  private activeDb: WorkerDatabase | null = null;
  private closing: Promise<void> = Promise.resolve();
  dataspace: Dataspace = 'produktiv';
  session: VaultSession | null = null;
  persistent: boolean | null = null;
  /** Zwischengespeichert, weil die Sperrlogik auch ohne geöffnete Datenbank laufen muss. */
  autoLockSeconds = 60;

  static async start(): Promise<AppService> {
    const app = new AppService();
    await app.loadKeyring();
    app.persistent = await requestPersistence();
    return app;
  }

  // ---------- Schlüsselbund ----------
  private async loadKeyring() {
    let local: string | null = null;
    try { local = localStorage.getItem(KEYRING_LOCAL_STORAGE); } catch { /* privat */ }
    const picked = pickKeyring(await this.vault.readText(KEYRING_FILE), local);
    this.keys = picked.entries;
    if (picked.source === 'local') await this.vault.writeText(KEYRING_FILE, serializeKeyring(this.keys));

    // Altbestand aus Version 0.1 (unverschlüsselte Datenbank mit Schlüsselbund-Tabelle)
    const legacy = await this.vault.legacyRead();
    if (legacy) {
      if (!this.keys.length && legacy.keyring.length) {
        this.keys = legacy.keyring.map((r) => ({ ...(JSON.parse(r.data) as WrappedSecret), id: uuidv7(), label: r.label, createdAt: nowIso() }));
        await this.saveKeyring();
        logger.info('migration', 'schluesselbund-uebernommen');
      }
      if (legacy.files.produktiv || legacy.files.simulation) this.legacy = legacy;
      else await this.vault.legacyRemove();
    }
  }

  private async saveKeyring() {
    const text = serializeKeyring(this.keys);
    await this.vault.writeText(KEYRING_FILE, text);
    try { localStorage.setItem(KEYRING_LOCAL_STORAGE, text); } catch { /* Kopie ist optional */ }
  }

  async keyring(): Promise<KeyEntry[]> {
    return this.keys;
  }

  async isSetUp() {
    return this.keys.some((k) => k.kind === 'passphrase');
  }

  private addKey(w: WrappedSecret, label: string) {
    this.keys.push({ ...w, id: uuidv7(), label, createdAt: nowIso() });
  }

  /** Ersteinrichtung. Gibt den Wiederherstellungsschlüssel zur Anzeige zurück. */
  async setup(passphrase: string): Promise<{ recoveryDisplay: string; secret: Uint8Array }> {
    if (await this.isSetUp()) throw new Error('MyHome ist bereits eingerichtet');
    const secret = newMasterSecret();
    const rk = newRecoveryKey();
    this.keys = [];
    this.addKey(await wrapWithPassphrase(secret, passphrase, DEFAULT_ARGON2), 'Passphrase');
    this.addKey(await wrapWithRecovery(secret, rk.bytes), 'Wiederherstellungsschlüssel');
    rk.bytes.fill(0);
    await this.saveKeyring();
    await this.openData(await openSession(secret));
    logger.info('sicherheit', 'eingerichtet');
    return { recoveryDisplay: rk.display, secret };
  }

  async unlock(input: UnlockInput): Promise<void> {
    const entry = this.keys.find((k) => k.kind === input.kind);
    if (!entry) throw new Error('Kein passender Schlüssel eingerichtet');
    const secret = await unwrapSecret(entry, input);
    const session = await openSession(secret);
    secret.fill(0);
    await this.openData(session);
    logger.info('sicherheit', 'entsperrt', input.kind);
  }

  async unlockWithFaceId(): Promise<void> {
    const entry = this.keys.find((k) => k.kind === 'passkey');
    if (!entry?.credentialId || !entry.prfSalt) throw new Error('Face ID ist nicht eingerichtet');
    const prfOutput = await evaluatePrf(entry.credentialId, fromBase64(entry.prfSalt));
    await this.unlock({ kind: 'passkey', prfOutput });
  }

  /** Prüft Face ID samt Schlüsselableitung, ohne die Sitzung zu verändern (Diagnose). */
  async verifyFaceId(): Promise<void> {
    const entry = this.keys.find((k) => k.kind === 'passkey');
    if (!entry?.credentialId || !entry.prfSalt) throw new Error('Face ID ist nicht eingerichtet');
    const prfOutput = await evaluatePrf(entry.credentialId, fromBase64(entry.prfSalt));
    (await unwrapSecret(entry, { kind: 'passkey', prfOutput })).fill(0);
    prfOutput.fill(0);
  }

  /** Richtet Face ID ein. Benötigt das Hauptgeheimnis (direkt nach Einrichtung oder per Passphrase). */
  async enableFaceId(secretOrPassphrase: Uint8Array | string): Promise<void> {
    let secret: Uint8Array;
    if (typeof secretOrPassphrase === 'string') {
      const entry = this.keys.find((k) => k.kind === 'passphrase')!;
      secret = await unwrapSecret(entry, { kind: 'passphrase', passphrase: secretOrPassphrase });
    } else secret = secretOrPassphrase;
    try {
      const reg = await registerPasskey();
      const w = await wrapWithPasskeyPrf(secret, reg.prfOutput, reg.credentialId, reg.prfSalt);
      reg.prfOutput.fill(0);
      this.keys = this.keys.filter((k) => k.kind !== 'passkey');
      this.addKey(w, 'Face ID (Passkey)');
      await this.saveKeyring();
      logger.info('sicherheit', 'faceid-eingerichtet');
    } finally {
      secret.fill(0);
    }
  }

  async disableFaceId() {
    this.keys = this.keys.filter((k) => k.kind !== 'passkey');
    await this.saveKeyring();
  }

  /** Sperrt: Datenbanken schließen (letzter Stand wird verschlüsselt gespeichert), Schlüssel verwerfen. */
  lock(): Promise<void> {
    if (!this.session) return this.closing;
    logger.info('sicherheit', 'gesperrt');
    logger.attach(null);
    this.session = null;
    const dbs = [...new Set([this.activeDb, this.prodDb])].filter((d): d is WorkerDatabase => !!d);
    this.prodDb = this.activeDb = null;
    this.dataspace = 'produktiv';
    this.closing = Promise.all(dbs.map((d) => d.close().catch(() => undefined))).then(() => undefined);
    return this.closing;
  }

  // ---------- Datenbank ----------
  private async openData(session: VaultSession) {
    await this.closing;
    this.session = session;
    try {
      this.prodDb = await this.openAndMigrate('produktiv');
    } catch (e) {
      this.session = null;
      throw e;
    }
    this.activeDb = this.prodDb;
    this.dataspace = 'produktiv';
    logger.attach(this.prodDb);
    if (this.legacy) await this.importLegacy(this.legacy);
    this.registry.applyEnabled(await this.prodSettings.get<string[] | null>('modules.enabled', null));
    this.autoLockSeconds = await this.prodSettings.get<number>('security.autoLockSeconds', 60);
    logger.info('app', 'daten-geoeffnet', `Version ${APP_VERSION}`);
  }

  private async openAndMigrate(ds: Dataspace): Promise<WorkerDatabase> {
    if (!this.session) throw new Error('Gesperrt');
    const db = await WorkerDatabase.open(ds, this.session.dbKey);
    const result = await migrate(db, this.registry.migrationSets(), async () => {
      await db.snapshot('vor-migration');
      logger.info('migration', 'sicherungskopie-erstellt');
    });
    if (result.applied.length) logger.info('migration', 'angewendet', result.applied.map((a) => `${a.module}@${a.version}`).join(','));
    if (await new Ledger(db, new EntityStore(db, ds)).ensureDefaultCategories()) logger.info('finanzen', 'standardkategorien-angelegt', ds);
    return db;
  }

  /** Übernimmt unverschlüsselte Daten aus Version 0.1 in die verschlüsselte Ablage und löscht die Altdateien. */
  private async importLegacy(legacy: LegacyData) {
    const prod = this.prodDb!;
    const done = await new Settings(prod).get<string | null>('legacy.importedAt', null);
    if (!done) {
      if (legacy.files.produktiv) {
        await prod.importBytes(legacy.files.produktiv);
        await migrate(prod, this.registry.migrationSets());
        await prod.run('DELETE FROM keyring'); // Schlüsselbund liegt jetzt in eigener Datei
      }
      if (legacy.files.simulation) {
        const sim = await this.openAndMigrate('simulation');
        await sim.importBytes(legacy.files.simulation);
        await migrate(sim, this.registry.migrationSets());
        await sim.close();
      }
      await new Settings(prod).set('legacy.importedAt', nowIso());
    }
    await this.vault.legacyRemove();
    this.legacy = null;
    logger.info('migration', 'altbestand-verschluesselt-uebernommen');
  }

  private need(): WorkerDatabase {
    if (!this.activeDb) throw new Error('Gesperrt');
    return this.activeDb;
  }

  get db(): SqlDatabase { return this.need(); }
  get store() { return new EntityStore(this.need(), this.dataspace); }
  get settings() { return new Settings(this.need()); }
  /** Haushaltsbuch des aktiven Datenraums. */
  get ledger() { return new Ledger(this.need(), this.store); }
  get planning() { return new Planning(this.need(), this.store, this.ledger); }
  get contracts() { return new Contracts(this.need(), this.store, this.ledger); }
  get insurance() { return new Insurance(this.need(), this.store, this.contracts, this.ledger); }
  get tasks() { return new Tasks(this.need(), this.store); }
  get waste() { return new Waste(this.need(), this.store); }
  get calendar() {
    const on = (id: string) => this.registry.isEnabled(id);
    return new Calendar(this.need(), this.store, { tasks: this.tasks, ledger: on('finance.ledger') ? this.ledger : null, orders: on('org.orders') ? this.orders : null, waste: on('org.waste') ? this.waste : null, activeModules: new Set(this.registry.enabledIds()) });
  }
  get orders() { return new Orders(this.need(), this.store, this.ledger); }
  get inventory() {
    const warranty = this.registry.isEnabled('home.warranty') ? this.warranty : null;
    const maintenance = this.registry.isEnabled('home.maintenance') ? this.maintenance : null;
    return new Inventory(this.need(), this.store, this.registry.isEnabled('org.orders') ? this.orders : null, async (id) => {
      if (warranty) await warranty.itemChanged(id);
      if (maintenance) await maintenance.itemChanged(id);
    });
  }
  get warranty() { return new Warranty(this.need(), this.store); }
  get manuals() { return new Manuals(this.need(), this.store); }
  get lease() { return new Lease(this.need(), this.store, this.registry.isEnabled('finance.ledger') ? this.ledger : null); }
  get movein() { return new Movein(this.need(), this.store, this.tasks); }
  get cleaning() { return new Cleaning(this.need(), this.store, this.tasks, this.registry.isEnabled('household.pantry') ? this.pantry : null); }
  get meters() { return new Meters(this.need(), this.store); }
  /** Nur im Simulationsraum, sonst Fehler. */
  get simulator() { return new Simulator(this.need(), this.store); }
  get devices() { return new Devices(this.need(), this.store, this.events); }
  get assistant() { return new Assistant(this.settings, this.registry); }
  /** Wochenrückblick (letzte 7 Tage) aus den aktiven Modulen. */
  weeklyReview(now = new Date()) {
    const on = (id: string) => this.registry.isEnabled(id);
    return weeklyReview({
      db: this.need(), activeModules: new Set(this.registry.enabledIds()),
      ledger: on('finance.ledger') ? this.ledger : null,
      tasks: on('org.tasks') ? this.tasks : null,
      pantry: on('household.pantry') ? this.pantry : null,
      meters: ['energy.power', 'energy.climate', 'energy.water'].some(on) ? this.meters : null,
    }, localDate(now));
  }
  get automations() { return new Automations(this.need(), this.store, this.devices); }
  /** Erneute Identitätsprüfung für Aktionen der Sicherheitsklasse „hoch“: Face ID, sonst Passphrase. */
  /** Bestätigung für Aktionen der Sicherheitsklasse „hoch“; Fehlversuche landen im Fehlerprotokoll (ohne Eingabe). */
  async confirmIdentity(passphrase?: string): Promise<void> {
    try {
      if (passphrase) {
        const entry = this.keys.find((k) => k.kind === 'passphrase');
        if (!entry) throw new Error('Keine Passphrase eingerichtet');
        try { (await unwrapSecret(entry, { kind: 'passphrase', passphrase })).fill(0); } catch { throw new Error('Passphrase falsch'); }
        return;
      }
      await this.verifyFaceId();
    } catch (e) {
      logger.warn('sicherheit', 'bestaetigung-fehlgeschlagen', passphrase ? 'passphrase' : 'face-id');
      throw e;
    }
  }
  get hasFaceId() { return this.keys.some((k) => k.kind === 'passkey'); }
  get climate() { return new Climate(this.need(), this.store); }
  get energyCosts() { return new EnergyCosts(this.need(), this.store, this.meters); }
  get laundry() { return new Laundry(this.need(), this.store, this.registry.isEnabled('household.pantry') ? this.pantry : null); }
  get recipes() { return new Recipes(this.need(), this.store, this.registry.isEnabled('household.pantry') ? this.pantry : null, this.registry.isEnabled('household.shopping') ? this.shopping : null); }
  get shopping() { return new Shopping(this.need(), this.store, this.registry.isEnabled('household.pantry') ? this.pantry : null, this.registry.isEnabled('finance.ledger') ? this.ledger : null); }
  get pantry() { return new Pantry(this.need(), this.store); }
  get emergency() { return new Emergency(this.need(), this.store); }
  get maintenance() { return new Maintenance(this.need(), this.store, this.tasks, this.registry.isEnabled('finance.ledger') ? this.ledger : null); }
  get wishlist() { return new Wishlist(this.need(), this.store, this.planning, this.registry.isEnabled('org.orders') ? this.orders : null); }
  /** Verschlüsselte Dokumentablage des aktiven Datenraums. */
  get documents() {
    if (!this.session) throw new Error('Gesperrt');
    return new DocumentStore(this.need(), this.store, this.vault.blobs, this.session.dataKey, this.dataspace);
  }

  /** Aus dem Papierkorb wiederherstellen; abhängige Fristen werden neu berechnet. */
  async restore(table: string, id: string) {
    await this.store.restore(table, id);
    const on = (m: string) => this.registry.isEnabled(m);
    if (table === 'item' && on('home.warranty')) await this.warranty.itemChanged(id);
    if (table === 'item' && on('home.maintenance')) await this.maintenance.itemChanged(id);
    if ((table === 'war_guarantee' || table === 'war_statutory') && on('home.warranty')) await this.warranty.syncDeadline(table, id);
    if (table === 'ord_order' && on('org.orders')) await this.orders.syncDeadline(id);
    if ((table === 'lease_statement' || table === 'lease_defect' || table === 'lease_letter') && on('home.lease')) await this.lease.syncDeadline(table, id);
  }

  /** Endgültig löschen (Papierkorb); entfernt bei Dokumenten auch die verschlüsselte Datei. */
  async purge(table: string, id: string) {
    const key = table === 'document' ? (await this.need().query<{ storage_key: string }>('SELECT storage_key FROM document WHERE id = ?', [id]))[0]?.storage_key : undefined;
    await this.store.purge(table, id);
    if (key) await this.documents.removeFiles([key]);
  }

  /** Leert Papierkorb-Einträge älter als `days` Tage (inkl. Dokumentdateien). */
  async purgeExpired(days: number, now = new Date()) {
    const limit = new Date(now.getTime() - days * 86_400_000).toISOString();
    let n = 0;
    for (const t of await this.store.trash()) {
      if (t.deleted_at < limit) { await this.purge(t.table, t.id); n++; }
    }
    return n;
  }
  /** Geräte- und Sicherheitseinstellungen liegen immer im Produktivraum. */
  get prodSettings() {
    if (!this.prodDb) throw new Error('Gesperrt');
    return new Settings(this.prodDb);
  }
  get dbInfo() { return this.need().info(); }

  async setAutoLockSeconds(s: number) {
    this.autoLockSeconds = s;
    await this.prodSettings.set('security.autoLockSeconds', s);
  }

  /** Verschlüsselte lokale Sicherungskopie des aktiven Datenraums. */
  async snapshot(name: string) {
    return this.need().snapshot(name);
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
    if (!this.prodDb) throw new Error('Gesperrt');
    if (this.activeDb && this.activeDb !== this.prodDb) await this.activeDb.close();
    this.activeDb = ds === 'produktiv' ? this.prodDb : await this.openAndMigrate('simulation');
    this.dataspace = ds;
    logger.info('datenraum', 'gewechselt', ds);
  }

  // ---------- Backup ----------
  async createBackup(): Promise<{ bytes: Uint8Array; name: string; header: BackupHeader }> {
    if (!this.session) throw new Error('Gesperrt');
    const { bytes, header } = await createBackup({
      session: this.session,
      keys: this.keys,
      files: [
        { name: 'db.sqlite3', bytes: await this.prodDb!.exportBytes() },
        ...await new DocumentStore(this.prodDb!, new EntityStore(this.prodDb!, 'produktiv'), this.vault.blobs, this.session.dataKey, 'produktiv').exportFiles(),
      ],
      appVersion: APP_VERSION,
      dataspace: 'produktiv',
      schemaVersions: await schemaVersions(this.prodDb!),
    });
    return { bytes, name: backupFileName(header), header };
  }

  /** Automatische lokale Sicherungen (11.1). Nur Produktivraum, nur entsperrt. */
  get autoBackup(): AutoBackup {
    if (!this.prodDb || !this.session) throw new Error('Gesperrt');
    const prod = this.prodDb;
    const session = this.session;
    return new AutoBackup({
      settings: this.prodSettings,
      blobs: this.vault.blobs,
      create: () => this.createBackup(),
      verify: (bytes) => verifyBackupWithSession(bytes, session),
      latestChange: async () => (await prod.query<{ at: string | null }>('SELECT MAX(at) AS at FROM change_log'))[0]?.at ?? null,
      freeBytes: async () => {
        const e = await storageEstimate();
        return e && e.quota ? e.quota - e.usage : null;
      },
    });
  }

  /** Auslöser für automatische Sicherungen; Fehler werden protokolliert und als Hinweis gemeldet. */
  async runAutoBackup(reason: AutoBackupReason): Promise<boolean> {
    if (!this.session || !this.prodDb) return false;
    try {
      const entry = await this.autoBackup.maybeRun(reason);
      if (entry) logger.info('backup', 'automatisch', `${reason} ${entry.size} Bytes`);
      return !!entry;
    } catch (e) {
      logger.error('backup', 'automatisch-fehlgeschlagen', (e as Error).message);
      return false;
    }
  }

  async backupStatus(now = new Date()) {
    const ab = this.autoBackup;
    const p = await new Assistant(this.prodSettings, this.registry).prefs();
    const days = p.params['core.backup-alt']?.tage ?? 7;
    return backupStatus(await ab.state(), await ab.prefs(), await this.prodSettings.get<string | null>('backup.lastAt', null), days, now);
  }

  /** Neueste (oder gewählte) automatische Sicherung als Datei für iCloud Drive. */
  async autoBackupFile(id?: string): Promise<{ bytes: Uint8Array; name: string; id: string }> {
    const ab = this.autoBackup;
    const st = await ab.state();
    const target = id ?? st.entries.find((e) => e.verifiedAt)?.id;
    if (!target) throw new Error('Noch keine geprüfte automatische Sicherung');
    const { entry, bytes } = await ab.read(target);
    return { bytes, name: entry.name.split('/').pop()!, id: entry.id };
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

  /**
   * Stellt ein Backup wieder her. Vorher wird der aktuelle Stand verschlüsselt lokal gesichert.
   * Stammt das Backup von einer anderen Einrichtung (anderes Hauptgeheimnis), werden
   * Schlüsselbund und Datenbankschlüssel auf die des Backups umgestellt.
   */
  async restoreBackup(bytes: Uint8Array, input: UnlockInput) {
    if (!this.session || !this.prodDb) throw new Error('Gesperrt');
    const { header, files, session } = await openBackup(bytes, input);
    const dbFile = files.find((f) => f.name === 'db.sqlite3');
    if (!dbFile) throw new Error('Backup enthält keine Datenbank');
    if (this.dataspace !== 'produktiv') await this.switchDataspace('produktiv');
    const stamp = nowIso().replace(/[:.]/g, '-');
    await this.prodDb.snapshot(`vor-wiederherstellung-${stamp}`);
    // Alter Schlüsselbund bleibt erhalten, damit die Sicherungskopie lesbar bleibt.
    await this.vault.writeText(`snapshots/keyring-vor-wiederherstellung-${stamp}.json`, serializeKeyring(this.keys));

    // Dokumentdateien zuerst ablegen (neue Dateinamen, vorhandene bleiben für die Sicherungskopie erhalten).
    await new DocumentStore(this.prodDb, this.store, this.vault.blobs, session.dataKey, 'produktiv').importFiles(files.filter((f) => f.name.startsWith('docs/')));
    // Liste der automatischen Sicherungen gehört zum Gerät (Dateien liegen hier), nicht zum Backup.
    const autoState = await this.prodSettings.get<unknown>('backup.auto', null);
    await this.prodDb.importBytes(dbFile.bytes);
    await this.prodDb.run('DELETE FROM keyring');
    await this.prodSettings.set('backup.auto', autoState ?? { entries: [], lastError: null, lastChangeSeen: null });
    const sim = await WorkerDatabase.open('simulation', this.session.dbKey);
    try {
      await new DocumentStore(sim, null as unknown as EntityStore, this.vault.blobs, this.session.dataKey, 'simulation').rewrapKeys(this.session.dataKey, session.dataKey);
    } catch (e) {
      logger.error('backup', 'simulation-dokumente-nicht-umgeschluesselt', (e as Error).message);
    }
    await sim.rekey(session.dbKey);
    await sim.close();
    await this.prodDb.rekey(session.dbKey);
    this.keys = header.keys.map((k) => ({ ...k, id: uuidv7(), label: k.kind === 'passphrase' ? 'Passphrase' : 'Wiederherstellungsschlüssel', createdAt: nowIso() }));
    await this.saveKeyring();
    this.session = session;

    await migrate(this.prodDb, this.registry.migrationSets());
    this.registry.applyEnabled(await this.prodSettings.get<string[] | null>('modules.enabled', null));
    this.autoLockSeconds = await this.prodSettings.get<number>('security.autoLockSeconds', 60);
    logger.info('backup', 'wiederhergestellt', header.backupId);
    return header;
  }

  // ---------- Schnellvorlagen (10.2) ----------
  async quickTemplates(): Promise<QuickTemplate[]> {
    return validTemplates(await this.settings.get<unknown>('quick.templates', []), localDate(new Date()));
  }
  async addQuickTemplate(name: string, params: Record<string, string>) {
    const list = await this.quickTemplates();
    const t = makeTemplate(name, params, list, localDate(new Date()), uuidv7());
    await this.settings.set('quick.templates', [...list, t]);
    return t;
  }
  async removeQuickTemplate(id: string) {
    await this.settings.set('quick.templates', (await this.quickTemplates()).filter((t) => t.id !== id));
  }

  // ---------- App-Kennzeichen (10.3) ----------
  async badgeMode(): Promise<BadgeMode> {
    const m = await this.prodSettings.get<BadgeMode>('badge.mode', 'aus');
    return BADGE_MODES.includes(m) ? m : 'aus';
  }
  async setBadgeMode(m: BadgeMode) {
    if (!BADGE_MODES.includes(m)) throw new Error('Ungültige Einstellung');
    await this.prodSettings.set('badge.mode', m);
    await this.updateBadge();
  }
  /** Zahl am App-Symbol: offene Hinweise des persönlichen Datenraums (nie Simulation). */
  async updateBadge(now = new Date()) {
    if (!this.prodDb) return;
    const mode = await this.badgeMode();
    const open = mode === 'aus' ? [] : await openNotices(this.prodDb, new Set(this.registry.enabledIds()), now);
    await setBadge(badgeCount(open, mode));
  }

  // ---------- Anwesenheit (11.7) und NFC (11.6) ----------
  /** Anwesenheit des aktiven Datenraums; ein Wechsel startet passende Automatisierungen. */
  get presence() {
    return new Presence(this.settings, async (st) => {
      logger.info('anwesenheit', 'gewechselt', `${st.status} (${st.source})`);
      if (this.registry.isEnabled('smarthome.automations') && (st.status === 'anwesend' || st.status === 'abwesend')) {
        try { await this.automations.onPresence(st.status); } catch (e) { logger.error('anwesenheit', 'regeln-fehlgeschlagen', (e as Error).message); }
      }
    });
  }
  get nfc() { return new NfcTags(this.settings); }
  /** Wird die Anwesenheit genutzt (Wohnung gesetzt oder schon Meldungen)? Für Automatisierungs-Vorschläge. */
  async presenceUsed(): Promise<boolean> { const p = this.presence; return (await p.prefs()).home !== null || (await p.log()).length > 0; }

  // ---------- Fernzugriff, App-Seite (11.9) ----------
  /** Adressen für Home Assistant (ohne Token). Die Verbindung selbst bleibt bis F-HW-1 gesperrt. */
  async remoteProfiles(): Promise<RemoteProfile[]> { return normalizeProfiles(await this.prodSettings.get<unknown>('remote.profiles', [])); }
  async setRemoteProfile(route: Route, p: { url: string; via: Via } | null) {
    const list = (await this.remoteProfiles()).filter((x) => x.route !== route);
    if (p) list.push(validateProfile({ route, ...p }));
    await this.prodSettings.set('remote.profiles', normalizeProfiles(list));
  }
  /** Status ohne Verbindungsversuch: ohne F-HW-1 immer „gesperrt“. */
  remoteStatus(): ConnStatus { return { state: 'gesperrt', route: null, since: null, attempt: 0, lastError: null, nextRetryMs: null }; }

  // ---------- Widget-Schnittstelle (11.5) ----------
  /** Rohdaten für Widgets aus den aktiven Modulen (Momentaufnahme). */
  async widgetFull(now = new Date()): Promise<WidgetFull> {
    const on = (id: string) => this.registry.isEnabled(id);
    const today = localDate(now);
    const month = today.slice(0, 7);
    const in14 = localDate(new Date(now.getTime() + 14 * 86_400_000));
    const out: WidgetFull = { finanzen: null, organisation: null, haushalt: null, smarthome: null };
    const tasks = await this.tasks.list(today).catch(() => []);
    if (on('finance.ledger')) {
      const t = await this.ledger.totals(`${month}-01`, today);
      let budgetLeft: string | null = null;
      let budgetState: NonNullable<WidgetFull['finanzen']>['budgetState'] = 'keins';
      let savingsPercent: number | null = null;
      if (on('finance.planning')) {
        const b = (await this.planning.budgets(month)).filter((x) => x.is_active);
        if (b.length) {
          budgetLeft = formatMoney(sumMoney(b.map((x) => x.left)));
          budgetState = b.some((x) => x.level === 'ueberschritten') ? 'ueberschritten' : b.some((x) => x.level === 'warnung') ? 'knapp' : 'ok';
        }
        const g = (await this.planning.goals(today)).filter((x) => x.target.minor > 0n);
        if (g.length) savingsPercent = Math.round(g.reduce((a, x) => a + x.progress.percent, 0) / g.length);
      }
      out.finanzen = { income: formatMoney(t.income), expense: formatMoney(t.expense.minor < 0n ? toMoney(-t.expense.minor) : t.expense), budgetLeft, budgetState, savingsPercent };
    }
    {
      const entries = await this.calendar.entries(today, in14, today, { kinds: ['termin', 'frist'] }).catch(() => []);
      out.organisation = {
        tasksToday: tasks.filter((x) => x.due_date === today && x.category !== 'Putzen').map((x) => x.title),
        overdue: tasks.filter((x) => x.overdue).length,
        nextEvents: entries.filter((e) => e.kind === 'termin').slice(0, 3).map((e) => ({ date: e.date, time: e.time ?? null, title: e.title })),
        deadlines: entries.filter((e) => e.kind === 'frist').map((e) => ({ date: e.date, title: e.title })),
      };
    }
    if (on('household.shopping') || on('household.cleaning') || on('org.waste')) {
      const shopping = on('household.shopping') ? (await this.shopping.items(await this.shopping.defaultList())).filter((i) => !i.checked).map((i) => i.name) : [];
      const cleaningDue = tasks.filter((x) => x.category === 'Putzen' && x.due_date && x.due_date <= today).map((x) => x.title);
      const waste = on('org.waste') ? (await this.waste.pickups(today, in14))[0] : undefined;
      out.haushalt = { shopping, cleaningDue, nextWaste: waste ? { date: waste.date, type: waste.typeName } : null };
    }
    if (on('smarthome.devices') || on('energy.climate')) {
      const rooms = on('energy.climate') ? (await this.climate.overview(now)).filter((r) => r.latest).map((r) => ({ name: r.roomName, temperature: r.latest!.temperature?.replace('.', ',') ?? null, humidity: r.latest!.humidity })) : [];
      const devs = on('smarthome.devices') ? await this.devices.list() : [];
      const scenes = on('smarthome.automations') ? (await this.automations.scenes()).map((x) => x.name) : [];
      out.smarthome = { rooms, devicesOn: devs.filter((d) => d.state.on === true).length, unavailable: devs.filter((d) => !d.available).length, scenes };
    }
    return out;
  }
  async widgetSnapshot(privacy: WidgetPrivacy, now = new Date()) {
    return buildSnapshot(await this.widgetFull(now), privacy, now);
  }

  // ---------- Erinnerungen (11.2) ----------
  async notifyPrefs(): Promise<NotifyPrefs> {
    return normalizeNotifyPrefs(await this.settings.get<unknown>('notify.prefs', null));
  }
  async setNotifyPrefs(p: Partial<NotifyPrefs>) {
    const next = normalizeNotifyPrefs({ ...(await this.notifyPrefs()), ...p });
    await this.settings.set('notify.prefs', next);
    return next;
  }
  /** Alle Anlässe der nächsten `days` Tage aus den aktiven Modulen. */
  async reminders(now = new Date(), days = 60): Promise<Reminder[]> {
    const today = localDate(now);
    const until = localDate(new Date(now.getTime() + days * 86_400_000));
    const on = (id: string) => this.registry.isEnabled(id);
    const out: Reminder[] = [];
    const safe = async (label: string, fn: () => Promise<Reminder[]>) => {
      try { out.push(...await fn()); } catch (e) { logger.error('erinnerungen', `${label}-fehlgeschlagen`, (e as Error).message); }
    };
    await safe('kalender', async () => {
      const tasks = await this.tasks.list(today);
      const maint = new Set(tasks.filter((t) => t.source_module === 'home.maintenance').map((t) => t.id));
      const kinds = (['frist', 'aufgabe', 'zahlung', 'abfuhr', ...(on('org.calendar') ? ['termin'] : [])]) as ('frist' | 'aufgabe' | 'zahlung' | 'abfuhr' | 'termin')[];
      // Überfällige Aufgaben ab 14 Tagen zurück, damit sie nicht verschwinden
      return fromCalendar(await this.calendar.entries(localDate(new Date(now.getTime() - 14 * 86_400_000)), until, today, { kinds }), today, maint)
        .filter((r) => r.date >= today || r.category === 'aufgaben' || r.category === 'wartung');
    });
    if (on('household.pantry')) await safe('vorraete', async () => fromPantry(await this.pantry.expiring(today, 3), today));
    if (on('finance.planning')) await safe('forderungen', async () => fromReceivables((await this.planning.receivables(today)).filter((r) => r.open.minor > 0n), today));
    await safe('hinweise', async () => fromNotices(await openNotices(this.need(), new Set(this.registry.enabledIds()), now), today));
    return out;
  }
  async notifyHistory(): Promise<HistoryEntry[]> {
    const h = await this.settings.get<HistoryEntry[]>('notify.history', []);
    return Array.isArray(h) ? h : [];
  }
  /** Prüft fällige Erinnerungen, legt sie im Verlauf ab und gibt die neuen zurück. */
  async checkReminders(now = new Date()): Promise<HistoryEntry[]> {
    const p = await this.notifyPrefs();
    const history = await this.notifyHistory();
    const due = dueAlarms(await this.reminders(now), p, now, history);
    if (!due.length) return [];
    const next = addToHistory(history, due, p, now);
    await this.settings.set('notify.history', next);
    return next.slice(0, due.length);
  }
  async upcomingReminders(now = new Date()) {
    return upcomingAlarms(await this.reminders(now), await this.notifyPrefs(), now, 14);
  }
  async markRemindersRead(keys?: string[]) {
    const h = await this.notifyHistory();
    await this.settings.set('notify.history', h.map((e) => (!keys || keys.includes(e.key) ? { ...e, read: true } : e)));
  }
  async clearReminderHistory() {
    await this.settings.set('notify.history', []);
  }
  async remindersIcs(now = new Date()) {
    return remindersIcs(await this.reminders(now), await this.notifyPrefs(), localDate(now), { now });
  }

  // ---------- Hinweise ----------
  async refreshNotices() {
    if (this.registry.isEnabled('finance.ledger')) {
      try {
        await this.ledger.runRecurrences(localDate(new Date()));
      } catch (e) {
        logger.error('finanzen', 'serien-fehlgeschlagen', (e as Error).message);
      }
    }
    if (this.registry.isEnabled('contracts.contracts')) {
      try {
        await this.contracts.refresh(localDate(new Date()));
      } catch (e) {
        logger.error('vertraege', 'fristen-fehlgeschlagen', (e as Error).message);
      }
    }
    await evaluateNotices(this.need(), this.registry, {
      lastBackupAt: await this.prodSettings.get<string | null>('backup.lastAt', null),
      persistentStorage: this.persistent,
      backupStatus: await this.backupStatus().catch(() => null),
      presenceUsed: await this.presenceUsed().catch(() => false),
    }, new Date(), await this.assistant.prefs());
    try { await this.updateBadge(); } catch (e) { logger.error('kennzeichen', 'aktualisieren-fehlgeschlagen', (e as Error).message); }
  }
}
