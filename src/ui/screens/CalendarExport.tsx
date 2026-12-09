import { useState } from 'react';
import { useApp } from '../AppContext';
import { Sheet, fmtDate, localToday, useAsync } from '../components/common';
import { deadlinesIcs, upcomingDeadlines, DEADLINE_KIND_LABEL } from '../../core/deadlines';
import { saveFile } from '../../platform/files';

/** Fristen als Kalenderdatei (.ics) für den iPhone-Kalender. */
export function CalendarExportSheet({ onClose }: { onClose: () => void }) {
  const { app, toast } = useApp();
  const today = localToday();
  const list = useAsync(() => upcomingDeadlines(app.db, new Set([...app.registry.enabledIds(), 'core']), today), []);
  const [detailed, setDetailed] = useState(false);
  const items = list.data ?? [];
  async function exportIcs() {
    const text = deadlinesIcs(items, { detailed });
    const r = await saveFile(new TextEncoder().encode(text), `myhome-fristen-${today}.ics`, 'text/calendar');
    if (r !== 'abgebrochen') toast(r === 'geteilt' ? 'Kalenderdatei geteilt' : 'Kalenderdatei gespeichert');
  }
  return (
    <Sheet label="Fristen in den Kalender" onClose={onClose}>
      <p className="small">{items.length ? `${items.length} offene Frist${items.length === 1 ? '' : 'en'}, mit Erinnerungen (jeweils 9 Uhr). Erneut exportieren aktualisiert die Einträge.` : 'Keine offenen Fristen.'}</p>
      {items.slice(0, 5).map((d) => <div key={d.id} className="small muted">{fmtDate(d.date)} · {DEADLINE_KIND_LABEL[d.kind] ?? 'Frist'}: {d.title}</div>)}
      <label className="row" style={{ padding: '8px 0' }}>
        <input type="checkbox" className="toggle" checked={detailed} onChange={(e) => setDetailed(e.target.checked)} />
        <span className="grow">Namen und Herleitung mitschicken</span>
      </label>
      <p className="small muted">{detailed ? 'Der Kalender sieht Vertragsnamen und Berechnung. Wird er mit iCloud oder einem anderen Dienst abgeglichen, liegen diese Angaben dort.' : 'Im Kalender steht nur „MyHome: Frist“. Details siehst du in der App.'}</p>
      <button className="btn" disabled={!items.length} onClick={() => void exportIcs()}>Kalenderdatei erstellen</button>
      <p className="footnote">Auf dem iPhone im Teilen-Blatt „Kalender“ wählen oder die Datei in „Dateien“ sichern und dort antippen.</p>
    </Sheet>
  );
}
