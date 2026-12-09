import type { HaSocket, HaState } from '../src/modules/devices/homeassistant';

/** Nachgebaute Home-Assistant-Gegenstelle nach der WebSocket-API (Anmeldung, get_states, state_changed, call_service, ping). */
export class FakeHa {
  states = new Map<string, HaState>();
  calls: { domain: string; service: string; service_data?: Record<string, unknown>; target?: { entity_id: string } }[] = [];
  connections = 0;
  /** Nächste Verbindungsversuche scheitern sofort. */
  refuse = 0;
  /** Dienstaufrufe mit Fehler beantworten. */
  failServices = false;
  private open: FakeSocket[] = [];
  constructor(readonly token: string, initial: HaState[]) { for (const s of initial) this.states.set(s.entity_id, s); }

  factory = (url: string): HaSocket => {
    if (!url.endsWith('/api/websocket')) throw new Error('falscher Pfad');
    const sock = new FakeSocket(this);
    this.connections++;
    if (this.refuse > 0) { this.refuse--; queueMicrotask(() => sock.onclose?.()); return sock; }
    this.open.push(sock);
    queueMicrotask(() => { sock.onopen?.(); sock.deliver({ type: 'auth_required', ha_version: '2026.12.0' }); });
    return sock;
  };

  /** Verbindung serverseitig abreißen lassen. */
  drop() { const s = this.open; this.open = []; for (const x of s) x.serverClose(); }
  get openCount() { return this.open.length; }
  forget(s: FakeSocket) { this.open = this.open.filter((x) => x !== s); }

  /** Zustand ändern (wie ein echtes Gerät) und an Abonnenten senden. */
  setState(entityId: string, state: string, attributes?: Record<string, unknown>) {
    const old = this.states.get(entityId);
    const n: HaState = { entity_id: entityId, state, attributes: attributes ?? old?.attributes ?? {} };
    this.states.set(entityId, n);
    for (const s of this.open) s.emit(entityId, old ?? null, n);
  }

  handle(sock: FakeSocket, m: Record<string, unknown>) {
    if (!sock.authed) {
      if (m.type !== 'auth') return;
      if (m.access_token === this.token) { sock.authed = true; sock.deliver({ type: 'auth_ok', ha_version: '2026.12.0' }); }
      else { sock.deliver({ type: 'auth_invalid', message: 'Invalid access token or password' }); queueMicrotask(() => sock.serverClose()); }
      return;
    }
    const id = m.id as number;
    switch (m.type) {
      case 'get_states': return sock.deliver({ id, type: 'result', success: true, result: [...this.states.values()] });
      case 'subscribe_events': sock.subs.add(id); return sock.deliver({ id, type: 'result', success: true, result: null });
      case 'ping': return sock.deliver({ id, type: 'pong' });
      case 'call_service': {
        const c = m as unknown as FakeHa['calls'][number];
        this.calls.push({ domain: c.domain, service: c.service, service_data: c.service_data, target: c.target });
        if (this.failServices) return sock.deliver({ id, type: 'result', success: false, error: { code: 'home_assistant_error', message: 'Gerät antwortet nicht' } });
        const eid = c.target?.entity_id ?? '';
        const cur = this.states.get(eid);
        if (!cur) return sock.deliver({ id, type: 'result', success: false, error: { code: 'not_found', message: 'Entity not found' } });
        sock.deliver({ id, type: 'result', success: true, result: { context: { id: 'x' } } });
        const a = { ...cur.attributes };
        let st = cur.state;
        if (c.service === 'turn_on') { st = 'on'; if (c.service_data?.brightness_pct) a.brightness = Math.round((Number(c.service_data.brightness_pct) / 100) * 255); }
        if (c.service === 'turn_off') st = 'off';
        if (c.service === 'lock') st = 'locked';
        if (c.service === 'unlock') st = 'unlocked';
        if (c.service === 'set_temperature') a.temperature = c.service_data?.temperature;
        if (c.service === 'set_hvac_mode') st = String(c.service_data?.hvac_mode);
        if (c.service === 'close_valve') st = 'closed';
        if (c.service === 'open_valve') st = 'open';
        queueMicrotask(() => this.setState(eid, st, a));
        return;
      }
      default: return sock.deliver({ id, type: 'result', success: false, error: { code: 'unknown_command', message: 'Unknown command.' } });
    }
  }
}

class FakeSocket implements HaSocket {
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  authed = false;
  subs = new Set<number>();
  closed = false;
  sent: string[] = [];
  constructor(private readonly ha: FakeHa) {}
  send(data: string) { if (this.closed) throw new Error('closed'); this.sent.push(data); const m = JSON.parse(data); queueMicrotask(() => this.ha.handle(this, m)); }
  close() { if (this.closed) return; this.closed = true; this.ha.forget(this); queueMicrotask(() => this.onclose?.()); }
  serverClose() { this.close(); }
  deliver(m: unknown) { if (!this.closed) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(m) })); }
  emit(entityId: string, old: HaState | null, n: HaState) {
    for (const id of this.subs) this.deliver({ id, type: 'event', event: { event_type: 'state_changed', data: { entity_id: entityId, old_state: old, new_state: n }, origin: 'LOCAL', time_fired: new Date().toISOString() } });
  }
}
