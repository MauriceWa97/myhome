import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import type { DomainEvents } from '../../core/events';
import { mapEntity, toService, type HaServiceCall, type HaState } from './homeassistant';

/**
 * Smart Home (Modul 23): einheitliches Gerätemodell mit Fähigkeiten (SMART-HOME-KONZEPT §2) und Sicherheitsklassen
 * (SICHERHEITSKONZEPT §9). Befehle laufen über einen Adapter; in 8.1 gibt es nur den Simulator (nur im
 * Simulationsraum). Jeder Befehl wird mit Ergebnis protokolliert. Klasse „hoch“ braucht eine erneute Bestätigung
 * (Face ID oder Passphrase) und wird nie von Automatisierungen ausgeführt.
 */

export class DeviceError extends Error {}

export type Capability = 'switch' | 'dimmer' | 'thermostat' | 'sensor.temperature' | 'sensor.humidity' | 'contact' | 'power_meter' | 'vacuum' | 'appliance_state' | 'lock' | 'valve' | 'energy_meter' | 'alarm.smoke' | 'alarm.water' | 'motion' | 'cover';
export type Security = 'niedrig' | 'mittel' | 'hoch';
export type Kind = 'licht' | 'steckdose' | 'thermostat' | 'fenster' | 'sensor' | 'saugroboter' | 'waschmaschine' | 'schloss' | 'ventil' | 'zaehler' | 'rauchmelder' | 'wassermelder' | 'bewegungsmelder' | 'geschirrspueler' | 'rollladen';
export type Actor = 'nutzer' | 'automatisierung' | 'simulator' | 'gerät';
export type State = Record<string, string | number | boolean | null>;
export interface Command { name: string; value?: string | number | null }

export const KINDS: Record<Kind, { label: string; capabilities: Capability[]; initial: State }> = {
  licht: { label: 'Licht', capabilities: ['switch', 'dimmer'], initial: { on: false, brightness: 100 } },
  steckdose: { label: 'Steckdose', capabilities: ['switch', 'power_meter'], initial: { on: false, power: 0, load: 60 } },
  thermostat: { label: 'Heizkörperthermostat', capabilities: ['thermostat', 'sensor.temperature'], initial: { mode: 'heizen', setpoint: 21, current: 19.5, battery: 90 } },
  fenster: { label: 'Fensterkontakt', capabilities: ['contact'], initial: { open: false, battery: 95 } },
  sensor: { label: 'Temperatur-/Feuchtesensor', capabilities: ['sensor.temperature', 'sensor.humidity'], initial: { temperature: 20.5, humidity: 50, battery: 90 } },
  saugroboter: { label: 'Saugroboter', capabilities: ['vacuum'], initial: { status: 'angedockt', battery: 100, progress: 0 } },
  waschmaschine: { label: 'Waschmaschine', capabilities: ['appliance_state', 'power_meter'], initial: { status: 'aus', program: null, remaining: 0, power: 0 } },
  schloss: { label: 'Türschloss', capabilities: ['lock'], initial: { locked: true, battery: 80 } },
  ventil: { label: 'Wasserventil', capabilities: ['valve'], initial: { open: true } },
  zaehler: { label: 'Zähler-Messgerät', capabilities: ['energy_meter'], initial: { value: 12000, unit: 'kWh', rate: 0.3 } },
  rauchmelder: { label: 'Rauchmelder', capabilities: ['alarm.smoke'], initial: { alarm: false, battery: 95 } },
  wassermelder: { label: 'Wassermelder', capabilities: ['alarm.water'], initial: { alarm: false, battery: 95 } },
  bewegungsmelder: { label: 'Bewegungsmelder', capabilities: ['motion'], initial: { motion: false, battery: 90 } },
  geschirrspueler: { label: 'Geschirrspüler', capabilities: ['appliance_state', 'power_meter'], initial: { status: 'aus', program: null, remaining: 0, power: 0 } },
  rollladen: { label: 'Rollladen', capabilities: ['cover'], initial: { position: 100 } },
};
/** Nur lesende Geräte (keine Befehle). Melder dürfen nie aus der App „abgeschaltet“ werden. */
export const READ_ONLY_KINDS: Kind[] = ['fenster', 'sensor', 'zaehler', 'rauchmelder', 'wassermelder', 'bewegungsmelder'];
/** Gerätearten, die mit einem simulierten Auslöser geprüft werden können. */
export const TRIGGERABLE: Partial<Record<Kind, { key: 'alarm' | 'motion' | 'open'; on: string; off: string }>> = {
  rauchmelder: { key: 'alarm', on: 'Rauchalarm auslösen', off: 'Alarm beenden' },
  wassermelder: { key: 'alarm', on: 'Wasseralarm auslösen', off: 'Alarm beenden' },
  bewegungsmelder: { key: 'motion', on: 'Bewegung melden', off: 'Keine Bewegung' },
  fenster: { key: 'open', on: 'Fenster öffnen', off: 'Fenster schließen' },
};
export const SECURITY_LABEL: Record<Security, string> = { niedrig: 'niedrig', mittel: 'mittel', hoch: 'hoch – Bestätigung nötig' };

