import { HaClient, HaError, wsUrl, type HaServiceCall, type HaSocketFactory, type HaState } from './homeassistant';

/**
 * Fernzugriff, App-Seite (11.9, ADR-053). MyHome verbindet sich mit Home Assistant über bis zu zwei Wege:
 * „lokal“ (im Heimnetz) und „fern“ (unterwegs, z. B. über Tailscale Serve). Der Verbinder probiert zuerst den lokalen,
 * dann den Fern-Weg, überwacht die Verbindung und verbindet mit Wartezeiten neu. Ohne Freigabe F-HW-1 bleibt er gesperrt.
 * Die eigentliche VPN-/Tunnel-Infrastruktur ist NICHT Teil der App (E-10, eigene Freigabe).
 */
export type Route = 'lokal' | 'fern';
export type Via = 'heimnetz' | 'tailscale' | 'wireguard' | 'nabu-casa' | 'andere';
export interface RemoteProfile { route: Route; url: string; via: Via }
export const ROUTE_LABEL: Record<Route, string> = { lokal: 'Im Heimnetz', fern: 'Unterwegs' };
export const VIA_LABEL: Record<Via, string> = { heimnetz: 'Heimnetz (WLAN)', tailscale: 'Tailscale (empfohlen)', wireguard: 'WireGuard', 'nabu-casa': 'Home Assistant Cloud (kostenpflichtig)', andere: 'Andere' };

export class RemoteError extends Error {}

/** Prüft ein Profil. Beide Wege brauchen https/wss, weil die App über HTTPS läuft; keine Zugangsdaten in der Adresse. */
export function validateProfile(p: { route: Route; url: string; via: Via }): RemoteProfile {
  if (p.route !== 'lokal' && p.route !== 'fern') throw new RemoteError('Weg unbekannt');
  if (!(p.via in VIA_LABEL)) throw new RemoteError('Verbindungsart unbekannt');
  const url = p.url.trim().replace(/\/+$/, '');
  try { wsUrl(url); } catch (e) { throw new RemoteError((e as Error).message); }
  const u = new URL(url);
  if (u.protocol !== 'https:') throw new RemoteError('Nur https-Adressen');
  if (u.search || u.hash) throw new RemoteError('Adresse ohne Parameter angeben');
  return { route: p.route, url, via: p.via };
}
export function normalizeProfiles(raw: unknown): RemoteProfile[] {
  const out: RemoteProfile[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    try { const p = validateProfile(r as RemoteProfile); if (!out.some((x) => x.route === p.route)) out.push(p); } catch { /* verwerfen */ }
  }
  return out.sort((a, b) => (a.route === 'lokal' ? -1 : 1) - (b.route === 'lokal' ? -1 : 1));
}

export type ConnState = 'gesperrt' | 'getrennt' | 'verbinde' | 'verbunden' | 'zugang-abgelehnt';
export interface ConnStatus { state: ConnState; route: Route | null; since: string | null; attempt: number; lastError: string | null; nextRetryMs: number | null }
export const CONN_LABEL: Record<ConnState, string> = { gesperrt: 'gesperrt (Freigabe F-HW-1 fehlt)', getrennt: 'getrennt', verbinde: 'verbinde …', verbunden: 'verbunden', 'zugang-abgelehnt': 'Zugang abgelehnt (Token prüfen)' };

export interface ConnectorOptions {
  /** Freigabe F-HW-1 (reale Geräte). Ohne sie baut der Verbinder keine Verbindung auf. */
  approved: boolean;
  profiles: RemoteProfile[];
  token: string;
  socket: HaSocketFactory;
  backoffMs?: number[];
  connectTimeoutMs?: number;
  requestTimeoutMs?: number;
  now?: () => Date;
  onStatus?: (s: ConnStatus) => void;
  onSnapshot?: (s: HaState[]) => void;
  onState?: (s: HaState) => void;
}

/** Verbinder mit Wegwahl (lokal vor fern), Überwachung und Wiederverbindung. Das Token bleibt nur im Speicher. */
export class HaConnector {
  status: ConnStatus;
  private client: HaClient | null = null;
  private stopped = true;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;

