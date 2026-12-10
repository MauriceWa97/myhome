import type { Capability, Command, Kind, State } from './devices';

/**
 * Home-Assistant-Adapter (Arbeitspaket 8.2): WebSocket-Client nach der offiziellen API
 * (contributors.home-assistant.io/core/internals/websocket-api, Stand 12/2026), Abbildung der Entitäten auf das
 * MyHome-Gerätemodell und der Befehle auf HA-Dienste. Getestet nur gegen eine nachgebaute Gegenstelle;
 * eine echte Verbindung braucht die Freigabe F-HW-1, eine CSP-Öffnung für die HA-Adresse und – weil die App über
 * HTTPS läuft – eine wss://-Adresse (ws:// wird vom Browser als gemischter Inhalt blockiert).
 */

export class HaError extends Error {
  constructor(message: string, readonly code: string = 'fehler') { super(message); }
}

/** Minimaler Ausschnitt von WebSocket, damit Tests eine Gegenstelle einsetzen können. */
export interface HaSocket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
}
export type HaSocketFactory = (url: string) => HaSocket;

export interface HaState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
}

export type HaStatus = 'getrennt' | 'verbinde' | 'verbunden' | 'zugang-abgelehnt';

/** Prüft die HA-Adresse und liefert die WebSocket-URL. Nur https (→ wss); http nur für localhost (Entwicklung). */
export function wsUrl(base: string): string {
  let u: URL;
  try { u = new URL(base.trim()); } catch { throw new HaError('Adresse ungültig, z. B. https://homeassistant.example.ts.net', 'adresse'); }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) {
    throw new HaError('Nur https-Adressen: Die App läuft über HTTPS, unverschlüsselte Verbindungen blockiert der Browser.', 'adresse');
  }
  if (u.username || u.password) throw new HaError('Zugangsdaten gehören nicht in die Adresse.', 'adresse');
  return `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}${u.pathname.replace(/\/+$/, '')}/api/websocket`;
}

