import type { SqlDatabase, SqlValue } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';

/**
 * Heizung & Raumklima (Modul 21). Messwerte (Temperatur, relative Feuchte, CO₂) je Raum oder außen, jeweils mit
 * Herkunft. Lüftungsempfehlung, Taupunkt und Schimmelrisiko werden nur berechnet (Magnus-Formel, Abschätzung der
 * Wandoberflächentemperatur) und nie als Messwert gespeichert. Heizpläne beschreiben Solltemperaturen je Zeitraum;
 * es gibt keine Gerätesteuerung (Smart Home erst Phase 8, reale Geräte nur nach Freigabe).
 */

export class ClimateError extends Error {}
export type Source = 'manuell' | 'gerät' | 'simuliert';

export interface ClimateReading { id: string; room_id: string | null; measured_at: string; temperature: string | null; humidity: number | null; co2: number | null; source: Source; note: string | null }
export interface Period { days: number[]; from: string; to: string; temp: string }
export interface Schedule { id: string; room_id: string | null; name: string; active: number; base_temp: string; periods: Period[]; notes: string | null; version: number }
export interface Assessment {
  dewPoint: number | null; absHumidity: number | null;
  humidity: 'trocken' | 'gut' | 'feucht' | 'zu-feucht' | null;
  mould: 'niedrig' | 'erhöht' | 'hoch' | null; mouldReason: string | null;
  ventilate: 'ja' | 'nein' | 'unbekannt'; ventilateReason: string; minutes: number | null;
  co2: 'gut' | 'lüften' | 'dringend' | null;
}
export interface RoomClimate { roomId: string | null; roomName: string; latest: ClimateReading | null; current: boolean; assessment: Assessment | null; target: { temp: string; schedule: string } | null; comfort: { min: number; max: number } }

const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
/** Temperatur-Eingabe „21,5“ / „-3“ → '21.5' / '-3' (eine Nachkommastelle). */
export function parseTemp(input: string | null | undefined): string | null {
  const s = (input ?? '').trim().replace(',', '.').replace(/\s|°C?/g, '');
  if (!s) return null;
  if (!/^-?\d{1,2}(\.\d)?$/.test(s)) throw new ClimateError('Temperatur bitte als Zahl mit höchstens einer Nachkommastelle, z. B. 21,5');
  return String(Number(s));
}
const minutesOf = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
/** Lokale Zeit als „JJJJ-MM-TTTHH:MM“. */
export function localStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const stampMs = (s: string) => new Date(`${s}:00`).getTime();

// ---------- Bauphysik (Magnus-Formel über Wasser, DWD-Koeffizienten) ----------
export const saturation = (t: number) => 6.112 * Math.exp((17.62 * t) / (243.12 + t)); // hPa
export const absHumidity = (t: number, rh: number) => (216.7 * ((rh / 100) * saturation(t))) / (273.15 + t); // g/m³
export function dewPoint(t: number, rh: number): number {
  const g = Math.log(((rh / 100) * saturation(t)) / 6.112);
  return (243.12 * g) / (17.62 - g);
}
/** Relative Feuchte an einer kälteren Wandoberfläche bei gleichem Dampfdruck. */
export const surfaceHumidity = (t: number, rh: number, ts: number) => Math.min(100, ((rh / 100) * saturation(t)) / saturation(ts) * 100);
/** Temperaturfaktor f_Rsi = 0,70 (Mindestwert DIN 4108-2 an Wärmebrücken) → Abschätzung der kältesten Wandstelle. */
export const F_RSI = 0.7;
export const surfaceTemp = (inside: number, outside: number) => outside + F_RSI * (inside - outside);
/** Empfohlene Stoßlüftungsdauer je Monat (Umweltbundesamt, Faustwerte). */
export const VENT_MINUTES = [5, 5, 10, 15, 20, 25, 30, 30, 20, 15, 10, 5];

/** Wohlfühlbereich nach Raumtyp (Umweltbundesamt-Empfehlungen, gerundet). */
export function comfortFor(roomName: string): { min: number; max: number } {
  if (/schlaf/i.test(roomName)) return { min: 16, max: 19 };
  if (/bad|dusch/i.test(roomName)) return { min: 21, max: 24 };
  if (/küche|kueche/i.test(roomName)) return { min: 18, max: 21 };
  if (/flur|diele|abstell|keller/i.test(roomName)) return { min: 15, max: 19 };
  return { min: 19, max: 22 };
}