/** Sicherheitsklasse eines Befehls; unbekannte Befehle gelten als „hoch“. */
/** Umrechnungsfaktor Geräte-Einheit → Zähler-Einheit (als Dezimaltext-Teiler), null = nicht umrechenbar. */
export function unitFactor(from: string, to: string): number | null {
  const f = from.trim().toLowerCase().replace('m3', 'm³'), t = to.trim().toLowerCase();
  if (f === t) return 1;
  if (f === 'wh' && t === 'kwh') return 1000;
  if (f === 'mwh' && t === 'kwh') return 1 / 1000;
  if (f === 'l' && t === 'm³') return 1000;
  return null;
}

export function securityOf(kind: Kind, cmd: Command): Security {
  switch (cmd.name) {
    case 'ein': case 'aus': case 'umschalten': return kind === 'licht' ? 'niedrig' : 'mittel';
    case 'helligkeit': return 'niedrig';
    case 'sollwert': return 'mittel';
    case 'modus': return cmd.value === 'aus' ? 'hoch' : 'mittel';
    case 'saugen': case 'zur-station': return 'mittel';
    case 'programm-start': return 'mittel';
    case 'programm-stopp': return 'niedrig';
    case 'position': return 'mittel';
    case 'verriegeln': case 'entriegeln': case 'ventil-auf': case 'ventil-zu': return 'hoch';
    default: return 'hoch';
  }
}
/** Befehle, die ein Gerät anbietet (für die Oberfläche). */
export function commandsFor(kind: Kind, s: State): { cmd: Command; label: string }[] {
  switch (kind) {
    case 'licht': case 'steckdose': return [{ cmd: { name: s.on ? 'aus' : 'ein' }, label: s.on ? 'Ausschalten' : 'Einschalten' }];
    case 'thermostat': return [{ cmd: { name: 'modus', value: s.mode === 'aus' ? 'heizen' : 'aus' }, label: s.mode === 'aus' ? 'Heizen' : 'Heizung aus' }, { cmd: { name: 'modus', value: 'eco' }, label: 'Eco' }];
    case 'saugroboter': return s.status === 'saugt' ? [{ cmd: { name: 'zur-station' }, label: 'Zur Station' }] : [{ cmd: { name: 'saugen' }, label: 'Saugen starten' }];
    case 'waschmaschine': return s.status === 'laeuft' ? [{ cmd: { name: 'programm-stopp' }, label: 'Stoppen' }] : [{ cmd: { name: 'programm-start', value: 'Buntwäsche 40 °C|120' }, label: 'Buntwäsche starten' }];
    case 'schloss': return [{ cmd: { name: s.locked ? 'entriegeln' : 'verriegeln' }, label: s.locked ? 'Entriegeln' : 'Verriegeln' }];
    case 'ventil': return [{ cmd: { name: s.open ? 'ventil-zu' : 'ventil-auf' }, label: s.open ? 'Wasser absperren' : 'Wasser öffnen' }];
    case 'geschirrspueler': return s.status === 'laeuft' ? [{ cmd: { name: 'programm-stopp' }, label: 'Stoppen' }] : [{ cmd: { name: 'programm-start', value: 'Eco 50 °C|180' }, label: 'Eco starten' }];
    case 'rollladen': return [{ cmd: { name: 'position', value: 100 }, label: 'Öffnen' }, { cmd: { name: 'position', value: 0 }, label: 'Schließen' }];
    default: return [];
  }
}
/** Alle Befehle einer Geräteart (für Szenen und Regeln), unabhängig vom aktuellen Zustand. */
export function allCommands(kind: Kind): { cmd: Command; label: string }[] {
  switch (kind) {
    case 'licht': return [{ cmd: { name: 'ein' }, label: 'Einschalten' }, { cmd: { name: 'aus' }, label: 'Ausschalten' }, { cmd: { name: 'helligkeit', value: 30 }, label: 'Helligkeit 30 %' }, { cmd: { name: 'helligkeit', value: 100 }, label: 'Helligkeit 100 %' }];
    case 'steckdose': return [{ cmd: { name: 'ein' }, label: 'Einschalten' }, { cmd: { name: 'aus' }, label: 'Ausschalten' }];
    case 'thermostat': return [{ cmd: { name: 'modus', value: 'heizen' }, label: 'Heizen' }, { cmd: { name: 'modus', value: 'eco' }, label: 'Eco' }, { cmd: { name: 'sollwert', value: 18 }, label: 'Soll 18 °C' }, { cmd: { name: 'sollwert', value: 21 }, label: 'Soll 21 °C' }, { cmd: { name: 'modus', value: 'aus' }, label: 'Heizung aus' }];
    case 'saugroboter': return [{ cmd: { name: 'saugen' }, label: 'Saugen starten' }, { cmd: { name: 'zur-station' }, label: 'Zur Station' }];
    case 'waschmaschine': return [{ cmd: { name: 'programm-stopp' }, label: 'Stoppen' }];
    case 'schloss': return [{ cmd: { name: 'verriegeln' }, label: 'Verriegeln' }, { cmd: { name: 'entriegeln' }, label: 'Entriegeln' }];
    case 'ventil': return [{ cmd: { name: 'ventil-auf' }, label: 'Wasser öffnen' }, { cmd: { name: 'ventil-zu' }, label: 'Wasser absperren' }];
    case 'geschirrspueler': return [{ cmd: { name: 'programm-stopp' }, label: 'Stoppen' }];
    case 'rollladen': return [{ cmd: { name: 'position', value: 100 }, label: 'Öffnen' }, { cmd: { name: 'position', value: 50 }, label: 'Halb' }, { cmd: { name: 'position', value: 0 }, label: 'Schließen' }];
    default: return [];
  }
}
/** Zustandsgrößen, auf die eine Regel reagieren kann. */
export const TRIGGER_KEYS: Record<Kind, { key: string; label: string; type: 'bool' | 'number' | 'text'; options?: [string, string][] }[]> = {
  licht: [{ key: 'on', label: 'eingeschaltet', type: 'bool' }],
  steckdose: [{ key: 'on', label: 'eingeschaltet', type: 'bool' }, { key: 'power', label: 'Leistung (W)', type: 'number' }],
  thermostat: [{ key: 'current', label: 'Ist-Temperatur (°C)', type: 'number' }],
  fenster: [{ key: 'open', label: 'offen', type: 'bool' }],
  sensor: [{ key: 'temperature', label: 'Temperatur (°C)', type: 'number' }, { key: 'humidity', label: 'Luftfeuchte (%)', type: 'number' }],
  saugroboter: [{ key: 'status', label: 'Status', type: 'text', options: [['saugt', 'saugt'], ['angedockt', 'angedockt'], ['fehler', 'Fehler']] }],
  waschmaschine: [{ key: 'status', label: 'Status', type: 'text', options: [['laeuft', 'läuft'], ['fertig', 'fertig']] }],
  schloss: [{ key: 'locked', label: 'verriegelt', type: 'bool' }],
  ventil: [{ key: 'open', label: 'offen', type: 'bool' }],
  zaehler: [{ key: 'value', label: 'Zählerstand', type: 'number' }],
  rauchmelder: [{ key: 'alarm', label: 'Alarm', type: 'bool' }],
  wassermelder: [{ key: 'alarm', label: 'Alarm', type: 'bool' }],
  bewegungsmelder: [{ key: 'motion', label: 'Bewegung', type: 'bool' }],
  geschirrspueler: [{ key: 'status', label: 'Status', type: 'text', options: [['laeuft', 'läuft'], ['fertig', 'fertig']] }],
  rollladen: [{ key: 'position', label: 'Position (%)', type: 'number' }],
};
/** Kurzbeschreibung des Zustands. */
export function stateText(kind: Kind, s: State): string {
  const t = (v: unknown) => `${String(v).replace('.', ',')} °C`;
  switch (kind) {
    case 'licht': return s.on ? `an, ${s.brightness} %` : 'aus';
    case 'steckdose': return s.on ? `an, ${s.power} W` : 'aus';
    case 'thermostat': return `${s.mode === 'aus' ? 'aus' : s.mode === 'eco' ? 'Eco' : 'heizt'} · Ist ${t(s.current)} · Soll ${t(s.setpoint)}`;
    case 'fenster': return s.open ? 'offen' : 'geschlossen';
    case 'sensor': return [s.temperature != null ? t(s.temperature) : null, s.humidity != null ? `${s.humidity} %` : null].filter(Boolean).join(' · ') || 'kein Wert';
    case 'saugroboter': return `${s.status === 'saugt' ? `saugt (${s.progress} %)` : s.status === 'kehrt-zurueck' ? 'kehrt zurück' : s.status === 'fehler' ? 'Fehler' : 'angedockt'} · Akku ${s.battery} %`;
    case 'waschmaschine': return s.status === 'laeuft' ? `${s.program}: noch ${s.remaining} Min.` : s.status === 'fertig' ? 'fertig, bitte ausräumen' : 'aus';
    case 'schloss': return s.locked ? 'verriegelt' : 'entriegelt';
    case 'ventil': return s.open ? 'offen' : 'abgesperrt';
    case 'zaehler': return `${String(s.value).replace('.', ',')} ${s.unit}`;
    case 'rauchmelder': return s.alarm ? 'ALARM: Rauch erkannt' : 'kein Alarm';
    case 'wassermelder': return s.alarm ? 'ALARM: Wasser erkannt' : 'trocken';
    case 'bewegungsmelder': return s.motion ? 'Bewegung' : 'keine Bewegung';
    case 'geschirrspueler': return s.status === 'laeuft' ? `${s.program}: noch ${s.remaining} Min.` : s.status === 'fertig' ? 'fertig, bitte ausräumen' : 'aus';
    case 'rollladen': return s.position === 100 ? 'offen' : s.position === 0 ? 'geschlossen' : `${s.position} % offen`;
  }
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Simulator: Befehl auf den Zustand anwenden. */
export function simulateCommand(kind: Kind, s: State, cmd: Command): State {
  const n = { ...s };
  const need = (ok: boolean) => { if (!ok) throw new DeviceError('Dieses Gerät kann das nicht'); };
  switch (cmd.name) {
    case 'ein': case 'aus': case 'umschalten':
      need(kind === 'licht' || kind === 'steckdose');
      n.on = cmd.name === 'umschalten' ? !s.on : cmd.name === 'ein';
      if (kind === 'steckdose') n.power = n.on ? Number(s.load) : 0;
      return n;
    case 'helligkeit': {
      need(kind === 'licht');
      const v = Number(cmd.value);
      if (!Number.isInteger(v) || v < 1 || v > 100) throw new DeviceError('Helligkeit bitte 1 bis 100 %');
      return { ...n, brightness: v, on: true };
    }
    case 'sollwert': {
      need(kind === 'thermostat');
      const v = Number(cmd.value);
      if (!Number.isFinite(v) || v < 5 || v > 30) throw new DeviceError('Solltemperatur bitte 5 bis 30 °C');
      return { ...n, setpoint: round1(v), mode: s.mode === 'aus' ? 'heizen' : (s.mode ?? 'heizen') };
    }
    case 'modus':
      need(kind === 'thermostat' && ['heizen', 'eco', 'aus'].includes(String(cmd.value)));
      return { ...n, mode: String(cmd.value) };
    case 'saugen':
      need(kind === 'saugroboter');
      if (Number(s.battery) < 20) throw new DeviceError('Akku zu leer zum Saugen');
      return { ...n, status: 'saugt', progress: 0 };
    case 'zur-station': need(kind === 'saugroboter'); return { ...n, status: 'kehrt-zurueck' };
    case 'programm-start': {
      need(kind === 'waschmaschine' || kind === 'geschirrspueler');
      if (s.status === 'laeuft') throw new DeviceError('Es läuft schon ein Programm');
      const [program, minutes] = String(cmd.value ?? 'Programm|60').split('|');
      return { ...n, status: 'laeuft', program: program ?? 'Programm', remaining: Number(minutes) || 60, power: 2000 };
    }
    case 'position': {
      need(kind === 'rollladen');
      const v = Number(cmd.value);
      if (!Number.isInteger(v) || v < 0 || v > 100) throw new DeviceError('Position bitte 0 bis 100 %');
      return { ...n, position: v };
    }
    case 'programm-stopp': need(kind === 'waschmaschine' || kind === 'geschirrspueler'); return { ...n, status: 'aus', remaining: 0, power: 0, program: null };
    case 'verriegeln': case 'entriegeln': need(kind === 'schloss'); return { ...n, locked: cmd.name === 'verriegeln' };
    case 'ventil-auf': case 'ventil-zu': need(kind === 'ventil'); return { ...n, open: cmd.name === 'ventil-auf' };
    default: throw new DeviceError('Unbekannter Befehl');
  }
}

/** Simulator: Zeit vergehen lassen. Liefert neuen Zustand und Ereignisse (z. B. „Waschgang fertig“). */
export function simulateTime(kind: Kind, s: State, minutes: number, rnd: () => number = Math.random): { state: State; events: string[] } {
  const n = { ...s };
  const events: string[] = [];
  const drain = (perHour: number) => { if (typeof n.battery === 'number') n.battery = Math.max(0, Math.round((n.battery - (perHour * minutes) / 60) * 100) / 100); };
  switch (kind) {
    case 'thermostat': {
      const target = s.mode === 'aus' ? 15 : s.mode === 'eco' ? Number(s.setpoint) - 3 : Number(s.setpoint);
      n.current = round1(Number(s.current) + (target - Number(s.current)) * (1 - Math.exp(-minutes / 45)) + (rnd() - 0.5) * 0.1);
      drain(0.02);
      break;
    }
    case 'sensor':
      n.temperature = round1(Number(s.temperature) + (rnd() - 0.5) * 0.2 * Math.min(1, minutes / 30));
      n.humidity = Math.max(25, Math.min(95, Math.round(Number(s.humidity) + (rnd() - 0.5) * 2 * Math.min(1, minutes / 30))));
      drain(0.01);
      break;
    case 'steckdose':
      if (s.on) n.power = Math.max(0, Math.round(Number(s.load) * (0.95 + rnd() * 0.1)));
      break;
    case 'saugroboter':
      if (s.status === 'saugt') {
        n.progress = Math.min(100, Math.round(Number(s.progress) + (minutes / 60) * 100));
        n.battery = Math.max(0, Math.round(Number(s.battery) - minutes * 1.2));
        if (Number(n.battery) < 15) { n.status = 'kehrt-zurueck'; events.push('Akku schwach, kehrt zur Station zurück'); }
        else if (n.progress === 100) { n.status = 'kehrt-zurueck'; events.push('Reinigung abgeschlossen'); }
      } else if (s.status === 'kehrt-zurueck') {
        n.status = 'angedockt'; events.push('An der Station angedockt');
      } else if (s.status === 'angedockt') {
        n.battery = Math.min(100, Math.round(Number(s.battery) + minutes * 1.5));
      }
      break;
    case 'waschmaschine': case 'geschirrspueler':
      if (s.status === 'laeuft') {
        n.remaining = Math.max(0, Number(s.remaining) - minutes);
        n.power = Number(n.remaining) > 0 ? (Number(s.remaining) > 100 ? 2000 : 180) : 0;
        if (n.remaining === 0) { n.status = 'fertig'; events.push(`${s.program} fertig`); }
      }
      break;
    case 'zaehler':
      // Grundlast je Stunde (rate) mit Schwankung; drei Nachkommastellen
      n.value = Math.round((Number(s.value) + Number(s.rate ?? 0.3) * (minutes / 60) * (0.7 + rnd() * 0.6)) * 1000) / 1000;
      break;
    default:
      drain(0.005);
  }
  return { state: n, events };
}

export interface Device {
  id: string; name: string; kind: Kind; room_id: string | null; item_id: string | null; adapter: 'simulator' | 'homeassistant'; external_id: string | null;
  capabilities: Capability[]; state: State; available: number; last_seen: string | null; notes: string | null; version: number; roomName: string | null;
  meter_id: string | null; record_climate: number;
}
export type DeviceHealth = 'ok' | 'nicht-erreichbar' | 'veraltet' | 'batterie' | 'fehler';
export interface DeviceDiagnosis {
  id: string; name: string; kind: Kind; adapter: Device['adapter']; roomName: string | null;
  health: DeviceHealth; lastSeen: string | null; ageMinutes: number | null; battery: number | null; errors24h: number; lastError: string | null;
}
export const HEALTH_LABEL: Record<DeviceHealth, string> = { ok: 'in Ordnung', 'nicht-erreichbar': 'nicht erreichbar', veraltet: 'meldet sich nicht', batterie: 'Batterie schwach', fehler: 'Fehler in den letzten 24 h' };

/** Reine Bewertung eines Geräts (für Tests getrennt). Reihenfolge: nicht erreichbar > veraltet > Batterie > Fehler. */
export function diagnose(d: Device, err: { n: number; msg: string | null } | null, now: Date, staleHours = 24): DeviceDiagnosis {
  const age = d.last_seen ? Math.max(0, Math.round((now.getTime() - Date.parse(d.last_seen)) / 60000)) : null;
  const battery = typeof d.state.battery === 'number' ? (d.state.battery as number) : null;
  // Nur Geräte, die von selbst melden (Home Assistant), können „veraltet“ sein; Simulator-Geräte melden nur im Zeitraffer.
  const stale = d.adapter === 'homeassistant' && (age === null || age > staleHours * 60);
  const health: DeviceHealth = !d.available ? 'nicht-erreichbar' : stale ? 'veraltet' : battery !== null && battery < 20 && d.kind !== 'saugroboter' ? 'batterie' : (err?.n ?? 0) > 0 ? 'fehler' : 'ok';
  return { id: d.id, name: d.name, kind: d.kind, adapter: d.adapter, roomName: d.roomName, health, lastSeen: d.last_seen, ageMinutes: age, battery, errors24h: err?.n ?? 0, lastError: err?.msg ?? null };
}

export interface DeviceEvent { id: string; device_id: string; at: string; kind: 'befehl' | 'ereignis' | 'fehler'; command: string | null; data: string | null; security: Security | null; actor: Actor; result: 'ok' | 'abgelehnt' | 'fehler'; message: string | null }

/** Befehlsweg zu Home Assistant (in 8.2 nur in Tests gesetzt; in der App erst nach Freigabe F-HW-1). */
export interface HaCommandSink { callService(c: HaServiceCall): Promise<void> }

export class Devices {
  private ha: HaCommandSink | null = null;
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore, private readonly events: DomainEvents | null = null) {}

  private emit(d: Device, next: State, actor: Actor, depth: number, at: Date) {
    return this.events?.emit({ type: 'device.state', deviceId: d.id, prev: d.state, next, actor, depth, at: at.toISOString() });
  }

  /** Home-Assistant-Befehlsweg setzen oder entfernen. */
  attachHa(sink: HaCommandSink | null) { this.ha = sink; }

  /**
   * Vollständiger Stand aus Home Assistant: neue Entitäten anlegen, bekannte aktualisieren, verschwundene als
   * nicht erreichbar markieren. Name und Raum bleiben, wenn in MyHome geändert. Gibt Anzahl neu/aktualisiert zurück.
   */
  async applyHaSnapshot(states: HaState[], now = new Date()): Promise<{ created: number; updated: number; missing: number }> {
    const known = new Map((await this.list()).filter((d) => d.adapter === 'homeassistant' && d.external_id).map((d) => [d.external_id as string, d]));
    let created = 0, updated = 0, missing = 0;
    const seen = new Set<string>();
    for (const s of states) {
      const m = mapEntity(s);
      if (!m) continue;
      seen.add(s.entity_id);
      const d = known.get(s.entity_id);
      if (d) { await this.saveState(d.id, m.state, now, m.available); updated++; }
      else {
        await this.store.create('sh_device', {
          name: m.name, kind: m.kind, room_id: null, item_id: null, adapter: 'homeassistant', external_id: s.entity_id,
          capabilities: JSON.stringify(m.capabilities), state: JSON.stringify(m.state), available: m.available ? 1 : 0, last_seen: now.toISOString(), notes: null,
        });
        created++;
      }
    }
    for (const [eid, d] of known) if (!seen.has(eid) && d.available) { await this.saveState(d.id, d.state, now, false); await this.log(d, { kind: 'fehler', actor: 'gerät', result: 'fehler', message: 'In Home Assistant nicht mehr vorhanden' }, now); missing++; }
    return { created, updated, missing };
  }

  /** Einzelne Zustandsänderung aus Home Assistant (state_changed). Unbekannte Entitäten werden ignoriert. */
  async applyHaState(s: HaState, now = new Date()): Promise<boolean> {
    const d = (await this.list()).find((x) => x.adapter === 'homeassistant' && x.external_id === s.entity_id);
    const m = mapEntity(s);
    if (!d || !m) return false;
    await this.saveState(d.id, m.state, now, m.available);
    if (m.available) await this.emit(d, m.state, 'gerät', 0, now);
    if (Boolean(d.available) !== m.available) await this.log(d, { kind: m.available ? 'ereignis' : 'fehler', actor: 'gerät', result: m.available ? 'ok' : 'fehler', message: m.available ? 'Wieder erreichbar' : 'Nicht erreichbar' }, now);
    else if (m.available && ['schloss', 'fenster', 'ventil'].includes(d.kind) && stateText(d.kind, d.state) !== stateText(d.kind, m.state)) await this.log(d, { kind: 'ereignis', actor: 'gerät', result: 'ok', message: stateText(d.kind, m.state) }, now);
    return true;
  }

  private sim() { if (this.store.dataspace !== 'simulation') throw new DeviceError('Simulierte Geräte gibt es nur im Simulationsraum'); }
  private async checkRoom(roomId: string | null | undefined) {
    if (!roomId) return;
    const [r] = await this.db.query('SELECT id FROM room WHERE id = ? AND deleted_at IS NULL', [roomId]);
    if (!r) throw new DeviceError('Raum nicht gefunden');
  }

  async create(i: { name?: string | null; kind: Kind; roomId?: string | null; itemId?: string | null; adapter?: 'simulator'; notes?: string | null }): Promise<string> {
    const k = KINDS[i.kind];
    if (!k) throw new DeviceError('Geräteart unbekannt');
    this.sim();
    await this.checkRoom(i.roomId);
    return this.store.create('sh_device', {
      name: (i.name ?? '').trim() || k.label, kind: i.kind, room_id: i.roomId || null, item_id: i.itemId || null, adapter: 'simulator', external_id: null,
      capabilities: JSON.stringify(k.capabilities), state: JSON.stringify(k.initial), available: 1, last_seen: new Date().toISOString(), notes: (i.notes ?? '').trim() || null,
    });
  }
  async update(id: string, i: { name: string; roomId?: string | null; notes?: string | null }, version?: number) {
    await this.device(id);
    if (!i.name.trim()) throw new DeviceError('Name fehlt');
    await this.checkRoom(i.roomId);
    await this.store.update('sh_device', id, { name: i.name.trim(), room_id: i.roomId || null, notes: (i.notes ?? '').trim() || null }, version);
  }
  async delete(id: string) { await this.device(id); await this.store.softDelete('sh_device', id); }

  /**
   * Messwerte übernehmen: Zähler-Messgerät → Kern-Zähler gleicher Einheit; Sensor/Thermostat mit Raum → Raumklima.
   */
  async setValueTargets(id: string, t: { meterId?: string | null; recordClimate?: boolean }) {
    const d = await this.device(id);
    let meterId: string | null = null;
    if (t.meterId) {
      if (d.kind !== 'zaehler') throw new DeviceError('Nur Zähler-Messgeräte können in einen Zähler schreiben');
      const [m] = await this.db.query<{ unit: string; removed_on: string | null }>('SELECT unit, removed_on FROM meter WHERE id = ? AND deleted_at IS NULL', [t.meterId]);
      if (!m) throw new DeviceError('Zähler nicht gefunden');
      if (m.removed_on) throw new DeviceError('Zähler ist ausgebaut');
      if (!unitFactor(String(d.state.unit ?? ''), m.unit)) throw new DeviceError(`Einheit passt nicht (${String(d.state.unit)} → ${m.unit})`);
      meterId = t.meterId;
    }
    const rec = Boolean(t.recordClimate);
    if (rec && !['sensor', 'thermostat'].includes(d.kind)) throw new DeviceError('Nur Sensoren und Thermostate liefern Raumklima-Werte');
    if (rec && !d.room_id) throw new DeviceError('Bitte zuerst einen Raum zuordnen');
    await this.store.update('sh_device', id, { meter_id: meterId, record_climate: rec ? 1 : 0 }, d.version);
  }
  /** Hinweis ins Geräteprotokoll (z. B. Messwert nicht übernommen). */
  async note(id: string, message: string, result: 'ok' | 'fehler' = 'ok', now = new Date()) {
    const d = await this.device(id);
    await this.log(d, { kind: result === 'ok' ? 'ereignis' : 'fehler', actor: 'gerät', result, message }, now);
  }

  async list(): Promise<Device[]> {
    const rows = await this.db.query<Omit<Device, 'capabilities' | 'state' | 'roomName'> & { capabilities: string; state: string; room_name: string | null }>(
      `SELECT d.*, r.name AS room_name FROM sh_device d LEFT JOIN room r ON r.id = d.room_id AND r.deleted_at IS NULL WHERE d.deleted_at IS NULL ORDER BY r.name IS NULL, r.name, d.name`);
    return rows.map(({ room_name, capabilities, state, ...d }) => ({ ...d, capabilities: JSON.parse(capabilities), state: JSON.parse(state), roomName: room_name }));
  }
  async device(id: string): Promise<Device> {
    const d = (await this.list()).find((x) => x.id === id);
    if (!d) throw new DeviceError('Gerät nicht gefunden');
    return d;
  }
  async history(id: string, limit = 30): Promise<DeviceEvent[]> {
    return this.db.query<DeviceEvent>('SELECT id, device_id, at, kind, command, data, security, actor, result, message FROM sh_event WHERE device_id = ? AND deleted_at IS NULL ORDER BY at DESC, created_at DESC LIMIT ?', [id, limit]);
  }
  private log(d: Device, e: { kind: DeviceEvent['kind']; command?: Command | null; security?: Security | null; actor: Actor; result: DeviceEvent['result']; message?: string | null }, at = new Date()) {
    return this.store.create('sh_event', {
      device_id: d.id, at: at.toISOString(), kind: e.kind, command: e.command?.name ?? null, data: e.command?.value != null ? String(e.command.value) : null,
      security: e.security ?? null, actor: e.actor, result: e.result, message: e.message ?? null,
    });
  }
  /** Direktes Schreiben des Zustands (Telemetrie, ohne Änderungshistorie). */
  private async saveState(id: string, s: State, at: Date, available?: boolean) {
    await this.db.run('UPDATE sh_device SET state = ?, last_seen = ?' + (available === undefined ? '' : ', available = ?') + ' WHERE id = ?',
      available === undefined ? [JSON.stringify(s), at.toISOString(), id] : [JSON.stringify(s), at.toISOString(), available ? 1 : 0, id]);
  }

  /**
   * Befehl ausführen. „hoch“ nur mit confirmed = true (erneute Identitätsprüfung in der Oberfläche) und nie durch
   * Automatisierungen. Abgelehnte und fehlgeschlagene Befehle werden ebenfalls protokolliert.
   */
  async execute(id: string, cmd: Command, o: { actor?: Actor; confirmed?: boolean; now?: Date; depth?: number } = {}): Promise<State> {
    const d = await this.device(id);
    const actor = o.actor ?? 'nutzer';
    const security = securityOf(d.kind, cmd);
    const reject = async (message: string, result: 'abgelehnt' | 'fehler' = 'abgelehnt') => {
      await this.log(d, { kind: 'befehl', command: cmd, security, actor, result, message }, o.now);
      throw new DeviceError(message);
    };
    if (security === 'hoch' && actor === 'automatisierung') await reject('Sicherheitsklasse „hoch“: Automatisierungen dürfen das nicht auslösen.');
    if (security === 'hoch' && !o.confirmed) await reject('Sicherheitsklasse „hoch“: Bitte mit Face ID oder Passphrase bestätigen.');
    if (!d.available) await reject('Gerät nicht erreichbar.', 'fehler');
    if (d.adapter === 'homeassistant') {
      if (!this.ha || !d.external_id) return reject('Home Assistant ist nicht verbunden (Freigabe F-HW-1 fehlt).', 'fehler');
      let call: HaServiceCall;
      try { call = toService(d.kind, d.external_id, cmd); } catch (e) { return reject((e as Error).message); }
      try { await this.ha.callService(call); } catch (e) { return reject(`Home Assistant: ${(e as Error).message}`, 'fehler'); }
      await this.log(d, { kind: 'befehl', command: cmd, security, actor, result: 'ok', message: 'an Home Assistant gesendet' }, o.now);
      return d.state;
    }
    this.sim();
    let next: State;
    try { next = simulateCommand(d.kind, d.state, cmd); } catch (e) { return reject((e as Error).message); }
    await this.saveState(id, next, o.now ?? new Date());
    await this.log(d, { kind: 'befehl', command: cmd, security, actor, result: 'ok', message: stateText(d.kind, next) }, o.now);
    await this.emit(d, next, actor, o.depth ?? 0, o.now ?? new Date());
    return next;
  }

  /** Simulierte Zeit für alle Simulator-Geräte (Zeitraffer). Ereignisse werden protokolliert. */
  async tick(minutes: number, now: Date, rnd?: () => number): Promise<{ deviceId: string; name: string; event: string }[]> {
    this.sim();
    const out: { deviceId: string; name: string; event: string }[] = [];
    for (const d of (await this.list()).filter((x) => x.adapter === 'simulator' && x.available)) {
      const r = simulateTime(d.kind, d.state, minutes, rnd);
      await this.saveState(d.id, r.state, now);
      await this.emit(d, r.state, 'simulator', 0, now);
      for (const e of r.events) { await this.log(d, { kind: 'ereignis', actor: 'simulator', result: 'ok', message: e }, now); out.push({ deviceId: d.id, name: d.name, event: e }); }
    }
    return out;
  }
  /** Simulierter Auslöser (Rauch, Wasser, Bewegung, Fenster) – nur Simulationsraum. Löst Domain-Event und Protokoll aus. */
  async simulateTrigger(id: string, on: boolean, now = new Date()) {
    this.sim();
    const d = await this.device(id);
    const t = TRIGGERABLE[d.kind];
    if (!t) throw new DeviceError('Für dieses Gerät gibt es keinen simulierten Auslöser');
    if (!d.available) throw new DeviceError('Gerät nicht erreichbar.');
    const next = { ...d.state, [t.key]: on };
    await this.saveState(id, next, now);
    await this.log(d, { kind: 'ereignis', actor: 'simulator', result: 'ok', message: stateText(d.kind, next) }, now);
    await this.emit(d, next, 'simulator', 0, now);
    return next;
  }
  /** Diagnose aller Geräte: Erreichbarkeit, letzte Meldung, Batterie, Fehler der letzten 24 Stunden. */
  async diagnostics(now = new Date(), staleHours = 24): Promise<DeviceDiagnosis[]> {
    const since = new Date(now.getTime() - 24 * 3600_000).toISOString();
    const errs = await this.db.query<{ device_id: string; n: number; last: string | null; msg: string | null }>(
      `SELECT device_id, COUNT(*) AS n, MAX(at) AS last, (SELECT message FROM sh_event e2 WHERE e2.device_id = e.device_id AND e2.result = 'fehler' AND e2.deleted_at IS NULL ORDER BY at DESC LIMIT 1) AS msg
       FROM sh_event e WHERE result = 'fehler' AND at >= ? AND deleted_at IS NULL GROUP BY device_id`, [since]);
    const byId = new Map(errs.map((e) => [e.device_id, e]));
    return (await this.list()).map((d) => diagnose(d, byId.get(d.id) ?? null, now, staleHours));
  }
  /** Fehlerfall: Gerät nicht erreichbar / wieder erreichbar (nur Simulator). */
  async setAvailable(id: string, available: boolean, now = new Date()) {
    this.sim();
    const d = await this.device(id);
    await this.saveState(id, d.state, now, available);
    await this.log(d, { kind: available ? 'ereignis' : 'fehler', actor: 'simulator', result: available ? 'ok' : 'fehler', message: available ? 'Wieder erreichbar' : 'Verbindung verloren' }, now);
  }
  /** Beispielgeräte je Raum (Simulationsraum). */
  async seedDemo(): Promise<number> {
    this.sim();
    const rooms = await this.db.query<{ id: string; name: string }>('SELECT id, name FROM room WHERE deleted_at IS NULL ORDER BY name');
    const find = (re: RegExp) => rooms.find((r) => re.test(r.name))?.id ?? null;
    const wohn = find(/wohn/i), bad = find(/bad/i), kueche = find(/küche|kueche/i), schlaf = find(/schlaf/i);
    const plan: [Kind, string, string | null][] = [
      ['licht', 'Deckenlicht', wohn], ['steckdose', 'Stehlampe', wohn], ['thermostat', 'Heizung Wohnzimmer', wohn], ['fenster', 'Fenster Wohnzimmer', wohn],
      ['sensor', 'Klimasensor Bad', bad], ['waschmaschine', 'Waschmaschine', bad], ['saugroboter', 'Saugroboter', wohn],
      ['thermostat', 'Heizung Schlafzimmer', schlaf], ['schloss', 'Wohnungstür', null], ['ventil', 'Wasserventil', kueche], ['zaehler', 'Strom-Messgerät', null],
      ['rauchmelder', 'Rauchmelder Flur', null], ['wassermelder', 'Wassermelder Küche', kueche], ['bewegungsmelder', 'Bewegung Flur', null],
      ['geschirrspueler', 'Geschirrspüler', kueche], ['rollladen', 'Rollladen Schlafzimmer', schlaf],
    ];
    for (const [kind, name, roomId] of plan) await this.create({ kind, name, roomId });
    return plan.length;
  }
}
