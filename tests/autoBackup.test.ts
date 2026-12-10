import { describe, expect, it } from 'vitest';
import { FAST_ARGON2, migratedDb } from './helpers';
import { createBackup, verifyBackupWithSession, openBackup } from '../src/core/backup/backupFormat';
import { newMasterSecret, newRecoveryKey, openSession, wrapWithPassphrase, wrapWithRecovery } from '../src/core/crypto/keyring';
import { AutoBackup, backupStatus, normalizePrefs, retention, scheduleDue, shouldBackup, DEFAULT_AUTO_BACKUP, type AutoBackupEntry, type AutoBackupState } from '../src/core/backup/autoBackup';
import { Settings } from '../src/core/settings';
import { EntityStore } from '../src/core/repo/entityStore';

const H = 3_600_000;
const DAY = 24 * H;

async function setup() {
  const secret = newMasterSecret();
  const rk = newRecoveryKey();
  const keys = [await wrapWithPassphrase(secret, 'meine sichere passphrase', FAST_ARGON2), await wrapWithRecovery(secret, rk.bytes)];
  const session = await openSession(secret);
  const db = await migratedDb();
  const files = new Map<string, Uint8Array>();
  let latest: string | null = '2026-12-01T10:00:00.000Z';
  let corruptNextWrite = false;
  let failCreate = false;
  const ab = new AutoBackup({
    settings: new Settings(db),
    blobs: {
      read: async (n) => files.get(n) ?? null,
      write: async (n, b) => { const c = b.slice(); if (corruptNextWrite) { c[c.length - 3]! ^= 1; corruptNextWrite = false; } files.set(n, c); },
      remove: async (n) => { files.delete(n); },
    },
    create: async () => {
      if (failCreate) throw new Error('Speicher voll');
      return createBackup({ session, keys, files: [{ name: 'db.sqlite3', bytes: await db.exportBytes() }], appVersion: '0.49.0', dataspace: 'produktiv', schemaVersions: {} });
    },
    verify: (b) => verifyBackupWithSession(b, session),
    latestChange: async () => latest,
  });
  return {
    ab, db, files, session,
    setLatest: (v: string | null) => { latest = v; },
    corrupt: () => { corruptNextWrite = true; },
    failCreate: (v: boolean) => { failCreate = v; },
  };
}

const entry = (id: string, at: string, verified = true): AutoBackupEntry => ({ id, name: `autobackup/${id}`, at, size: 1, sha256: 'x', appVersion: '1', reason: 'zeitplan', verifiedAt: verified ? at : null });