export function assess(r: ClimateReading, outside: ClimateReading | null, month: number): Assessment {
  const t = r.temperature != null ? Number(r.temperature) : null;
  const rh = r.humidity;
  const a: Assessment = { dewPoint: null, absHumidity: null, humidity: null, mould: null, mouldReason: null, ventilate: 'unbekannt', ventilateReason: '', minutes: null, co2: null };
  if (r.co2 != null) a.co2 = r.co2 < 1000 ? 'gut' : r.co2 < 2000 ? 'lüften' : 'dringend';
  if (rh != null) a.humidity = rh < 30 ? 'trocken' : rh <= 60 ? 'gut' : rh <= 70 ? 'feucht' : 'zu-feucht';
  if (t == null || rh == null) {
    a.ventilateReason = a.co2 && a.co2 !== 'gut' ? 'CO₂ ist hoch: Stoßlüften.' : 'Für eine Empfehlung bitte Temperatur und Luftfeuchte erfassen.';
    if (a.co2 && a.co2 !== 'gut') { a.ventilate = 'ja'; a.minutes = VENT_MINUTES[month - 1]!; }
    return a;
  }
  a.dewPoint = dewPoint(t, rh);
  a.absHumidity = absHumidity(t, rh);
  const ot = outside?.temperature != null ? Number(outside.temperature) : null;
  // Schimmel: kälteste Wandstelle abschätzen, ab 80 % Oberflächenfeuchte kritisch (DIN 4108-2)
  if (ot != null && ot < t) {
    const ts = surfaceTemp(t, ot);
    const srh = surfaceHumidity(t, rh, ts);
    a.mould = srh >= 80 ? 'hoch' : srh >= 70 ? 'erhöht' : 'niedrig';
    a.mouldReason = `Kälteste Wandstelle ca. ${ts.toFixed(1).replace('.', ',')} °C, dort ca. ${Math.round(srh)} % Feuchte (Taupunkt ${a.dewPoint.toFixed(1).replace('.', ',')} °C). Abschätzung, keine Messung.`;
  } else {
    a.mould = rh >= 70 ? 'hoch' : rh > 60 ? 'erhöht' : 'niedrig';
    a.mouldReason = `Nach Raumluftfeuchte ${rh} % (ohne Außentemperatur nur grob). Taupunkt ${a.dewPoint.toFixed(1).replace('.', ',')} °C.`;
  }
  const oh = outside?.temperature != null && outside.humidity != null ? absHumidity(Number(outside.temperature), outside.humidity) : null;
  const wantsDry = rh > 60 || a.mould !== 'niedrig';
  const wantsAir = a.co2 === 'lüften' || a.co2 === 'dringend';
  if (oh == null) {
    a.ventilate = wantsDry || wantsAir ? 'ja' : 'nein';
    a.ventilateReason = wantsDry ? 'Luftfeuchte erhöht: Stoßlüften. Mit einem aktuellen Außenwert prüft MyHome, ob das wirklich entfeuchtet.' : wantsAir ? 'CO₂ ist hoch: Stoßlüften.' : 'Raumklima im grünen Bereich. Regelmäßiges Stoßlüften genügt.';
  } else if (oh < a.absHumidity - 0.5) {
    a.ventilate = wantsDry || wantsAir ? 'ja' : 'nein';
    a.ventilateReason = `Außenluft ist trockener (${oh.toFixed(1).replace('.', ',')} statt ${a.absHumidity.toFixed(1).replace('.', ',')} g/m³ Wasser). ${wantsDry ? 'Lüften senkt die Feuchte.' : 'Lüften nur bei Bedarf.'}`;
  } else {
    a.ventilate = wantsAir ? 'ja' : 'nein';
    a.ventilateReason = `Außenluft ist feuchter oder gleich (${oh.toFixed(1).replace('.', ',')} g/m³). Lüften würde jetzt nicht entfeuchten${wantsAir ? ', wegen CO₂ trotzdem kurz lüften' : ''}.`;
  }
  if (a.ventilate === 'ja') a.minutes = VENT_MINUTES[month - 1]!;
  return a;
}

/** Solltemperatur eines Heizplans zu einem Zeitpunkt (Wochentag 1 = Montag). */
export function targetAt(s: Pick<Schedule, 'base_temp' | 'periods'>, at: string): string {
  const d = new Date(`${at}:00`);
  const wd = ((d.getDay() + 6) % 7) + 1;
  const min = minutesOf(at.slice(11, 16));
  const p = s.periods.find((x) => x.days.includes(wd) && minutesOf(x.from) <= min && min < minutesOf(x.to));
  return p ? p.temp : s.base_temp;
}