  constructor(private readonly o: ConnectorOptions) {
    this.status = { state: o.approved ? 'getrennt' : 'gesperrt', route: null, since: null, attempt: 0, lastError: null, nextRetryMs: null };
  }
  private now() { return (this.o.now ?? (() => new Date()))(); }
  private set(p: Partial<ConnStatus>) { this.status = { ...this.status, ...p }; this.o.onStatus?.(this.status); }

  /** Verbinden: löst auf, sobald ein Weg steht; sonst Fehler (Wiederverbindung läuft im Hintergrund weiter). */
  async connect(): Promise<Route> {
    if (!this.o.approved) throw new RemoteError('Home Assistant ist gesperrt: Freigabe F-HW-1 fehlt.');
    const profiles = normalizeProfiles(this.o.profiles);
    if (!profiles.length) throw new RemoteError('Keine Adresse hinterlegt.');
    if (!this.o.token.trim()) throw new RemoteError('Kein Zugangstoken.');
    this.stopped = false;
    return this.tryAll(profiles);
  }

  private async tryAll(profiles: RemoteProfile[]): Promise<Route> {
    this.set({ state: 'verbinde', attempt: this.attempt, nextRetryMs: null });
    let last = 'Keine Verbindung';
    for (const p of profiles) {
      if (this.stopped) break;
      const client = new HaClient({
        url: wsUrl(p.url), token: this.o.token, socket: this.o.socket, timeoutMs: this.o.requestTimeoutMs,
        onSnapshot: (s) => this.o.onSnapshot?.(s), onState: (s) => this.o.onState?.(s),
        onStatus: (s) => { if (s === 'getrennt' && this.client === client && this.status.state === 'verbunden') this.lost(client); },
      });
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        await Promise.race([
          client.connect(),
          new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new HaError('Zeitüberschreitung', 'zeit')), this.o.connectTimeoutMs ?? 8000); }),
        ]);
        if (timer) clearTimeout(timer);
        if (this.stopped) { client.close(); break; }
        this.client = client;
        this.attempt = 0;
        this.set({ state: 'verbunden', route: p.route, since: this.now().toISOString(), attempt: 0, lastError: null, nextRetryMs: null });
        return p.route;
      } catch (e) {
        if (timer) clearTimeout(timer);
        client.close();
        last = `${ROUTE_LABEL[p.route]}: ${(e as Error).message}`;
        if ((e as HaError).code === 'zugang') {
          this.stopped = true;
          this.set({ state: 'zugang-abgelehnt', route: null, lastError: last, nextRetryMs: null });
          throw new RemoteError(last);
        }
      }
    }
    this.set({ state: 'getrennt', route: null, lastError: last });
    this.schedule(profiles);
    throw new RemoteError(last);
  }

  private lost(client: HaClient) {
    this.client = null;
    this.set({ state: 'getrennt', route: null, lastError: 'Verbindung verloren', since: this.now().toISOString() });
    client.close();
    this.schedule(normalizeProfiles(this.o.profiles));
  }

  private schedule(profiles: RemoteProfile[]) {
    if (this.stopped || this.retry) return;
    const b = this.o.backoffMs ?? [2000, 5000, 15000, 60000, 300000];
    const wait = b[Math.min(this.attempt, b.length - 1)] ?? 60000;
    this.attempt++;
    this.set({ nextRetryMs: wait, attempt: this.attempt });
    this.retry = setTimeout(() => { this.retry = null; if (!this.stopped) void this.tryAll(profiles).catch(() => {}); }, wait);
  }

  /** Jetzt neu verbinden (z. B. nach Netzwechsel oder auf Knopfdruck). */
  reconnect(): Promise<Route> {
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    const c = this.client;
    this.client = null;
    c?.close();
    this.attempt = 0;
    return this.connect();
  }

  /** Befehlsweg für Devices.attachHa. */
  async callService(c: HaServiceCall): Promise<void> {
    if (!this.client || this.status.state !== 'verbunden') throw new RemoteError('Nicht verbunden');
    await this.client.callService(c);
  }

  close() {
    this.stopped = true;
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    const c = this.client;
    this.client = null;
    c?.close();
    this.set({ state: this.o.approved ? 'getrennt' : 'gesperrt', route: null, nextRetryMs: null });
  }
}
