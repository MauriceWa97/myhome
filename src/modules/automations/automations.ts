import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import type { DeviceStateEvent } from '../../core/events';
import { securityOf, type Command, type Device, type Devices, type Security } from '../devices/devices';

/**
 * Automatisierungen (Modul 24, SMART-HOME-KONZEPT §7): Szenen und Wenn-Dann-Regeln über die Geräte-API.
 * - Regeln dürfen keine Aktionen der Klasse „hoch“ enthalten (Prüfung beim Speichern und bei der Ausführung).
 * - Konflikt- und Schleifenprüfung vor dem Aktivieren (Warnungen), Schleifenschutz zur Laufzeit
 *   (Kettenlänge, Auslösungen pro Minute), Trockenlauf ohne Ausführung, Historie jeder Ausführung.
 * - Läuft nur bei geöffneter App; dauerhafte Automatisierungen gehören nach Home Assistant.
 */

export class AutomationError extends Error {}

export type Op = '=' | '>' | '<';
export type Value = string | number | boolean;
export type Trigger =
  | { type: 'zeit'; time: string; days: number[] }
  | { type: 'zustand'; deviceId: string; key: string; op: Op; value: Value }
  | { type: 'manuell' }
  /** Anwesenheit wechselt (11.7): Wohnung verlassen bzw. erreicht. */
  | { type: 'anwesenheit'; status: 'anwesend' | 'abwesend' };
export type Condition =
  | { type: 'zeitfenster'; from: string; to: string }
  | { type: 'zustand'; deviceId: string; key: string; op: Op; value: Value };
export type Action = { deviceId: string; cmd: Command } | { sceneId: string };

export interface Scene { id: string; name: string; actions: Action[]; notes: string | null; version: number }
export interface Rule { id: string; name: string; enabled: number; trigger: Trigger; conditions: Condition[]; actions: Action[]; last_run_at: string | null; notes: string | null; version: number }
export interface RunDetail { device: string; command: string; security: Security; result: 'ok' | 'geplant' | 'abgelehnt' | 'fehler'; message?: string }
export interface Run { id: string; rule_id: string | null; scene_id: string | null; at: string; mode: 'ausfuehrung' | 'trockenlauf'; trigger: string | null; result: 'ok' | 'teilweise' | 'uebersprungen' | 'abgelehnt' | 'fehler'; details: RunDetail[] }
export interface Warning { kind: 'konflikt' | 'schleife'; text: string }

/** Höchstzahl Regeln hintereinander, die sich gegenseitig auslösen. */
export const MAX_DEPTH = 3;
/** Höchstzahl Ausführungen einer Regel pro Minute. */
export const MAX_PER_MINUTE = 3;
const MAX_ACTIONS = 20;

const DAY_NAMES = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const pad = (n: number) => String(n).padStart(2, '0');
export const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** ISO-Wochentag 1 = Montag … 7 = Sonntag (Ortszeit). */
export const isoDay = (d: Date) => ((d.getDay() + 6) % 7) + 1;

/** Vergleich eines Zustandswerts. */
export function compare(actual: unknown, op: Op, value: Value): boolean {
  if (actual === undefined || actual === null) return false;
  if (op === '=') return typeof value === 'number' ? Number(actual) === value : String(actual) === String(value);
  const a = Number(actual), v = Number(value);
  if (!Number.isFinite(a) || !Number.isFinite(v)) return false;
  return op === '>' ? a > v : a < v;
}
/** Uhrzeit liegt im Fenster (auch über Mitternacht, z. B. 22:00–06:00). */
export function inWindow(t: string, from: string, to: string): boolean {
  return from <= to ? t >= from && t < to : t >= from || t < to;
}

const KEY_LABEL: Record<string, string> = { on: 'an', open: 'offen', locked: 'verriegelt', temperature: 'Temperatur', humidity: 'Luftfeuchte', current: 'Ist-Temperatur', status: 'Status', power: 'Leistung', battery: 'Akku', mode: 'Modus', setpoint: 'Soll' };
const fmtVal = (v: Value) => (v === true ? 'ja' : v === false ? 'nein' : typeof v === 'number' ? String(v).replace('.', ',') : v);
export function commandLabel(c: Command): string {
  return c.value == null ? c.name : `${c.name} ${String(c.value).split('|')[0]}`;
}