export class Climate {
  constructor(private readonly db: SqlDatabase, private readonly store: EntityStore) {}

  private async roomName(roomId: string | null | undefined): Promise<string> {
    if (!roomId) return 'Außen';
    const [r] = await this.db.query<{ name: string }>('SELECT name FROM room WHERE id = ? AND deleted_at IS NULL', [roomId]);
    if (!r) throw new ClimateError('Raum nicht gefunden');
    return r.name;
  }

  // ---------- Messwerte ----------
  async addReading(o: { roomId: string | null; at: string; temperature?: string | null; humidity?: number | null; co2?: number | null; source?: Source; note?: string | null }): Promise<string> {
    if (!AT.test(o.at)) throw new ClimateError('Zeitpunkt ungültig');
    await this.roomName(o.roomId);
    const temperature = parseTemp(o.temperature);
    const source = o.source ?? 'manuell';
    if (!['manuell', 'gerät', 'simuliert'].includes(source)) throw new ClimateError('Herkunft ungültig');
    if (source === 'simuliert' && this.store.dataspace !== 'simulation') throw new ClimateError('Simulierte Werte gibt es nur im Simulationsraum');
    if (o.humidity != null && (!Number.isInteger(o.humidity) || o.humidity < 0 || o.humidity > 100)) throw new ClimateError('Luftfeuchte bitte in ganzen Prozent (0 bis 100)');
    if (o.co2 != null && (!Number.isInteger(o.co2) || o.co2 < 300 || o.co2 > 10000)) throw new ClimateError('CO₂ bitte in ppm (300 bis 10.000)');
    if (temperature == null && o.humidity == null && o.co2 == null) throw new ClimateError('Bitte mindestens einen Wert erfassen');
    if (temperature != null && o.roomId && (Number(temperature) < 0 || Number(temperature) > 45)) throw new ClimateError('Raumtemperatur unplausibel (0 bis 45 °C)');
    return this.store.create('clm_reading', { room_id: o.roomId || null, measured_at: o.at, temperature, humidity: o.humidity ?? null, co2: o.co2 ?? null, source, note: clean(o.note) });
  }
  async deleteReading(id: string) { await this.store.softDelete('clm_reading', id); }
  async readings(roomId: string | null, limit = 50): Promise<ClimateReading[]> {
    return this.db.query<ClimateReading>(`SELECT id, room_id, measured_at, temperature, humidity, co2, source, note FROM clm_reading
      WHERE deleted_at IS NULL AND ${roomId ? 'room_id = ?' : 'room_id IS NULL'} ORDER BY measured_at DESC LIMIT ?`, roomId ? [roomId, limit] : [limit]);
  }
  private async latest(roomId: string | null): Promise<ClimateReading | null> {
    return (await this.readings(roomId, 1))[0] ?? null;
  }

  /** Übersicht je Raum: letzter Wert, Bewertung (nur wenn nicht älter als 24 h), Sollwert aus dem Heizplan. Außen zuerst. */
  async overview(now: Date): Promise<RoomClimate[]> {
    const nowStamp = localStamp(now);
    const rooms = await this.db.query<{ id: string; name: string }>(`SELECT r.id, r.name FROM room r WHERE r.deleted_at IS NULL
      AND (r.id IN (SELECT room_id FROM clm_reading WHERE deleted_at IS NULL) OR r.id IN (SELECT room_id FROM clm_schedule WHERE deleted_at IS NULL)) ORDER BY r.name`);
    const outside = await this.latest(null);
    const outsideCurrent = !!outside && now.getTime() - stampMs(outside.measured_at) <= 3 * 3_600_000;
    const schedules = await this.schedules();
    const out: RoomClimate[] = [{ roomId: null, roomName: 'Außen', latest: outside, current: outsideCurrent, assessment: null, target: null, comfort: { min: -50, max: 50 } }];
    for (const r of rooms) {
      const latest = await this.latest(r.id);
      const current = !!latest && now.getTime() - stampMs(latest.measured_at) <= 24 * 3_600_000;
      const s = schedules.find((x) => x.room_id === r.id && x.active);
      out.push({
        roomId: r.id, roomName: r.name, latest, current,
        assessment: latest && current ? assess(latest, outsideCurrent ? outside : null, now.getMonth() + 1) : null,
        target: s ? { temp: targetAt(s, nowStamp), schedule: s.name } : null,
        comfort: comfortFor(r.name),
      });
    }
    return out;
  }