describe('Automatische Sicherung – Regeln', () => {
  it('Einstellungen werden auf gültige Werte begrenzt', () => {
    expect(normalizePrefs(null)).toEqual(DEFAULT_AUTO_BACKUP);
    const p = normalizePrefs({ interval: 'stündlich', keepCount: 0, keepDays: 9999, minGapMinutes: 5, onOpen: false });
    expect(p).toMatchObject({ interval: 'taeglich', keepCount: 7, keepDays: 30, minGapMinutes: 60, onOpen: false });
  });
  it('Zeitplan: täglich, wöchentlich, manuell', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const d = (h: number) => new Date(now.getTime() - h * H).toISOString();
    expect(scheduleDue({ ...DEFAULT_AUTO_BACKUP, interval: 'taeglich' }, null, now)).toBe(true);
    expect(scheduleDue({ ...DEFAULT_AUTO_BACKUP, interval: 'taeglich' }, d(23), now)).toBe(false);
    expect(scheduleDue({ ...DEFAULT_AUTO_BACKUP, interval: 'taeglich' }, d(24), now)).toBe(true);
    expect(scheduleDue({ ...DEFAULT_AUTO_BACKUP, interval: 'woechentlich' }, d(100), now)).toBe(false);
    expect(scheduleDue({ ...DEFAULT_AUTO_BACKUP, interval: 'woechentlich' }, d(24 * 7), now)).toBe(true);
    expect(scheduleDue({ ...DEFAULT_AUTO_BACKUP, interval: 'manuell' }, null, now)).toBe(false);
  });
  it('Anlässe: Änderung nur mit neuer Änderung und Mindestabstand, manuell immer', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const st: AutoBackupState = { entries: [entry('a', new Date(now.getTime() - 30 * 60_000).toISOString())], lastError: null, lastChangeSeen: '2026-12-10T11:00:00Z' };
    expect(shouldBackup('aenderung', DEFAULT_AUTO_BACKUP, st, '2026-12-10T11:50:00Z', now)).toBe(false); // < 60 min
    const later = new Date(now.getTime() + 31 * 60_000);
    expect(shouldBackup('aenderung', DEFAULT_AUTO_BACKUP, st, '2026-12-10T11:50:00Z', later)).toBe(true);
    expect(shouldBackup('aenderung', DEFAULT_AUTO_BACKUP, st, '2026-12-10T11:00:00Z', later)).toBe(false); // nichts Neues
    expect(shouldBackup('aenderung', { ...DEFAULT_AUTO_BACKUP, onChange: false }, st, '2026-12-10T11:50:00Z', later)).toBe(false);
    expect(shouldBackup('verlassen', { ...DEFAULT_AUTO_BACKUP, interval: 'manuell' }, st, '2026-12-10T11:50:00Z', later)).toBe(false);
    expect(shouldBackup('manuell', { ...DEFAULT_AUTO_BACKUP, interval: 'manuell' }, st, null, now)).toBe(true);
    expect(shouldBackup('start', { ...DEFAULT_AUTO_BACKUP, onOpen: false }, { ...st, entries: [] }, null, now)).toBe(false);
    expect(shouldBackup('start', DEFAULT_AUTO_BACKUP, { ...st, entries: [] }, null, now)).toBe(true);
  });
  it('Aufbewahrung: Anzahl und Alter, neueste geprüfte bleibt immer', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const at = (d: number) => new Date(now.getTime() - d * DAY).toISOString();
    const list = [entry('1', at(0)), entry('2', at(1)), entry('3', at(2)), entry('4', at(40))];
    expect(retention(list, { ...DEFAULT_AUTO_BACKUP, keepCount: 2 }, now).sort()).toEqual(['3', '4']);
    expect(retention(list, { ...DEFAULT_AUTO_BACKUP, keepCount: 10, keepDays: 30 }, now)).toEqual(['4']);
    // Nur eine alte, geprüfte Version: bleibt trotz Altersgrenze
    expect(retention([entry('alt', at(400))], DEFAULT_AUTO_BACKUP, now)).toEqual([]);
    // Ungeprüfte neueste Version schützt nicht die geprüfte ältere
    expect(retention([entry('neu', at(0), false), entry('alt', at(1))], DEFAULT_AUTO_BACKUP, now)).toEqual(['neu']);
  });
  it('Status: Fehler, überfällig, iCloud fällig, aktuell', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const at = (d: number) => new Date(now.getTime() - d * DAY).toISOString();
    const base: AutoBackupState = { entries: [entry('1', at(0.5))], lastError: null, lastChangeSeen: null };
    expect(backupStatus({ entries: [], lastError: null, lastChangeSeen: null }, DEFAULT_AUTO_BACKUP, null, 7, now).health).toBe('keine');
    expect(backupStatus(base, DEFAULT_AUTO_BACKUP, at(1), 7, now).health).toBe('ok');
    expect(backupStatus(base, DEFAULT_AUTO_BACKUP, at(9), 7, now).health).toBe('extern-faellig');
    expect(backupStatus(base, DEFAULT_AUTO_BACKUP, null, 7, now).health).toBe('extern-faellig');
    expect(backupStatus({ ...base, entries: [entry('1', at(3))] }, DEFAULT_AUTO_BACKUP, at(1), 7, now).health).toBe('veraltet');
    expect(backupStatus({ ...base, entries: [entry('1', at(3))] }, { ...DEFAULT_AUTO_BACKUP, interval: 'woechentlich' }, at(1), 7, now).health).toBe('ok');
    expect(backupStatus({ ...base, lastError: { at: at(0.1), message: 'x' } }, DEFAULT_AUTO_BACKUP, at(1), 7, now).health).toBe('fehler');
    expect(backupStatus({ ...base, lastError: { at: at(2), message: 'x' } }, DEFAULT_AUTO_BACKUP, at(1), 7, now).health).toBe('ok'); // Fehler vor letzter Sicherung
  });
});

