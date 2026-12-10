import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { Settings } from '../src/core/settings';
import { EntityStore } from '../src/core/repo/entityStore';
import { DomainEvents } from '../src/core/events';
import { Devices } from '../src/modules/devices/devices';
import { Automations } from '../src/modules/automations/automations';
import { Presence, classify, distanceM, normalizePresencePrefs, DEFAULT_PRESENCE } from '../src/core/presence';
import { NfcTags, newTagId, tagCommand, MAX_TAGS } from '../src/core/nfc';
import { parseCommand } from '../src/core/quickLink';

const T0 = new Date('2026-12-10T08:00:00Z');
const min = (n: number) => new Date(T0.getTime() + n * 60_000);
const HOME = { lat: 53.55, lon: 9.99 };

describe('Anwesenheit (11.7)', () => {
  it('Entfernung und Einordnung mit Hysterese', () => {
    expect(Math.round(distanceM(HOME, { lat: 53.551, lon: 9.99 }))).toBe(111);
    const p = normalizePresencePrefs({ home: HOME, radiusM: 150 });
    expect(classify({ lat: 53.5505, lon: 9.99 }, p)).toBe('anwesend'); // ~56 m
    expect(classify({ lat: 53.5517, lon: 9.99 }, p)).toBeNull(); // ~189 m: Puffer (150–200 m)
    expect(classify({ lat: 53.553, lon: 9.99 }, p)).toBe('abwesend'); // ~334 m
    expect(classify({ lat: 53.553, lon: 9.99, accuracyM: 800 }, p)).toBeNull(); // zu ungenau
    expect(() => classify(HOME, DEFAULT_PRESENCE)).toThrow('Wohnungsstandort');
  });
  it('Einstellungen werden begrenzt, Standort gerundet', () => {
    const p = normalizePresencePrefs({ home: { lat: 53.551234567, lon: 9.987654321 }, radiusM: 5, leaveDelayMin: -1, minSwitchMin: 500 });
    expect(p.home).toEqual({ lat: 53.5512, lon: 9.9877 });
    expect(p).toMatchObject({ radiusM: 150, leaveDelayMin: 5, minSwitchMin: 10 });
    expect(normalizePresencePrefs({ home: { lat: 200, lon: 0 } }).home).toBeNull();
  });
  it('von Hand sofort, automatisch mit Wartezeit, Gegenmeldung verwirft, Flatterschutz', async () => {
    const changes: string[] = [];
    const pr = new Presence(new Settings(await migratedDb()), (s) => { changes.push(s.status); });
    expect((await pr.state()).status).toBe('unbekannt');
    expect((await pr.report('anwesend', 'manuell', T0)).result).toBe('uebernommen');
    // Verlassen per Kurzbefehl: 5 Minuten Wartezeit
    expect((await pr.report('abwesend', 'kurzbefehl', min(1))).result).toBe('wartet');
    expect(await pr.tick(min(3))).toBe(false);
    expect(await pr.tick(min(7))).toBe(true);
    expect((await pr.state()).status).toBe('abwesend');
    // Sofort wieder „anwesend“ (GPS-Sprung): innerhalb des Mindestabstands verworfen
    expect((await pr.report('anwesend', 'kurzbefehl', min(9))).result).toBe('verworfen');
    // Später ankommen: ohne Wartezeit (Standard 0)
    expect((await pr.report('anwesend', 'kurzbefehl', min(30))).result).toBe('uebernommen');
    // Verlassen gemeldet, aber in der Wartezeit Gegenmeldung → beide verworfen
    expect((await pr.report('abwesend', 'standort', min(60))).result).toBe('wartet');
    expect((await pr.report('anwesend', 'standort', min(62))).result).toBe('verworfen');
    expect(await pr.tick(min(70))).toBe(false);
    expect((await pr.state()).status).toBe('anwesend');
    expect((await pr.report('anwesend', 'manuell', min(80))).result).toBe('unveraendert');
    expect(changes).toEqual(['anwesend', 'abwesend', 'anwesend']);
    expect((await pr.log()).length).toBeGreaterThanOrEqual(8);
  });
  it('einmalige Standortprüfung speichert keine Position', async () => {
    const kv = new Settings(await migratedDb());
    const pr = new Presence(kv);
    await pr.setPrefs({ home: HOME, arriveDelayMin: 0 });
    expect((await pr.checkPosition({ lat: 53.5501, lon: 9.9901, accuracyM: 20 }, T0))?.result).toBe('uebernommen');
    expect((await pr.checkPosition({ lat: 53.5517, lon: 9.99 }, min(20)))?.result).toBe('verworfen');
    const all = JSON.stringify([await kv.get('presence.state', null), await kv.get('presence.log', null)]);
    expect(all).not.toContain('53.5501');
    expect(all).not.toContain('9.9901');
  });
  it('Automatisierungen: Regel „beim Verlassen“ läuft beim Wechsel', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'simulation');
    const dev = new Devices(db, store, new DomainEvents());
    const auto = new Automations(db, store, dev);
    const licht = await dev.create({ kind: 'licht', name: 'Flurlicht' });
    await dev.execute(licht, { name: 'ein' });
    const rule = await auto.createRule({ name: 'Alles aus', trigger: { type: 'anwesenheit', status: 'abwesend' }, actions: [{ deviceId: licht, cmd: { name: 'aus' } }] });
    await auto.setEnabled(rule, true);
    await expect(auto.createRule({ name: 'X', trigger: { type: 'anwesenheit', status: 'egal' as 'anwesend' }, actions: [] })).rejects.toThrow('Anwesenheit');
    expect(await auto.describeTrigger({ type: 'anwesenheit', status: 'abwesend' })).toBe('beim Verlassen der Wohnung');
    const pr = new Presence(new Settings(db), async (s) => { if (s.status !== 'unbekannt') await auto.onPresence(s.status, T0); });
    await pr.report('abwesend', 'manuell', T0);
    expect((await dev.device(licht)).state.on).toBe(false);
    expect((await auto.onPresence('anwesend', T0))).toEqual([]);
  });
});

