import { sha256Hex } from '../crypto/encoding';
import { backupFileName, type BackupHeader } from './backupFormat';

/**
 * Automatische lokale Sicherungen (11.1, ADR-045).
 *
 * iOS erlaubt einer Web-App keinen Schreibzugriff auf iCloud Drive ohne Nutzeraktion
 * (kein File System Access, kein Background Sync). Daher zwei Stufen:
 *  1. Automatisch: vollständige, verschlüsselte Sicherung im App-Speicher (OPFS) mit
 *     Versionen, Prüfung durch Rücklesen + Testentschlüsselung und Aufbewahrungsregeln.
 *     Schützt vor Fehlbedienung, beschädigter Datenbank und fehlerhaften Migrationen.
 *  2. Teilautomatisch: die neueste geprüfte Sicherung mit einem Tipp in iCloud Drive
 *     ablegen (Teilen-Blatt). Nur diese Stufe schützt bei Verlust des iPhones.
 */
export type BackupInterval = 'taeglich' | 'woechentlich' | 'manuell';
export const BACKUP_INTERVALS: BackupInterval[] = ['taeglich', 'woechentlich', 'manuell'];

export interface AutoBackupPrefs {
  /** Rhythmus der automatischen Sicherung. */
  interval: BackupInterval;
  /** Beim Entsperren sichern, wenn fällig. */
  onOpen: boolean;
  /** Nach Datenänderungen sichern (frühestens nach `minGapMinutes`). */
  onChange: boolean;
  /** Beim Verlassen der App sichern, wenn sich etwas geändert hat (iOS kann das abbrechen). */
  onHide: boolean;
  minGapMinutes: number;
  /** Aufbewahrung: höchstens so viele Versionen … */
  keepCount: number;
  /** … und keine älter als so viele Tage (die neueste geprüfte bleibt immer). */
  keepDays: number;
}

export const DEFAULT_AUTO_BACKUP: AutoBackupPrefs = {
  interval: 'taeglich', onOpen: true, onChange: true, onHide: true, minGapMinutes: 60, keepCount: 7, keepDays: 30,
};

export interface AutoBackupEntry {
  id: string;
  name: string;
  at: string;
  size: number;
  sha256: string;
  appVersion: string;
  reason: AutoBackupReason;
  verifiedAt: string | null;
  /** Wann diese Version zuletzt in iCloud Drive/Dateien gesichert wurde. */
  exportedAt?: string | null;
}

export type AutoBackupReason = 'start' | 'zeitplan' | 'aenderung' | 'verlassen' | 'manuell' | 'vor-migration';
export const REASON_LABEL: Record<AutoBackupReason, string> = {
  start: 'beim Öffnen', zeitplan: 'nach Zeitplan', aenderung: 'nach Änderungen', verlassen: 'beim Verlassen', manuell: 'manuell', 'vor-migration': 'vor Update',
};

export interface AutoBackupState {
  entries: AutoBackupEntry[];
  lastError: { at: string; message: string } | null;
  /** Zeitpunkt der letzten erfassten Datenänderung, die gesichert wurde. */
  lastChangeSeen: string | null;
}

export interface BlobAccess {
  read(name: string): Promise<Uint8Array | null>;
  write(name: string, bytes: Uint8Array): Promise<void>;
  remove(name: string): Promise<void>;
}

export interface KeyValue {
  get<T>(key: string, fallback: T): Promise<T>;
  set(key: string, value: unknown): Promise<void>;
}

const DAY = 86_400_000;
export const AUTO_DIR = 'autobackup';

export function normalizePrefs(raw: unknown): AutoBackupPrefs {
  const p = { ...DEFAULT_AUTO_BACKUP, ...(raw && typeof raw === 'object' ? raw as Partial<AutoBackupPrefs> : {}) };
  const int = (v: unknown, min: number, max: number, d: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? v as number : d);
  return {
    interval: BACKUP_INTERVALS.includes(p.interval) ? p.interval : DEFAULT_AUTO_BACKUP.interval,
    onOpen: p.onOpen !== false,
    onChange: p.onChange !== false,
    onHide: p.onHide !== false,
    minGapMinutes: int(p.minGapMinutes, 15, 24 * 60, DEFAULT_AUTO_BACKUP.minGapMinutes),
    keepCount: int(p.keepCount, 1, 30, DEFAULT_AUTO_BACKUP.keepCount),
    keepDays: int(p.keepDays, 1, 365, DEFAULT_AUTO_BACKUP.keepDays),
  };
}