  // ---------- Heizpläne ----------
  private checkSchedule(i: { name: string; baseTemp: string; periods: Period[] }) {
    if (!clean(i.name)) throw new ClimateError('Wie heißt der Heizplan?');
    const base = parseTemp(i.baseTemp);
    if (base == null || Number(base) < 5 || Number(base) > 30) throw new ClimateError('Absenktemperatur bitte zwischen 5 und 30 °C');
    const periods = i.periods.map((p) => {
      if (!TIME.test(p.from) || !TIME.test(p.to) || minutesOf(p.from) >= minutesOf(p.to)) throw new ClimateError('Zeitraum bitte als „von“ vor „bis“ (z. B. 06:00 bis 22:00)');
      if (!p.days.length || p.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw new ClimateError('Bitte mindestens einen Wochentag wählen');
      const temp = parseTemp(p.temp);
      if (temp == null || Number(temp) < 5 || Number(temp) > 30) throw new ClimateError('Solltemperatur bitte zwischen 5 und 30 °C');
      return { days: [...new Set(p.days)].sort(), from: p.from, to: p.to, temp };
    });
    for (let i2 = 0; i2 < periods.length; i2++) for (let j = i2 + 1; j < periods.length; j++) {
      const a = periods[i2]!, b = periods[j]!;
      if (a.days.some((d) => b.days.includes(d)) && minutesOf(a.from) < minutesOf(b.to) && minutesOf(b.from) < minutesOf(a.to)) throw new ClimateError('Zwei Zeiträume überschneiden sich');
    }
    return { name: clean(i.name)!, base_temp: base, periods: JSON.stringify(periods) };
  }
  async createSchedule(i: { roomId: string | null; name: string; baseTemp: string; periods: Period[]; notes?: string | null }): Promise<string> {
    await this.roomName(i.roomId);
    const f = this.checkSchedule(i);
    // Pro Raum ist höchstens ein Plan aktiv.
    for (const s of (await this.schedules()).filter((x) => x.room_id === (i.roomId || null) && x.active)) await this.store.update('clm_schedule', s.id, { active: 0 });
    return this.store.create('clm_schedule', { ...f, room_id: i.roomId || null, active: 1, notes: clean(i.notes) });
  }
  async updateSchedule(id: string, i: { name: string; baseTemp: string; periods: Period[]; notes?: string | null }, version?: number) {
    await this.schedule(id);
    await this.store.update('clm_schedule', id, { ...this.checkSchedule(i), notes: clean(i.notes) }, version);
  }
  async activate(id: string) {
    const s = await this.schedule(id);
    for (const o of (await this.schedules()).filter((x) => x.room_id === s.room_id && x.active && x.id !== id)) await this.store.update('clm_schedule', o.id, { active: 0 });
    await this.store.update('clm_schedule', id, { active: 1 });
  }
  async deleteSchedule(id: string) { await this.schedule(id); await this.store.softDelete('clm_schedule', id); }
  async schedule(id: string): Promise<Schedule> {
    const s = (await this.schedules()).find((x) => x.id === id);
    if (!s) throw new ClimateError('Heizplan nicht gefunden');
    return s;
  }
  async schedules(roomId?: string | null): Promise<Schedule[]> {
    const params: SqlValue[] = [];
    let where = 'deleted_at IS NULL';
    if (roomId !== undefined) { where += roomId ? ' AND room_id = ?' : ' AND room_id IS NULL'; if (roomId) params.push(roomId); }
    const rows = await this.db.query<Omit<Schedule, 'periods'> & { periods: string }>(`SELECT id, room_id, name, active, base_temp, periods, notes, version FROM clm_schedule WHERE ${where} ORDER BY active DESC, name`, params);
    return rows.map((r) => ({ ...r, periods: JSON.parse(r.periods) as Period[] }));
  }
  /** Standardplan für Wohnräume: werktags morgens/abends, am Wochenende tagsüber; sonst Absenkung. */
  static defaultPeriods(comfort: string): Period[] {
    return [
      { days: [1, 2, 3, 4, 5], from: '06:00', to: '08:00', temp: comfort },
      { days: [1, 2, 3, 4, 5], from: '16:00', to: '22:00', temp: comfort },
      { days: [6, 7], from: '08:00', to: '22:30', temp: comfort },
    ];
  }
}
