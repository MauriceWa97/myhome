/**
 * Domain-Events (MODULVERKNUEPFUNGEN): Module reagieren aufeinander, ohne fremde Tabellen zu lesen.
 * Nur im Speicher, nur solange die App geöffnet und entsperrt ist.
 */
export interface DeviceStateEvent {
  type: 'device.state';
  deviceId: string;
  prev: Record<string, unknown>;
  next: Record<string, unknown>;
  actor: 'nutzer' | 'automatisierung' | 'simulator' | 'gerät';
  /** Kettenlänge: wie viele Automatisierungen hintereinander zu dieser Änderung geführt haben. */
  depth: number;
  at: string;
}
export type DomainEvent = DeviceStateEvent;
type Handler = (e: DomainEvent) => void | Promise<void>;

export class DomainEvents {
  private handlers = new Set<Handler>();
  on(h: Handler): () => void { this.handlers.add(h); return () => { this.handlers.delete(h); }; }
  /** Ruft alle Empfänger nacheinander auf; Fehler eines Empfängers stoppen die anderen nicht. */
  async emit(e: DomainEvent): Promise<void> {
    for (const h of [...this.handlers]) { try { await h(e); } catch { /* Empfänger protokolliert selbst */ } }
  }
}