/** Ist eine Sicherung nach Zeitplan fällig? */
export function scheduleDue(prefs: AutoBackupPrefs, lastAt: string | null, now: Date): boolean {
  if (prefs.interval === 'manuell') return false;
  if (!lastAt) return true;
  const age = now.getTime() - Date.parse(lastAt);
  return age >= (prefs.interval === 'taeglich' ? DAY : 7 * DAY) - 5 * 60_000;
}

/** Soll für diesen Anlass gesichert werden? */
export function shouldBackup(reason: AutoBackupReason, prefs: AutoBackupPrefs, state: AutoBackupState, latestChange: string | null, now: Date): boolean {
  if (reason === 'manuell' || reason === 'vor-migration') return true;
  if (prefs.interval === 'manuell') return false;
  const last = state.entries[0]?.at ?? null;
  const changed = !!latestChange && (!state.lastChangeSeen || latestChange > state.lastChangeSeen);
  const gapOk = !last || now.getTime() - Date.parse(last) >= prefs.minGapMinutes * 60_000;
  // Nach Zeitplan nur, wenn sich seit der letzten Version etwas geändert hat (sonst wäre sie identisch).
  if (reason === 'start' || reason === 'zeitplan') return (reason === 'zeitplan' || prefs.onOpen) && scheduleDue(prefs, last, now) && (changed || !last);
  if (reason === 'aenderung') return prefs.onChange && changed && gapOk;
  if (reason === 'verlassen') return prefs.onHide && changed && gapOk;
  return false;
}

/**
 * Aufbewahrung: welche Versionen gelöscht werden. Die neueste geprüfte Version wird nie
 * gelöscht – auch nicht, wenn sie die Altersgrenze überschreitet (Schutz der letzten
 * funktionierenden Sicherung).
 */
export function retention(entries: AutoBackupEntry[], prefs: AutoBackupPrefs, now: Date): string[] {
  const sorted = [...entries].sort((a, b) => b.at.localeCompare(a.at));
  const protect = sorted.find((e) => e.verifiedAt)?.id;
  const drop: string[] = [];
  sorted.forEach((e, i) => {
    if (e.id === protect) return;
    const tooOld = now.getTime() - Date.parse(e.at) > prefs.keepDays * DAY;
    const tooMany = i >= prefs.keepCount;
    const unverified = !e.verifiedAt;
    if (tooOld || tooMany || unverified) drop.push(e.id);
  });
  return drop;
}

export type BackupHealth = 'ok' | 'extern-faellig' | 'veraltet' | 'fehler' | 'keine';

export interface BackupStatus {
  health: BackupHealth;
  lastAuto: AutoBackupEntry | null;
  lastExternalAt: string | null;
  lastError: AutoBackupState['lastError'];
  autoAgeDays: number | null;
  externalAgeDays: number | null;
}

/**
 * Gesamtzustand für Anzeige und Warnungen. `externalDays` ist die Erinnerungsschwelle
 * für die Ablage in iCloud Drive (Assistent-Regel core.backup-alt, eine einzige Einstellung).
 */
export function backupStatus(state: AutoBackupState, prefs: AutoBackupPrefs, lastExternalAt: string | null, externalDays: number, now: Date): BackupStatus {
  const lastAuto = state.entries.find((e) => e.verifiedAt) ?? null;
  const age = (iso: string | null | undefined) => (iso ? (now.getTime() - Date.parse(iso)) / DAY : null);
  const autoAgeDays = age(lastAuto?.at);
  const externalAgeDays = age(lastExternalAt);
  const limit = prefs.interval === 'woechentlich' ? 8 : 2;
  let health: BackupHealth = 'ok';
  if (state.lastError && (!lastAuto || state.lastError.at > lastAuto.at)) health = 'fehler';
  else if (!lastAuto && !lastExternalAt) health = 'keine';
  else if (prefs.interval !== 'manuell' && (autoAgeDays === null || autoAgeDays > limit)) health = 'veraltet';
  else if (externalAgeDays === null || externalAgeDays > externalDays) health = 'extern-faellig';
  return { health, lastAuto, lastExternalAt, lastError: state.lastError, autoAgeDays, externalAgeDays };
}

export interface AutoBackupDeps {
  settings: KeyValue;
  blobs: BlobAccess;
  /** Erstellt eine vollständige, verschlüsselte Sicherung (Datenbank + Dokumente). */
  create(): Promise<{ bytes: Uint8Array; header: BackupHeader }>;
  /** Entschlüsselt und prüft alle Blöcke und Prüfsummen. */
  verify(bytes: Uint8Array): Promise<unknown>;
  /** Zeitpunkt der letzten Datenänderung (change_log), falls bekannt. */
  latestChange(): Promise<string | null>;
  /** Freier Speicher; null = unbekannt. */
  freeBytes?(): Promise<number | null>;
}

