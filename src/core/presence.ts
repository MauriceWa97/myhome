import type { KeyValue } from './backup/autoBackup';

/**
 * Anwesenheit (11.7, ADR-049).
 *
 * Eine Web-App kann den Standort nicht im Hintergrund beobachten. Quellen für den Wechsel
 * „zu Hause / unterwegs“ sind daher: manuell, Kurzbefehl (Standort-Automation von iOS, die nur
 * den Status übergibt, keine Koordinaten), später Home Assistant (Companion-App, Zonen) und
 * Simulation. Optional prüft MyHome auf Tipp einmalig den Standort und vergleicht ihn lokal
 * mit der Wohnung – gespeichert wird nur das Ergebnis, nie Koordinaten der Messung.
 */
export type PresenceStatus = 'anwesend' | 'abwesend' | 'unbekannt';
export type PresenceSource = 'manuell' | 'kurzbefehl' | 'standort' | 'homeassistant' | 'nfc' | 'simuliert';
export const SOURCE_LABEL: Record<PresenceSource, string> = { manuell: 'von Hand', kurzbefehl: 'Kurzbefehl', standort: 'Standortprüfung', homeassistant: 'Home Assistant', nfc: 'NFC-Tag', simuliert: 'Simulation' };

export interface PresencePrefs {
  /** Wohnungsstandort für die einmalige Prüfung (gerundet auf ~10 m). */
  home: { lat: number; lon: number } | null;
  radiusM: number;
  /** Automatische Wechsel erst nach dieser Wartezeit wirksam (Schutz vor Flattern). */
  leaveDelayMin: number;
  arriveDelayMin: number;
  /** Mindestabstand zwischen zwei automatischen Wechseln. */
  minSwitchMin: number;
}
export const DEFAULT_PRESENCE: PresencePrefs = { home: null, radiusM: 150, leaveDelayMin: 5, arriveDelayMin: 0, minSwitchMin: 10 };

export interface PresenceState {
  status: PresenceStatus;
  since: string | null;
  source: PresenceSource | null;
  pending: { status: Exclude<PresenceStatus, 'unbekannt'>; source: PresenceSource; at: string; due: string } | null;
}
export interface PresenceLog { at: string; status: PresenceStatus; source: PresenceSource; result: 'uebernommen' | 'wartet' | 'verworfen' | 'unveraendert'; note?: string }

export class PresenceError extends Error {}

const R = 6_371_000;
/** Entfernung in Metern (Haversine). */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Ort → Status mit Hysterese: innerhalb des Radius „anwesend“, außerhalb von Radius + Puffer
 * (mind. 50 m oder die Messgenauigkeit) „abwesend“, dazwischen unverändert (null).
 */
export function classify(pos: { lat: number; lon: number; accuracyM?: number }, prefs: PresencePrefs): Exclude<PresenceStatus, 'unbekannt'> | null {
  if (!prefs.home) throw new PresenceError('Kein Wohnungsstandort hinterlegt');
  if ((pos.accuracyM ?? 0) > 500) return null; // zu ungenau
  const d = distanceM(pos, prefs.home);
  const buffer = Math.max(50, pos.accuracyM ?? 0);
  if (d <= prefs.radiusM) return 'anwesend';
  if (d > prefs.radiusM + buffer) return 'abwesend';
  return null;
}

export function normalizePresencePrefs(raw: unknown): PresencePrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<PresencePrefs>;
  const int = (v: unknown, min: number, max: number, d: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? v as number : d);
  const home = r.home && Number.isFinite(r.home.lat) && Number.isFinite(r.home.lon) && Math.abs(r.home.lat) <= 90 && Math.abs(r.home.lon) <= 180
    ? { lat: Math.round(r.home.lat * 10_000) / 10_000, lon: Math.round(r.home.lon * 10_000) / 10_000 } : null;
  return {
    home,
    radiusM: int(r.radiusM, 50, 2000, DEFAULT_PRESENCE.radiusM),
    leaveDelayMin: int(r.leaveDelayMin, 0, 60, DEFAULT_PRESENCE.leaveDelayMin),
    arriveDelayMin: int(r.arriveDelayMin, 0, 60, DEFAULT_PRESENCE.arriveDelayMin),
    minSwitchMin: int(r.minSwitchMin, 0, 120, DEFAULT_PRESENCE.minSwitchMin),
  };
}

export class Presence {
  constructor(private readonly kv: KeyValue, private readonly onChange?: (s: PresenceState, prev: PresenceStatus) => Promise<void> | void) {}

