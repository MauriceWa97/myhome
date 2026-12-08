import { describe, expect, it } from 'vitest';
import { FAST_ARGON2, migratedDb, memoryDb } from './helpers';
import { createBackup, openBackup, readBackupHeader, backupFileName, BackupError } from '../src/core/backup/backupFormat';
import { newMasterSecret, newRecoveryKey, openSession, wrapWithPassphrase, wrapWithRecovery, wrapWithPasskeyPrf } from '../src/core/crypto/keyring';
import { EntityStore } from '../src/core/repo/entityStore';
import { randomBytes } from '../src/core/crypto/encoding';

async function setup() {
  const secret = newMasterSecret();
  const rk = newRecoveryKey();
  const keys = [
    await wrapWithPassphrase(secret, 'meine sichere passphrase', FAST_ARGON2),
    await wrapWithRecovery(secret, rk.bytes),
    await wrapWithPasskeyPrf(secret, randomBytes(32), 'c', randomBytes(32)),
  ];
  return { session: await openSession(secret), keys, rk };
}

describe('Backup-Format v1', () => {
  it('Roundtrip: Datenbank sichern und auf neuem Gerät wiederherstellen', async () => {
    const { session, keys, rk } = await setup();
    const db = await migratedDb();
    await new EntityStore(db, 'produktiv').create('task', { title: 'Mietvertrag prüfen' });
    const { bytes, header } = await createBackup({ session, keys, files: [{ name: 'db.sqlite3', bytes: await db.exportBytes() }], appVersion: '0.1.0', dataspace: 'produktiv', schemaVersions: { core: 1 } });
    expect(header.keys.map((k) => k.kind).sort()).toEqual(['passphrase', 'recovery']); // kein Passkey im Backup
    expect(backupFileName(header)).toMatch(/^MyHome-Backup_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.myhome-backup$/);

    for (const input of [{ kind: 'passphrase' as const, passphrase: 'meine sichere passphrase' }, { kind: 'recovery' as const, key: rk.bytes }]) {
      const restored = await openBackup(bytes, input);
      const fresh = await memoryDb();
      await fresh.importBytes(restored.files[0]!.bytes);
      expect((await fresh.query<{ title: string }>('SELECT title FROM task')).map((r) => r.title)).toEqual(['Mietvertrag prüfen']);
    }
  });
  it('erkennt Manipulation am Inhalt, am Kopf und abgeschnittene Dateien', async () => {
    const { session, keys } = await setup();
    const { bytes } = await createBackup({ session, keys, files: [{ name: 'db.sqlite3', bytes: randomBytes(1000) }], appVersion: '0.1.0', dataspace: 'produktiv', schemaVersions: {} });
    const pw = { kind: 'passphrase' as const, passphrase: 'meine sichere passphrase' };
    const body = bytes.slice(); body[body.length - 5]! ^= 1;
    await expect(openBackup(body, pw)).rejects.toThrow();
    const { bodyOffset } = readBackupHeader(bytes);
    const head = bytes.slice();
    const idx = new TextDecoder().decode(head.subarray(0, bodyOffset)).indexOf('0.1.0');
    head[idx] = '9'.charCodeAt(0);
    await expect(openBackup(head, pw)).rejects.toThrow();
    await expect(openBackup(bytes.slice(0, bytes.length - 10), pw)).rejects.toThrow();
  });
  it('lehnt falsche Passphrase und fremde Dateien ab', async () => {
    const { session, keys } = await setup();
    const { bytes } = await createBackup({ session, keys, files: [], appVersion: '0.1.0', dataspace: 'produktiv', schemaVersions: {} });
    await expect(openBackup(bytes, { kind: 'passphrase', passphrase: 'falsch falsch falsch' })).rejects.toThrow();
    expect(() => readBackupHeader(new TextEncoder().encode('hallo welt, kein backup'))).toThrow(BackupError);
  });
  it('sichert niemals den Simulationsraum', async () => {
    const { session, keys } = await setup();
    await expect(createBackup({ session, keys, files: [], appVersion: '0.1.0', dataspace: 'simulation', schemaVersions: {} })).rejects.toThrow('Produktivraum');
  });
});