/** Ursprung für die CSP-Freigabe (connect-src), z. B. wss://ha.example.ts.net. */
export function cspOrigin(base: string): string {
  const u = new URL(wsUrl(base));
  return `${u.protocol}//${u.host}`;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const round1 = (v: number) => Math.round(v * 10) / 10;

export interface MappedEntity { kind: Kind; name: string; capabilities: Capability[]; state: State; available: boolean }

/** Bildet eine HA-Entität auf das Gerätemodell ab; nicht unterstützte Entitäten → null. */
export function mapEntity(s: HaState): MappedEntity | null {
  const [domain] = s.entity_id.split('.');
  const a = s.attributes ?? {};
  const name = typeof a.friendly_name === 'string' && a.friendly_name.trim() ? a.friendly_name.trim() : s.entity_id;
  const available = s.state !== 'unavailable' && s.state !== 'unknown';
  const dc = typeof a.device_class === 'string' ? a.device_class : '';
  switch (domain) {
    case 'light': {
      const b = num(a.brightness);
      return { kind: 'licht', name, capabilities: ['switch', 'dimmer'], available, state: { on: s.state === 'on', brightness: b == null ? 100 : Math.max(1, Math.round((b / 255) * 100)) } };
    }
    case 'switch':
      return { kind: 'steckdose', name, capabilities: ['switch'], available, state: { on: s.state === 'on', power: num(a.current_power_w) ?? 0 } };
    case 'climate': {
      const mode = s.state === 'off' ? 'aus' : a.preset_mode === 'eco' ? 'eco' : 'heizen';
      return { kind: 'thermostat', name, capabilities: ['thermostat', 'sensor.temperature'], available, state: { mode, setpoint: num(a.temperature), current: num(a.current_temperature), battery: null } };
    }
    case 'binary_sensor':
      if (dc === 'smoke') return { kind: 'rauchmelder', name, capabilities: ['alarm.smoke'], available, state: { alarm: s.state === 'on', battery: null } };
      if (dc === 'moisture') return { kind: 'wassermelder', name, capabilities: ['alarm.water'], available, state: { alarm: s.state === 'on', battery: null } };
      if (['motion', 'occupancy', 'presence'].includes(dc)) return { kind: 'bewegungsmelder', name, capabilities: ['motion'], available, state: { motion: s.state === 'on', battery: null } };
      if (!['window', 'door', 'opening', 'garage_door'].includes(dc)) return null;
      return { kind: 'fenster', name, capabilities: ['contact'], available, state: { open: s.state === 'on', battery: null } };
    case 'sensor': {
      const v = num(s.state);
      if (dc === 'temperature') return { kind: 'sensor', name, capabilities: ['sensor.temperature'], available: available && v != null, state: { temperature: v == null ? null : round1(v), humidity: null, battery: null } };
      if (['energy', 'gas', 'water'].includes(dc) && ['total', 'total_increasing'].includes(String(a.state_class ?? ''))) {
        return { kind: 'zaehler', name, capabilities: ['energy_meter'], available: available && v != null, state: { value: v, unit: typeof a.unit_of_measurement === 'string' ? a.unit_of_measurement : '' } };
      }
      if (dc === 'humidity') return { kind: 'sensor', name, capabilities: ['sensor.humidity'], available: available && v != null, state: { temperature: null, humidity: v == null ? null : Math.round(v), battery: null } };
      return null;
    }
    case 'vacuum': {
      const status = s.state === 'cleaning' ? 'saugt' : s.state === 'returning' ? 'kehrt-zurueck' : s.state === 'error' ? 'fehler' : 'angedockt';
      return { kind: 'saugroboter', name, capabilities: ['vacuum'], available, state: { status, battery: num(a.battery_level), progress: 0 } };
    }
    case 'lock':
      return { kind: 'schloss', name, capabilities: ['lock'], available: available && s.state !== 'jammed', state: { locked: s.state === 'locked' || s.state === 'locking', battery: null } };
    case 'valve':
      return { kind: 'ventil', name, capabilities: ['valve'], available, state: { open: s.state === 'open' || s.state === 'opening' } };
    case 'cover': {
      // Nur Rollläden/Jalousien mit Positionsangabe; Garagentore und Türen bewusst nicht (Sicherheit).
      if (['garage', 'gate', 'door'].includes(dc)) return null;
      const p = num(a.current_position);
      return { kind: 'rollladen', name, capabilities: ['cover'], available, state: { position: p == null ? (s.state === 'closed' ? 0 : 100) : Math.round(p) } };
    }
    default:
      return null;
  }
}

/** Gründe, warum eine Entität nicht übernommen wird (für die Geräte-Suche). */
function unsupportedReason(s: HaState): string {
  const [domain] = s.entity_id.split('.');
  const dc = typeof s.attributes?.device_class === 'string' ? s.attributes.device_class : '';
  if (domain === 'cover' && ['garage', 'gate', 'door'].includes(dc)) return 'Tor/Tür: bewusst nicht steuerbar';
  if (domain === 'binary_sensor') return `Sensorart „${dc || 'ohne Angabe'}“ wird nicht unterstützt`;
  if (domain === 'sensor') return `Messgröße „${dc || 'ohne Angabe'}“ wird nicht unterstützt`;
  if (['alarm_control_panel', 'camera', 'media_player', 'button', 'script', 'automation', 'scene'].includes(domain ?? '')) return 'Bereich wird in MyHome nicht abgebildet';
  return `Bereich „${domain}“ wird nicht unterstützt`;
}

/**
 * Geräte-Suche: zeigt vor der Übernahme, welche HA-Entitäten MyHome abbilden kann und welche nicht (mit Grund).
 * Hersteller-spezifische Geräte (z. B. Geschirrspüler über Hersteller-Integrationen) haben in HA keinen einheitlichen
 * Bereich; sie erscheinen als nicht unterstützt statt als falsch erkannte Geräte.
 */
export function discoverHa(states: HaState[]): { supported: { entityId: string; name: string; kind: Kind; available: boolean }[]; unsupported: { entityId: string; reason: string }[] } {
  const supported: { entityId: string; name: string; kind: Kind; available: boolean }[] = [];
  const unsupported: { entityId: string; reason: string }[] = [];
  for (const s of states) {
    const m = mapEntity(s);
    if (m) supported.push({ entityId: s.entity_id, name: m.name, kind: m.kind, available: m.available });
    else unsupported.push({ entityId: s.entity_id, reason: unsupportedReason(s) });
  }
  return { supported, unsupported };
}

export interface HaServiceCall { domain: string; service: string; service_data?: Record<string, unknown>; target: { entity_id: string } }

/** Übersetzt einen MyHome-Befehl in einen HA-Dienstaufruf. */
export function toService(kind: Kind, entityId: string, cmd: Command): HaServiceCall {
  const domain = entityId.split('.')[0] ?? '';
  const target = { entity_id: entityId };
  const call = (service: string, service_data?: Record<string, unknown>): HaServiceCall => ({ domain, service, ...(service_data ? { service_data } : {}), target });
  switch (cmd.name) {
    case 'ein': return call('turn_on');
    case 'aus': return call('turn_off');
    case 'umschalten': return call('toggle');
    case 'helligkeit': {
      const v = num(cmd.value);
      if (kind !== 'licht' || v == null || v < 1 || v > 100) throw new HaError('Helligkeit 1–100 %');
      return call('turn_on', { brightness_pct: Math.round(v) });
    }
    case 'sollwert': {
      const v = num(cmd.value);
      if (kind !== 'thermostat' || v == null || v < 5 || v > 30) throw new HaError('Solltemperatur 5–30 °C');
      return call('set_temperature', { temperature: round1(v) });
    }
    case 'modus':
      if (kind !== 'thermostat') break;
      if (cmd.value === 'aus') return call('set_hvac_mode', { hvac_mode: 'off' });
      if (cmd.value === 'eco') return call('set_preset_mode', { preset_mode: 'eco' });
      if (cmd.value === 'heizen') return call('set_hvac_mode', { hvac_mode: 'heat' });
      break;
    case 'saugen': if (kind === 'saugroboter') return call('start'); break;
    case 'zur-station': if (kind === 'saugroboter') return call('return_to_base'); break;
    case 'verriegeln': if (kind === 'schloss') return call('lock'); break;
    case 'entriegeln': if (kind === 'schloss') return call('unlock'); break;
    case 'ventil-auf': if (kind === 'ventil') return call('open_valve'); break;
    case 'ventil-zu': if (kind === 'ventil') return call('close_valve'); break;
    case 'position': {
      const v = num(cmd.value);
      if (kind !== 'rollladen' || v == null || v < 0 || v > 100) throw new HaError('Position 0–100 %');
      return call('set_cover_position', { position: Math.round(v) });
    }
  }
  throw new HaError(`Befehl „${cmd.name}“ wird für dieses Gerät nicht unterstützt`);
}

interface Pending { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }

export interface HaClientOptions {
  url: string;
  token: string;
  socket: HaSocketFactory;
  /** Antwortzeit je Anfrage. */
  timeoutMs?: number;
  /** Wartezeiten für die Wiederverbindung (Backoff), danach bleibt der letzte Wert. */
  backoffMs?: number[];
  onStatus?: (s: HaStatus, info?: string) => void;
  onState?: (s: HaState) => void;
  /** Nach jeder (Wieder-)Verbindung: vollständiger Stand. */
  onSnapshot?: (s: HaState[]) => void;
}

/**
 * WebSocket-Client: Anmeldung mit Token, get_states, state_changed-Abo, call_service, Wiederverbindung mit
 * Backoff (nicht nach abgelehntem Token). Das Token wird nur im Speicher gehalten und nie protokolliert.
 */
export class HaClient {
  status: HaStatus = 'getrennt';
  haVersion: string | null = null;
  private ws: HaSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private subId: number | null = null;
  private stopped = true;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly o: HaClientOptions) {}

  private set(s: HaStatus, info?: string) { this.status = s; this.o.onStatus?.(s, info); }

  /** Verbinden; löst nach auth_ok und erstem Stand auf. */
  connect(): Promise<void> {
    this.stopped = false;
    return this.open();
  }

  private open(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.set('verbinde');
      let settled = false;
      const done = (e?: Error) => { if (settled) return; settled = true; if (e) reject(e); else resolve(); };
      let ws: HaSocket;
      try { ws = this.o.socket(this.o.url); } catch (e) { this.set('getrennt'); done(new HaError((e as Error).message, 'verbindung')); this.schedule(); return; }
      this.ws = ws;
      ws.onerror = () => {};
      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        this.failAll(new HaError('Verbindung getrennt', 'verbindung'));
        if (this.status !== 'zugang-abgelehnt') this.set('getrennt');
        done(new HaError('Verbindung getrennt', 'verbindung'));
        this.schedule();
      };
      ws.onmessage = (ev) => {
        let msgs: unknown;
        try { msgs = JSON.parse(ev.data); } catch { return; }
        for (const m of (Array.isArray(msgs) ? msgs : [msgs]) as Record<string, unknown>[]) {
          if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: this.o.token }));
          else if (m.type === 'auth_invalid') {
            this.stopped = true;
            this.set('zugang-abgelehnt', typeof m.message === 'string' ? m.message : undefined);
            done(new HaError('Home Assistant hat den Zugang abgelehnt (Token prüfen).', 'zugang'));
            ws.close();
          } else if (m.type === 'auth_ok') {
            this.haVersion = typeof m.ha_version === 'string' ? m.ha_version : null;
            void this.afterAuth().then(() => { this.attempt = 0; this.set('verbunden'); done(); }, (e: Error) => { done(e); ws.close(); });
          } else if (m.type === 'result' || m.type === 'pong') this.settle(m);
          else if (m.type === 'event' && m.id === this.subId) {
            const ns = (m.event as { data?: { new_state?: HaState | null; entity_id?: string } } | undefined)?.data;
            if (ns?.new_state) this.o.onState?.(ns.new_state);
            else if (ns?.entity_id) this.o.onState?.({ entity_id: ns.entity_id, state: 'unavailable', attributes: {} });
          }
        }
      };
    });
  }

  private async afterAuth() {
    const states = (await this.request({ type: 'get_states' })) as HaState[];
    this.o.onSnapshot?.(Array.isArray(states) ? states : []);
    const id = this.nextId;
    this.subId = id;
    await this.request({ type: 'subscribe_events', event_type: 'state_changed' });
  }

  private schedule() {
    if (this.stopped || this.retry) return;
    const b = this.o.backoffMs ?? [1000, 2000, 5000, 15000, 60000];
    const wait = b[Math.min(this.attempt, b.length - 1)];
    this.attempt++;
    this.retry = setTimeout(() => { this.retry = null; if (!this.stopped) void this.open().catch(() => {}); }, wait);
  }

  private settle(m: Record<string, unknown>) {
    const p = this.pending.get(m.id as number);
    if (!p) return;
    this.pending.delete(m.id as number);
    clearTimeout(p.timer);
    if (m.type === 'pong') return p.resolve(null);
    if (m.success) p.resolve(m.result);
    else {
      const err = (m.error ?? {}) as { code?: string; message?: string };
      p.reject(new HaError(err.message || 'Home Assistant meldet einen Fehler', err.code || 'fehler'));
    }
  }
  private failAll(e: Error) {
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(e); }
    this.pending.clear();
  }

  /** Anfrage mit eigener id; Antwort oder Fehler/Zeitüberschreitung. */
  request(msg: Record<string, unknown>): Promise<unknown> {
    const ws = this.ws;
    if (!ws) return Promise.reject(new HaError('Nicht verbunden', 'verbindung'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new HaError('Keine Antwort von Home Assistant', 'zeit')); }, this.o.timeoutMs ?? 10000);
      this.pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ ...msg, id }));
    });
  }

  async callService(c: HaServiceCall): Promise<void> {
    if (this.status !== 'verbunden') throw new HaError('Nicht verbunden', 'verbindung');
    await this.request({ type: 'call_service', ...c });
  }
  ping() { return this.request({ type: 'ping' }); }

  /** Trennen, keine Wiederverbindung. */
  close() {
    this.stopped = true;
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    const ws = this.ws;
    this.ws = null;
    this.failAll(new HaError('Verbindung beendet', 'verbindung'));
    ws?.close();
    this.set('getrennt');
  }
}