  async prefs() { return normalizePresencePrefs(await this.kv.get<unknown>('presence.prefs', null)); }
  async setPrefs(p: Partial<PresencePrefs>) {
    const next = normalizePresencePrefs({ ...(await this.prefs()), ...p });
    await this.kv.set('presence.prefs', next);
    return next;
  }
  async state(): Promise<PresenceState> {
    const s = await this.kv.get<Partial<PresenceState>>('presence.state', {});
    return { status: s.status === 'anwesend' || s.status === 'abwesend' ? s.status : 'unbekannt', since: s.since ?? null, source: s.source ?? null, pending: s.pending ?? null };
  }
  async log(): Promise<PresenceLog[]> {
    const l = await this.kv.get<PresenceLog[]>('presence.log', []);
    return Array.isArray(l) ? l : [];
  }
  private async addLog(e: PresenceLog) {
    await this.kv.set('presence.log', [e, ...(await this.log())].slice(0, 100));
  }

  /**
   * Meldet einen Status. Von Hand sofort; automatische Quellen warten die Verzögerung ab
   * und werden verworfen, wenn kurz zuvor schon gewechselt wurde (Flatterschutz).
   */
  async report(status: Exclude<PresenceStatus, 'unbekannt'>, source: PresenceSource, now = new Date()): Promise<PresenceLog> {
    if (status !== 'anwesend' && status !== 'abwesend') throw new PresenceError('Status unbekannt');
    const s = await this.state();
    const p = await this.prefs();
    const at = now.toISOString();
    if (s.status === status && !s.pending) {
      const e: PresenceLog = { at, status, source, result: 'unveraendert' };
      await this.addLog(e);
      return e;
    }
    if (source === 'manuell') {
      await this.apply(s, status, source, now);
      const e: PresenceLog = { at, status, source, result: 'uebernommen' };
      await this.addLog(e);
      return e;
    }
    if (s.pending && s.pending.status !== status) {
      // Gegenmeldung während der Wartezeit: beide verwerfen (typisches GPS-Flattern)
      await this.kv.set('presence.state', { ...s, pending: null });
      const e: PresenceLog = { at, status, source, result: 'verworfen', note: 'Gegenmeldung während der Wartezeit' };
      await this.addLog(e);
      return e;
    }
    if (s.since && s.source !== 'manuell' && now.getTime() - Date.parse(s.since) < p.minSwitchMin * 60_000) {
      const e: PresenceLog = { at, status, source, result: 'verworfen', note: `Letzter Wechsel vor weniger als ${p.minSwitchMin} Minuten` };
      await this.addLog(e);
      return e;
    }
    const delay = (status === 'abwesend' ? p.leaveDelayMin : p.arriveDelayMin) * 60_000;
    if (delay === 0) {
      await this.apply(s, status, source, now);
      const e: PresenceLog = { at, status, source, result: 'uebernommen' };
      await this.addLog(e);
      return e;
    }
    await this.kv.set('presence.state', { ...s, pending: { status, source, at, due: new Date(now.getTime() + delay).toISOString() } });
    const e: PresenceLog = { at, status, source, result: 'wartet', note: `wirksam nach ${delay / 60_000} Minuten` };
    await this.addLog(e);
    return e;
  }

  /** Übernimmt eine fällige Meldung (regelmäßig aufrufen, solange die App offen ist). */
  async tick(now = new Date()): Promise<boolean> {
    const s = await this.state();
    if (!s.pending || Date.parse(s.pending.due) > now.getTime()) return false;
    await this.apply(s, s.pending.status, s.pending.source, now);
    await this.addLog({ at: now.toISOString(), status: s.pending.status, source: s.pending.source, result: 'uebernommen', note: 'nach Wartezeit' });
    return true;
  }

  /** Einmalige Prüfung eines Standorts (nicht gespeichert). */
  async checkPosition(pos: { lat: number; lon: number; accuracyM?: number }, now = new Date()): Promise<PresenceLog | null> {
    const c = classify(pos, await this.prefs());
    if (!c) {
      const e: PresenceLog = { at: now.toISOString(), status: 'unbekannt', source: 'standort', result: 'verworfen', note: 'Grenzbereich oder zu ungenau' };
      await this.addLog(e);
      return e;
    }
    return this.report(c, 'standort', now);
  }

  private async apply(s: PresenceState, status: Exclude<PresenceStatus, 'unbekannt'>, source: PresenceSource, now: Date) {
    const next: PresenceState = { status, since: now.toISOString(), source, pending: null };
    await this.kv.set('presence.state', next);
    if (s.status !== status) await this.onChange?.(next, s.status);
  }
}
