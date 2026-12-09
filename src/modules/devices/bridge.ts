import type { DeviceStateEvent } from '../../core/events';
import { MeterError, MeterWarning, type Meters } from '../../core/meters';
import type { Climate } from '../climate/climate';
import { unitFactor, type Devices } from './devices';

/** Abstand zwischen zwei Raumklima-Werten eines Geräts. */
export const CLIMATE_EVERY_MIN = 30;

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localStamp = (d: Date) => `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * Gerätewerte → Messwerte (Arbeitspaket 8.4): Zähler-Messgeräte schreiben höchstens einen Stand pro Tag in den
 * verknüpften Kern-Zähler, Sensoren/Thermostate mit Raum höchstens alle 30 Minuten einen Raumklima-Wert.
 * Herkunft „gerät“ (im Simulationsraum „simuliert“). Plausibilitätsprüfungen der Zähler gelten unverändert:
 * Auffällige Werte werden nicht bestätigt, sondern nur im Geräteprotokoll vermerkt.
 */
export class DeviceValueBridge {
  private lastMeterDay = new Map<string, string>();
  private lastClimate = new Map<string, number>();
  constructor(private readonly devices: Devices, private readonly meters: Meters, private readonly climate: Climate | null, private readonly dataspace: 'produktiv' | 'simulation') {}

  async handle(e: DeviceStateEvent): Promise<'zaehler' | 'raumklima' | null> {
    if (e.actor === 'nutzer' || e.actor === 'automatisierung') return null; // nur gemessene Änderungen
    const d = await this.devices.device(e.deviceId).catch(() => null);
    if (!d || !d.available) return null;
    const source = d.adapter === 'simulator' || this.dataspace === 'simulation' ? 'simuliert' : 'gerät';
    const at = new Date(e.at);
    if (d.kind === 'zaehler' && d.meter_id) {
      const day = localDate(at);
      if (this.lastMeterDay.get(d.id) === day) return null;
      const raw = Number(e.next.value);
      if (!Number.isFinite(raw)) return null;
      const m = await this.meters.meter(d.meter_id).catch(() => null);
      if (!m) return null;
      const f = unitFactor(String(e.next.unit ?? ''), m.unit);
      if (!f) { await this.devices.note(d.id, `Einheit passt nicht zum Zähler „${m.label}“`, 'fehler', at); return null; }
      this.lastMeterDay.set(d.id, day);
      if (await this.hasReading(m.id, day)) return null;
      try {
        await this.meters.addReading(m.id, { date: day, value: (raw / f).toFixed(3).replace(/\.?0+$/, ''), source, note: `vom Gerät ${d.name}`, today: day });
        return 'zaehler';
      } catch (x) {
        const msg = x instanceof MeterWarning ? x.issues.map((i) => i.message).join('; ') : x instanceof MeterError ? x.message : (x as Error).message;
        await this.devices.note(d.id, `Zählerstand nicht übernommen: ${msg}`, 'fehler', at);
        return null;
      }
    }
    if (d.record_climate && d.room_id && this.climate && (d.kind === 'sensor' || d.kind === 'thermostat')) {
      const last = this.lastClimate.get(d.id);
      if (last !== undefined && at.getTime() - last < CLIMATE_EVERY_MIN * 60_000) return null;
      const t = d.kind === 'sensor' ? e.next.temperature : e.next.current;
      const h = d.kind === 'sensor' ? e.next.humidity : null;
      const temperature = typeof t === 'number' ? String(Math.round(t * 10) / 10) : null;
      const humidity = typeof h === 'number' ? Math.round(h) : null;
      if (temperature == null && humidity == null) return null;
      this.lastClimate.set(d.id, at.getTime());
      try {
        await this.climate.addReading({ roomId: d.room_id, at: localStamp(at), temperature, humidity, source, note: `vom Gerät ${d.name}` });
        return 'raumklima';
      } catch (x) {
        await this.devices.note(d.id, `Raumklima-Wert nicht übernommen: ${(x as Error).message}`, 'fehler', at);
        return null;
      }
    }
    return null;
  }

  private async hasReading(meterId: string, day: string): Promise<boolean> {
    return (await this.meters.readings(meterId)).some((r) => r.date === day);
  }
}