export class Automations {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore, private readonly devices: Devices) {}

  // ---------- Beschreibung ----------
  async describeTrigger(t: Trigger): Promise<string> {
    if (t.type === 'manuell') return 'nur von Hand';
    if (t.type === 'anwesenheit') return t.status === 'abwesend' ? 'beim Verlassen der Wohnung' : 'beim Erreichen der Wohnung';
    if (t.type === 'zeit') return `${t.time} Uhr, ${t.days.length === 7 ? 'täglich' : t.days.map((d) => DAY_NAMES[d]).join(', ')}`;
    const d = await this.devices.device(t.deviceId).catch(() => null);
    return `wenn ${d?.name ?? 'Gerät fehlt'}: ${KEY_LABEL[t.key] ?? t.key} ${t.op === '=' ? 'ist' : t.op} ${fmtVal(t.value)}`;
  }

  // ---------- Prüfung ----------
  private async expand(actions: Action[], seen = new Set<string>()): Promise<{ device: Device; cmd: Command }[]> {
    const out: { device: Device; cmd: Command }[] = [];
    for (const a of actions) {
      if ('sceneId' in a) {
        if (seen.has(a.sceneId)) throw new AutomationError('Szene enthält sich selbst');
        const sc = await this.scene(a.sceneId);
        out.push(...(await this.expand(sc.actions, new Set([...seen, a.sceneId]))));
      } else {
        const device = await this.devices.device(a.deviceId).catch(() => null);
        if (!device) throw new AutomationError('Gerät in einer Aktion nicht gefunden');
        out.push({ device, cmd: a.cmd });
      }
    }
    return out;
  }
  private checkTrigger(t: Trigger) {
    if (t.type === 'zeit') {
      if (!isTime(t.time)) throw new AutomationError('Uhrzeit im Format HH:MM');
      if (!t.days.length || t.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw new AutomationError('Mindestens ein Wochentag');
    } else if (t.type === 'zustand') {
      if (!t.deviceId || !t.key) throw new AutomationError('Gerät und Zustand wählen');
    } else if (t.type === 'anwesenheit') {
      if (t.status !== 'anwesend' && t.status !== 'abwesend') throw new AutomationError('Anwesenheit: anwesend oder abwesend');
    } else if (t.type !== 'manuell') throw new AutomationError('Auslöser unbekannt');
  }
  private async checkConditions(cs: Condition[]) {
    for (const c of cs) {
      if (c.type === 'zeitfenster') { if (!isTime(c.from) || !isTime(c.to) || c.from === c.to) throw new AutomationError('Zeitfenster im Format HH:MM–HH:MM'); }
      else if (c.type === 'zustand') await this.devices.device(c.deviceId).catch(() => { throw new AutomationError('Gerät in einer Bedingung nicht gefunden'); });
      else throw new AutomationError('Bedingung unbekannt');
    }
  }
  /** Regel-Aktionen: höchstens 20, keine Klasse „hoch“. */
  private async checkRuleActions(actions: Action[]) {
    if (!actions.length) throw new AutomationError('Mindestens eine Aktion');
    const flat = await this.expand(actions);
    if (flat.length > MAX_ACTIONS) throw new AutomationError(`Höchstens ${MAX_ACTIONS} Aktionen`);
    const high = flat.find((x) => securityOf(x.device.kind, x.cmd) === 'hoch');
    if (high) throw new AutomationError(`„${high.device.name}: ${commandLabel(high.cmd)}“ hat Sicherheitsklasse „hoch“ und kann nicht automatisiert werden.`);
  }

  // ---------- Szenen ----------
  async scenes(): Promise<Scene[]> {
    const rows = await this.db.query<Omit<Scene, 'actions'> & { actions: string }>('SELECT id, name, actions, notes, version FROM sa_scene WHERE deleted_at IS NULL ORDER BY name');
    return rows.map((r) => ({ ...r, actions: JSON.parse(r.actions) }));
  }
  async scene(id: string): Promise<Scene> {
    const s = (await this.scenes()).find((x) => x.id === id);
    if (!s) throw new AutomationError('Szene nicht gefunden');
    return s;
  }
  async createScene(i: { name: string; actions: Action[]; notes?: string | null }): Promise<string> {
    if (!i.name.trim()) throw new AutomationError('Name fehlt');
    if (!i.actions.length) throw new AutomationError('Mindestens eine Aktion');
    if (i.actions.some((a) => 'sceneId' in a)) throw new AutomationError('Szenen können keine Szenen enthalten');
    const flat = await this.expand(i.actions);
    if (flat.length > MAX_ACTIONS) throw new AutomationError(`Höchstens ${MAX_ACTIONS} Aktionen`);
    return this.store.create('sa_scene', { name: i.name.trim(), actions: JSON.stringify(i.actions), notes: i.notes?.trim() || null });
  }
  async updateScene(id: string, i: { name: string; actions: Action[]; notes?: string | null }, version?: number) {
    await this.scene(id);
    if (!i.name.trim()) throw new AutomationError('Name fehlt');
    if (!i.actions.length) throw new AutomationError('Mindestens eine Aktion');
    if (i.actions.some((a) => 'sceneId' in a)) throw new AutomationError('Szenen können keine Szenen enthalten');
    await this.expand(i.actions);
    // Regeln, die die Szene nutzen, dürfen dadurch keine „hoch“-Aktion bekommen
    for (const r of await this.rules()) if (r.actions.some((a) => 'sceneId' in a && a.sceneId === id)) {
      const flat = await this.expand(i.actions);
      const high = flat.find((x) => securityOf(x.device.kind, x.cmd) === 'hoch');
      if (high) throw new AutomationError(`Regel „${r.name}“ nutzt diese Szene; „${high.device.name}: ${commandLabel(high.cmd)}“ (Klasse hoch) ist dort nicht erlaubt.`);
    }
    await this.store.update('sa_scene', id, { name: i.name.trim(), actions: JSON.stringify(i.actions), notes: i.notes?.trim() || null }, version);
  }
  async deleteScene(id: string) {
    const used = (await this.rules()).find((r) => r.actions.some((a) => 'sceneId' in a && a.sceneId === id));
    if (used) throw new AutomationError(`Szene wird von Regel „${used.name}“ verwendet`);
    await this.store.softDelete('sa_scene', id);
  }
  /** Braucht die Szene eine Bestätigung (enthält Klasse „hoch“)? */
  async sceneNeedsConfirm(id: string): Promise<boolean> {
    return (await this.expand((await this.scene(id)).actions)).some((x) => securityOf(x.device.kind, x.cmd) === 'hoch');
  }
  /** Szene von Hand ausführen (Auslöser Nutzer). „hoch“-Aktionen nur mit confirmed. */
  async runScene(id: string, o: { confirmed?: boolean; now?: Date } = {}): Promise<Run> {
    const sc = await this.scene(id);
    const now = o.now ?? new Date();
    const details: RunDetail[] = [];
    for (const { device, cmd } of await this.expand(sc.actions)) {
      const security = securityOf(device.kind, cmd);
      try { await this.devices.execute(device.id, cmd, { actor: 'nutzer', confirmed: o.confirmed, now }); details.push({ device: device.name, command: commandLabel(cmd), security, result: 'ok' }); }
      catch (e) { details.push({ device: device.name, command: commandLabel(cmd), security, result: 'fehler', message: (e as Error).message }); }
    }
    return this.record({ sceneId: id, at: now, mode: 'ausfuehrung', trigger: 'von Hand', details });
  }

  // ---------- Regeln ----------
  async rules(): Promise<Rule[]> {
    const rows = await this.db.query<Omit<Rule, 'trigger' | 'conditions' | 'actions'> & { trigger: string; conditions: string; actions: string }>(
      'SELECT id, name, enabled, trigger, conditions, actions, last_run_at, notes, version FROM sa_rule WHERE deleted_at IS NULL ORDER BY name');
    return rows.map((r) => ({ ...r, trigger: JSON.parse(r.trigger), conditions: JSON.parse(r.conditions), actions: JSON.parse(r.actions) }));
  }
  async rule(id: string): Promise<Rule> {
    const r = (await this.rules()).find((x) => x.id === id);
    if (!r) throw new AutomationError('Regel nicht gefunden');
    return r;
  }
  /** Neue Regel; immer zunächst inaktiv. */
  async createRule(i: { name: string; trigger: Trigger; conditions?: Condition[]; actions: Action[]; notes?: string | null }): Promise<string> {
    if (!i.name.trim()) throw new AutomationError('Name fehlt');
    this.checkTrigger(i.trigger);
    if (i.trigger.type === 'zustand') await this.devices.device(i.trigger.deviceId).catch(() => { throw new AutomationError('Gerät im Auslöser nicht gefunden'); });
    await this.checkConditions(i.conditions ?? []);
    await this.checkRuleActions(i.actions);
    return this.store.create('sa_rule', { name: i.name.trim(), enabled: 0, trigger: JSON.stringify(i.trigger), conditions: JSON.stringify(i.conditions ?? []), actions: JSON.stringify(i.actions), last_run_at: null, notes: i.notes?.trim() || null });
  }
  /** Änderungen deaktivieren die Regel; danach erneut prüfen und aktivieren. */
  async updateRule(id: string, i: { name: string; trigger: Trigger; conditions?: Condition[]; actions: Action[]; notes?: string | null }, version?: number) {
    await this.rule(id);
    if (!i.name.trim()) throw new AutomationError('Name fehlt');
    this.checkTrigger(i.trigger);
    await this.checkConditions(i.conditions ?? []);
    await this.checkRuleActions(i.actions);
    await this.store.update('sa_rule', id, { name: i.name.trim(), enabled: 0, trigger: JSON.stringify(i.trigger), conditions: JSON.stringify(i.conditions ?? []), actions: JSON.stringify(i.actions), notes: i.notes?.trim() || null }, version);
  }
  async deleteRule(id: string) { await this.rule(id); await this.store.softDelete('sa_rule', id); }

  /**
   * Warnungen für eine Regel zusammen mit allen aktiven Regeln:
   * Konflikt = überlappende Auslöser und gegensätzliche Befehle an dasselbe Gerät;
   * Schleife = Regeln lösen sich über Gerätezustände gegenseitig aus.
   */
  async warnings(id: string): Promise<Warning[]> {
    const all = await this.rules();
    const me = all.find((r) => r.id === id);
    if (!me) throw new AutomationError('Regel nicht gefunden');
    const active = all.filter((r) => r.enabled && r.id !== id);
    const out: Warning[] = [];
    const flatOf = new Map<string, { device: Device; cmd: Command }[]>();
    for (const r of [me, ...active]) flatOf.set(r.id, await this.expand(r.actions).catch(() => []));
    const overlap = (a: Trigger, b: Trigger) =>
      (a.type === 'zeit' && b.type === 'zeit' && a.time === b.time && a.days.some((d) => b.days.includes(d))) ||
      (a.type === 'zustand' && b.type === 'zustand' && a.deviceId === b.deviceId && a.key === b.key) ||
      (a.type === 'anwesenheit' && b.type === 'anwesenheit' && a.status === b.status);
    // auch innerhalb der Regel selbst
    const contra = (x: Command, y: Command) => x.name !== y.name || String(x.value ?? '') !== String(y.value ?? '');
    const mine = flatOf.get(me.id) ?? [];
    mine.forEach((x, i) => mine.slice(i + 1).forEach((y) => {
      if (x.device.id === y.device.id && contra(x.cmd, y.cmd)) out.push({ kind: 'konflikt', text: `${x.device.name}: „${commandLabel(x.cmd)}“ und „${commandLabel(y.cmd)}“ in derselben Regel` });
    }));
    for (const o of active) {
      if (!overlap(me.trigger, o.trigger)) continue;
      for (const a of mine) for (const b of flatOf.get(o.id) ?? [])
        if (a.device.id === b.device.id && contra(a.cmd, b.cmd)) out.push({ kind: 'konflikt', text: `„${o.name}“ schaltet ${a.device.name} zur gleichen Zeit auf „${commandLabel(b.cmd)}“` });
    }
    // Schleifen: Kante R → S, wenn R ein Gerät steuert, auf dessen Zustand S reagiert
    const graph = [me, ...active];
    const edges = new Map<string, string[]>();
    for (const r of graph) {
      const devs = new Set((flatOf.get(r.id) ?? []).map((x) => x.device.id));
      edges.set(r.id, graph.filter((s) => s.trigger.type === 'zustand' && devs.has(s.trigger.deviceId)).map((s) => s.id));
    }
    const name = (rid: string) => graph.find((r) => r.id === rid)?.name ?? '?';
    const path: string[] = [];
    const visit = (rid: string): string[] | null => {
      if (path.includes(rid)) return rid === me.id ? [...path, rid] : null;
      path.push(rid);
      for (const n of edges.get(rid) ?? []) { const c = visit(n); if (c) return c; }
      path.pop();
      return null;
    };
    const cycle = visit(me.id);
    if (cycle) out.push({ kind: 'schleife', text: `Mögliche Schleife: ${cycle.map(name).join(' → ')}` });
    return out;
  }
  /** Aktivieren: bei Warnungen nur mit acceptWarnings. */
  async setEnabled(id: string, enabled: boolean, o: { acceptWarnings?: boolean } = {}): Promise<Warning[]> {
    const r = await this.rule(id);
    if (enabled) {
      await this.checkRuleActions(r.actions);
      const w = await this.warnings(id);
      if (w.length && !o.acceptWarnings) return w;
    }
    await this.store.update('sa_rule', id, { enabled: enabled ? 1 : 0 }, r.version);
    return [];
  }

  // ---------- Ausführung ----------
  private async conditionsMet(cs: Condition[], now: Date): Promise<{ ok: boolean; why?: string }> {
    for (const c of cs) {
      if (c.type === 'zeitfenster' && !inWindow(hhmm(now), c.from, c.to)) return { ok: false, why: `außerhalb ${c.from}–${c.to}` };
      if (c.type === 'zustand') {
        const d = await this.devices.device(c.deviceId).catch(() => null);
        if (!d || !d.available) return { ok: false, why: `${d?.name ?? 'Gerät'} nicht erreichbar` };
        if (!compare(d.state[c.key], c.op, c.value)) return { ok: false, why: `${d.name}: ${KEY_LABEL[c.key] ?? c.key} nicht ${c.op === '=' ? '' : c.op + ' '}${fmtVal(c.value)}` };
      }
    }
    return { ok: true };
  }
  private async record(r: { ruleId?: string; sceneId?: string; at: Date; mode: Run['mode']; trigger: string; details: RunDetail[]; result?: Run['result'] }): Promise<Run> {
    const bad = r.details.filter((d) => d.result === 'fehler' || d.result === 'abgelehnt').length;
    const result = r.result ?? (r.details.length === 0 ? 'uebersprungen' : bad === 0 ? 'ok' : bad === r.details.length ? 'fehler' : 'teilweise');
    const id = await this.store.create('sa_run', { rule_id: r.ruleId ?? null, scene_id: r.sceneId ?? null, at: r.at.toISOString(), mode: r.mode, trigger: r.trigger, result, details: JSON.stringify(r.details) });
    return { id, rule_id: r.ruleId ?? null, scene_id: r.sceneId ?? null, at: r.at.toISOString(), mode: r.mode, trigger: r.trigger, result, details: r.details };
  }
  async history(o: { ruleId?: string; sceneId?: string; limit?: number } = {}): Promise<Run[]> {
    const where = o.ruleId ? 'AND rule_id = ?' : o.sceneId ? 'AND scene_id = ?' : '';
    const rows = await this.db.query<Omit<Run, 'details'> & { details: string }>(
      `SELECT id, rule_id, scene_id, at, mode, trigger, result, details FROM sa_run WHERE deleted_at IS NULL ${where} ORDER BY at DESC, created_at DESC LIMIT ?`,
      [...(o.ruleId ? [o.ruleId] : o.sceneId ? [o.sceneId] : []), o.limit ?? 30]);
    return rows.map((r) => ({ ...r, details: JSON.parse(r.details) }));
  }

  /**
   * Regel ausführen (oder Trockenlauf). Schleifenschutz: Kettenlänge ≥ MAX_DEPTH oder mehr als MAX_PER_MINUTE
   * Ausführungen in 60 s → abgelehnt. Aktionen laufen mit Auslöser „automatisierung“ (Klasse „hoch“ wird dort abgelehnt).
   */
  async runRule(id: string, o: { now?: Date; depth?: number; trigger?: string; dryRun?: boolean; skipConditions?: boolean } = {}): Promise<Run> {
    const r = await this.rule(id);
    const now = o.now ?? new Date();
    const depth = o.depth ?? 0;
    const trigger = o.trigger ?? 'von Hand';
    const mode = o.dryRun ? 'trockenlauf' : 'ausfuehrung';
    if (!o.dryRun) {
      if (depth >= MAX_DEPTH) return this.record({ ruleId: id, at: now, mode, trigger, result: 'abgelehnt', details: [{ device: '–', command: 'Schleifenschutz', security: 'niedrig', result: 'abgelehnt', message: `Kette aus ${depth} Regeln abgebrochen` }] });
      const since = new Date(now.getTime() - 60_000).toISOString();
      const n = (await this.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM sa_run WHERE rule_id = ? AND mode = 'ausfuehrung' AND result <> 'abgelehnt' AND at > ? AND deleted_at IS NULL", [id, since]))[0]?.n ?? 0;
      if (n >= MAX_PER_MINUTE) {
        return this.record({ ruleId: id, at: now, mode, trigger, result: 'abgelehnt', details: [{ device: '–', command: 'Schleifenschutz', security: 'niedrig', result: 'abgelehnt', message: `mehr als ${MAX_PER_MINUTE} Auslösungen pro Minute` }] });
      }
    }
    if (!o.skipConditions) {
      const c = await this.conditionsMet(r.conditions, now);
      if (!c.ok) return this.record({ ruleId: id, at: now, mode, trigger, result: 'uebersprungen', details: [{ device: '–', command: 'Bedingung', security: 'niedrig', result: 'abgelehnt', message: c.why }] });
    }
    const details: RunDetail[] = [];
    let flat: { device: Device; cmd: Command }[];
    try { flat = await this.expand(r.actions); } catch (e) { return this.record({ ruleId: id, at: now, mode, trigger, result: 'fehler', details: [{ device: '–', command: '–', security: 'niedrig', result: 'fehler', message: (e as Error).message }] }); }
    for (const { device, cmd } of flat) {
      const security = securityOf(device.kind, cmd);
      if (o.dryRun) {
        const why = security === 'hoch' ? 'Klasse „hoch“ – nie automatisch' : !device.available ? 'nicht erreichbar' : undefined;
        details.push({ device: device.name, command: commandLabel(cmd), security, result: why ? 'abgelehnt' : 'geplant', message: why });
        continue;
      }
      try { await this.devices.execute(device.id, cmd, { actor: 'automatisierung', now, depth: depth + 1 }); details.push({ device: device.name, command: commandLabel(cmd), security, result: 'ok' }); }
      catch (e) { details.push({ device: device.name, command: commandLabel(cmd), security, result: 'fehler', message: (e as Error).message }); }
    }
    if (!o.dryRun) await this.db.run('UPDATE sa_rule SET last_run_at = ? WHERE id = ?', [now.toISOString(), id]);
    return this.record({ ruleId: id, at: now, mode, trigger, details });
  }

  /** Zeitgesteuerte Regeln dieser Minute (einmal je Minute). */
  async onTime(now: Date): Promise<Run[]> {
    const t = hhmm(now), day = isoDay(now);
    const minuteStart = new Date(now); minuteStart.setSeconds(0, 0);
    const out: Run[] = [];
    for (const r of await this.rules()) {
      if (!r.enabled || r.trigger.type !== 'zeit' || r.trigger.time !== t || !r.trigger.days.includes(day)) continue;
      if (r.last_run_at && new Date(r.last_run_at) >= minuteStart) continue;
      out.push(await this.runRule(r.id, { now, trigger: `${t} Uhr` }));
    }
    return out;
  }

  /** Reaktion auf eine Zustandsänderung: nur beim Übergang „Bedingung nicht erfüllt → erfüllt“. */
  async onDeviceState(e: DeviceStateEvent): Promise<Run[]> {
    const out: Run[] = [];
    for (const r of await this.rules()) {
      const t = r.trigger;
      if (!r.enabled || t.type !== 'zustand' || t.deviceId !== e.deviceId) continue;
      if (!compare(e.next[t.key], t.op, t.value) || compare(e.prev[t.key], t.op, t.value)) continue;
      out.push(await this.runRule(r.id, { now: new Date(e.at), depth: e.depth, trigger: await this.describeTrigger(t) }));
    }
    return out;
  }

  /** Anwesenheitswechsel (11.7): Regeln „beim Verlassen/Erreichen“ ausführen. */
  async onPresence(status: 'anwesend' | 'abwesend', now = new Date()): Promise<Run[]> {
    const out: Run[] = [];
    for (const r of await this.rules()) {
      if (!r.enabled || r.trigger.type !== 'anwesenheit' || r.trigger.status !== status) continue;
      out.push(await this.runRule(r.id, { now, trigger: await this.describeTrigger(r.trigger) }));
    }
    return out;
  }
}