export class AutoBackup {
  private running: Promise<AutoBackupEntry | null> | null = null;
  constructor(private readonly deps: AutoBackupDeps) {}

  async prefs(): Promise<AutoBackupPrefs> {
    return normalizePrefs(await this.deps.settings.get<unknown>('backup.autoPrefs', null));
  }
  async setPrefs(p: Partial<AutoBackupPrefs>) {
    const next = normalizePrefs({ ...(await this.prefs()), ...p });
    await this.deps.settings.set('backup.autoPrefs', next);
    return next;
  }
  async state(): Promise<AutoBackupState> {
    const s = await this.deps.settings.get<Partial<AutoBackupState>>('backup.auto', {});
    return { entries: Array.isArray(s.entries) ? s.entries : [], lastError: s.lastError ?? null, lastChangeSeen: s.lastChangeSeen ?? null };
  }
  private save(s: AutoBackupState) {
    return this.deps.settings.set('backup.auto', s);
  }

  /** Prüft den Anlass und sichert bei Bedarf. Läuft nie doppelt gleichzeitig. */
  async maybeRun(reason: AutoBackupReason, now = new Date()): Promise<AutoBackupEntry | null> {
    if (this.running) return this.running;
    const prefs = await this.prefs();
    const state = await this.state();
    const latest = await this.deps.latestChange();
    if (!shouldBackup(reason, prefs, state, latest, now)) return null;
    this.running = this.run(reason, prefs, state, latest, now).finally(() => { this.running = null; });
    return this.running;
  }

  private async run(reason: AutoBackupReason, prefs: AutoBackupPrefs, state: AutoBackupState, latest: string | null, now: Date): Promise<AutoBackupEntry | null> {
    let name = '';
    try {
      const { bytes, header } = await this.deps.create();
      const free = await this.deps.freeBytes?.();
      if (free !== null && free !== undefined && free < bytes.length * 2) throw new Error('Zu wenig freier Speicher für eine weitere Sicherung');
      name = `${AUTO_DIR}/${backupFileName(header)}`;
      if (state.entries.some((e) => e.name === name)) name = name.replace('.myhome-backup', `-${header.backupId.slice(-6)}.myhome-backup`);
      const sha256 = await sha256Hex(bytes);
      await this.deps.blobs.write(name, bytes);
      // Rücklesen und vollständig testentschlüsseln, bevor alte Versionen entfernt werden.
      const back = await this.deps.blobs.read(name);
      if (!back || back.length !== bytes.length || (await sha256Hex(back)) !== sha256) throw new Error('Gespeicherte Sicherung weicht ab');
      await this.deps.verify(back);
      const entry: AutoBackupEntry = {
        id: header.backupId, name, at: now.toISOString(), size: bytes.length, sha256, appVersion: header.appVersion, reason, verifiedAt: now.toISOString(), exportedAt: null,
      };
      const entries = [entry, ...state.entries];
      const drop = new Set(retention(entries, prefs, now));
      for (const e of entries.filter((x) => drop.has(x.id))) {
        try { await this.deps.blobs.remove(e.name); } catch { /* bleibt als Datei, wird beim nächsten Lauf erneut versucht */ }
      }
      await this.save({ entries: entries.filter((e) => !drop.has(e.id)), lastError: null, lastChangeSeen: latest ?? state.lastChangeSeen });
      return entry;
    } catch (e) {
      if (name) { try { await this.deps.blobs.remove(name); } catch { /* ignorieren */ } }
      await this.save({ ...state, lastError: { at: now.toISOString(), message: (e as Error).message || 'Unbekannter Fehler' } });
      throw e;
    }
  }

  /** Bytes einer gespeicherten Version, erneut gegen die Prüfsumme geprüft. */
  async read(id: string): Promise<{ entry: AutoBackupEntry; bytes: Uint8Array }> {
    const entry = (await this.state()).entries.find((e) => e.id === id);
    if (!entry) throw new Error('Sicherung nicht gefunden');
    const bytes = await this.deps.blobs.read(entry.name);
    if (!bytes || (await sha256Hex(bytes)) !== entry.sha256) throw new Error('Sicherung ist beschädigt');
    return { entry, bytes };
  }

  /** Erneute vollständige Prüfung einer Version. */
  async check(id: string, now = new Date()) {
    const { bytes } = await this.read(id);
    await this.deps.verify(bytes);
    const s = await this.state();
    await this.save({ ...s, entries: s.entries.map((e) => (e.id === id ? { ...e, verifiedAt: now.toISOString() } : e)) });
  }

  async markExported(id: string, now = new Date()) {
    const s = await this.state();
    await this.save({ ...s, entries: s.entries.map((e) => (e.id === id ? { ...e, exportedAt: now.toISOString() } : e)) });
  }
}