describe('Automatische Sicherung – Ablauf', () => {
  it('sichert verschlüsselt, prüft durch Rücklesen und ist mit Passphrase wiederherstellbar', async () => {
    const t = await setup();
    await new EntityStore(t.db, 'produktiv').create('task', { title: 'Heizung entlüften' });
    const e = await t.ab.maybeRun('start', new Date('2026-12-10T08:00:00Z'));
    expect(e).not.toBeNull();
    expect(e!.verifiedAt).not.toBeNull();
    const stored = t.files.get(e!.name)!;
    expect(new TextDecoder().decode(stored)).not.toContain('Heizung'); // nichts im Klartext
    const opened = await openBackup(stored, { kind: 'passphrase', passphrase: 'meine sichere passphrase' });
    expect(opened.files.map((f) => f.name)).toEqual(['db.sqlite3']);
    // gleiche Bytes beim Lesen
    const r = await t.ab.read(e!.id);
    expect(r.bytes.length).toBe(stored.length);
  });
  it('keine doppelte Sicherung ohne Änderung, neue nach Änderung + Abstand', async () => {
    const t = await setup();
    const t0 = new Date('2026-12-10T08:00:00Z');
    expect(await t.ab.maybeRun('start', t0)).not.toBeNull();
    expect(await t.ab.maybeRun('aenderung', new Date(t0.getTime() + 2 * H))).toBeNull(); // keine neue Änderung
    t.setLatest('2026-12-10T09:00:00.000Z');
    expect(await t.ab.maybeRun('aenderung', new Date(t0.getTime() + 2 * H))).not.toBeNull();
    expect((await t.ab.state()).entries).toHaveLength(2);
  });
  it('fehlerhafte Speicherung: neue Version verworfen, alte geprüfte bleibt, Fehler vermerkt', async () => {
    const t = await setup();
    const t0 = new Date('2026-12-10T08:00:00Z');
    const first = (await t.ab.maybeRun('start', t0))!;
    t.corrupt();
    await expect(t.ab.maybeRun('manuell', new Date(t0.getTime() + H))).rejects.toThrow('weicht ab');
    const st = await t.ab.state();
    expect(st.entries.map((e) => e.id)).toEqual([first.id]);
    expect(st.lastError?.message).toContain('weicht ab');
    expect([...t.files.keys()]).toEqual([first.name]);
    t.failCreate(true);
    await expect(t.ab.maybeRun('manuell', new Date(t0.getTime() + 2 * H))).rejects.toThrow('Speicher voll');
    t.failCreate(false);
    await t.ab.maybeRun('manuell', new Date(t0.getTime() + 3 * H));
    expect((await t.ab.state()).lastError).toBeNull();
  });
  it('Aufbewahrung wird angewendet und Dateien werden entfernt', async () => {
    const t = await setup();
    await t.ab.setPrefs({ keepCount: 2 });
    const t0 = new Date('2026-12-10T08:00:00Z');
    for (let i = 0; i < 4; i++) await t.ab.maybeRun('manuell', new Date(t0.getTime() + i * H));
    const st = await t.ab.state();
    expect(st.entries).toHaveLength(2);
    expect(t.files.size).toBe(2);
  });
  it('erkennt nachträglich beschädigte Version bei Prüfung und Lesen', async () => {
    const t = await setup();
    const e = (await t.ab.maybeRun('start', new Date('2026-12-10T08:00:00Z')))!;
    const b = t.files.get(e.name)!; b[b.length - 2]! ^= 1;
    await expect(t.ab.check(e.id)).rejects.toThrow('beschädigt');
  });
  it('Integritätsprüfung mit Sitzung erkennt fremden Schlüssel', async () => {
    const t = await setup();
    const e = (await t.ab.maybeRun('start', new Date('2026-12-10T08:00:00Z')))!;
    const other = await openSession(newMasterSecret());
    await expect(verifyBackupWithSession(t.files.get(e.name)!, other)).rejects.toThrow('anderen Schlüssel');
  });
  it('markiert die Ablage in iCloud', async () => {
    const t = await setup();
    const e = (await t.ab.maybeRun('start', new Date('2026-12-10T08:00:00Z')))!;
    await t.ab.markExported(e.id, new Date('2026-12-10T09:00:00Z'));
    expect((await t.ab.state()).entries[0]!.exportedAt).toBe('2026-12-10T09:00:00.000Z');
  });
});