describe('NFC-Tags (11.6)', () => {
  it('anlegen, prüfen, auflösen, protokollieren', async () => {
    const tags = new NfcTags(new Settings(await migratedDb()));
    const t = await tags.create('Waschmaschine', { typ: 'oeffnen', ziel: 'waesche' }, '2026-12-10', T0, 'abcdef2345');
    expect(tagCommand(t.id)).toBe('myhome:typ=tag&id=abcdef2345');
    expect(parseCommand(tagCommand(t.id), '2026-12-10')).toEqual({ typ: 'tag', id: 'abcdef2345' });
    await expect(tags.create('waschmaschine', { typ: 'einkauf', artikel: 'X' }, '2026-12-10')).rejects.toThrow('vergeben');
    await expect(tags.create('Schleife', { typ: 'tag', id: 'abcdef2345' }, '2026-12-10')).rejects.toThrow('nicht erlaubt');
    await expect(tags.create('Frei', { typ: 'text', text: 'Milch' }, '2026-12-10')).rejects.toThrow('nicht erlaubt');
    await expect(tags.create('Kaputt', { typ: 'einkauf' }, '2026-12-10')).rejects.toThrow('Artikel fehlt');
    const r = await tags.resolve(t.id, '2026-12-10', { simulated: true, now: min(5) });
    expect(r.intent).toEqual({ typ: 'oeffnen', ziel: 'waesche' });
    expect((await tags.list('2026-12-10'))[0]!.lastUsedAt).toBe(min(5).toISOString());
    await expect(tags.resolve('unbekannt1', '2026-12-10')).rejects.toThrow('Unbekanntes NFC-Tag');
    expect((await tags.log()).map((l) => l.result)).toEqual(['unbekannt', 'simuliert']);
    const u = await tags.update(t.id, 'Kühlschrank', { typ: 'einkauf', artikel: 'Milch' }, '2026-12-10');
    expect(u.query).toBe('typ=einkauf&artikel=Milch');
    await tags.remove(t.id, '2026-12-10');
    expect(await tags.list('2026-12-10')).toEqual([]);
  });
  it('Kennungen sind zufällig und ohne verwechselbare Zeichen; Obergrenze', async () => {
    const id = newTagId();
    expect(id).toMatch(/^[a-z2-9]{10}$/);
    expect(id).not.toMatch(/[lo01]/);
    const kv = new Settings(await migratedDb());
    const tags = new NfcTags(kv);
    await kv.set('nfc.tags', Array.from({ length: MAX_TAGS }, (_, i) => ({ id: `tagid${String(i).padStart(4, '0')}x`.replace(/[01]/g, 'a'), name: `T${i}`, query: 'typ=backup', createdAt: '', lastUsedAt: null })));
    await expect(tags.create('Neu', { typ: 'backup' }, '2026-12-10')).rejects.toThrow(`Höchstens ${MAX_TAGS}`);
  });
});
