import { describe, expect, it } from 'vitest';
import { FakeHa } from './haMock';
import { HaConnector, normalizeProfiles, validateProfile, type ConnStatus } from '../src/modules/devices/remote';
import type { HaSocketFactory } from '../src/modules/devices/homeassistant';

const TOKEN = 'synthetisch-token';
const states = [{ entity_id: 'light.flur', state: 'off', attributes: { friendly_name: 'Flur' } }];
const profiles = [
  { route: 'fern' as const, url: 'https://ha.beispiel.ts.net', via: 'tailscale' as const },
  { route: 'lokal' as const, url: 'https://ha.local.beispiel', via: 'heimnetz' as const },
];
function net() {
  const local = new FakeHa(TOKEN, states), remote = new FakeHa(TOKEN, states);
  const socket: HaSocketFactory = (url) => (url.includes('ts.net') ? remote : local).factory(url);
  return { local, remote, socket };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Fernzugriff, App-Seite (11.9)', () => {
  it('Profile: nur https, keine Zugangsdaten, je Weg eines, lokal zuerst', () => {
    expect(() => validateProfile({ route: 'fern', url: 'http://ha.beispiel', via: 'andere' })).toThrow('https');
    expect(() => validateProfile({ route: 'fern', url: 'https://user:pw@ha.beispiel', via: 'andere' })).toThrow('Zugangsdaten');
    expect(validateProfile({ route: 'lokal', url: 'https://ha.local.beispiel/', via: 'heimnetz' }).url).toBe('https://ha.local.beispiel');
    expect(normalizeProfiles([...profiles, { route: 'fern', url: 'https://zweite.beispiel', via: 'andere' }, { route: 'x', url: '', via: 'y' }]).map((p) => p.route)).toEqual(['lokal', 'fern']);
  });

  it('ohne Freigabe F-HW-1 gesperrt, baut keine Verbindung auf', async () => {
    const n = net();
    const c = new HaConnector({ approved: false, profiles, token: TOKEN, socket: n.socket });
    expect(c.status.state).toBe('gesperrt');
    await expect(c.connect()).rejects.toThrow('F-HW-1');
    expect(n.local.connections + n.remote.connections).toBe(0);
  });

  it('lokal zuerst; fällt auf Fernzugriff zurück; verbindet nach Abbruch neu', async () => {
    const n = net();
    const seen: ConnStatus[] = [];
    let snaps = 0;
    const c = new HaConnector({ approved: true, profiles, token: TOKEN, socket: n.socket, backoffMs: [5], connectTimeoutMs: 200, onStatus: (s) => seen.push(s), onSnapshot: () => snaps++ });
    expect(await c.connect()).toBe('lokal');
    expect(c.status).toMatchObject({ state: 'verbunden', route: 'lokal' });
    // Unterwegs: Heimnetz nicht erreichbar → Abbruch → Wiederverbindung über den Fern-Weg
    n.local.refuse = 100;
    n.local.drop();
    await wait(60);
    expect(c.status).toMatchObject({ state: 'verbunden', route: 'fern' });
    expect(seen.some((s) => s.state === 'getrennt' && s.lastError === 'Verbindung verloren')).toBe(true);
    expect(snaps).toBe(2);
    await c.callService({ domain: 'light', service: 'turn_on', target: { entity_id: 'light.flur' } });
    expect(n.remote.calls).toHaveLength(1);
    c.close();
    expect(c.status.state).toBe('getrennt');
  });

  it('beide Wege weg: Status getrennt mit Wartezeit; falsches Token stoppt endgültig', async () => {
    const n = net();
    n.local.refuse = 100; n.remote.refuse = 100;
    const c = new HaConnector({ approved: true, profiles, token: TOKEN, socket: n.socket, backoffMs: [1000] });
    await expect(c.connect()).rejects.toThrow('Unterwegs');
    expect(c.status).toMatchObject({ state: 'getrennt', nextRetryMs: 1000, attempt: 1 });
    c.close();
    const m = net();
    const bad = new HaConnector({ approved: true, profiles, token: 'falsch', socket: m.socket, backoffMs: [5] });
    await expect(bad.connect()).rejects.toThrow();
    expect(bad.status.state).toBe('zugang-abgelehnt');
    await wait(30);
    expect(m.local.connections + m.remote.connections).toBe(1);
  });
});
