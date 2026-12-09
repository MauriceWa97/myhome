import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney } from '../../../core/money';
import { ENTRY_KIND_LABEL, type CalEntry, type CalEvent, type EntryKind } from '../../../modules/calendar/calendar';
import { REPEAT_UNIT_LABEL, type RepeatUnit } from '../../../core/tasks';
import { saveFile } from '../../../platform/files';
import { openEntity } from '../../openEntity';
import { CalendarExportSheet } from '../CalendarExport';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const shift = (s: string, days: number) => { const d = parse(s); d.setDate(d.getDate() + days); return iso(d); };
const monday = (s: string) => { const d = parse(s); return shift(s, -((d.getDay() + 6) % 7)); };
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const KINDS: EntryKind[] = ['termin', 'frist', 'abfuhr', 'aufgabe', 'lieferung', 'zahlung'];

const covers = (e: CalEntry, d: string) => e.date === d || (!!e.endDate && e.date <= d && e.endDate >= d);

/** Kalender (Modul 08): Monat, Woche, Liste. */
export function CalendarScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const [view, setView] = useState<'monat' | 'woche' | 'liste'>('monat');
  const [sel, setSel] = useState(today);
  const [kinds, setKinds] = useState<Set<EntryKind>>(new Set(KINDS));
  const [edit, setEdit] = useState<{ e?: CalEvent; date?: string } | null>(null);
  const [ics, setIcs] = useState<'termine' | 'fristen' | null>(null);
  const first = sel.slice(0, 8) + '01';
  const gridStart = monday(first);
  const range: [string, string] = view === 'monat' ? [gridStart, shift(gridStart, 41)] : view === 'woche' ? [monday(sel), shift(monday(sel), 6)] : [today, shift(today, 59)];
  const data = useAsync(() => app.calendar.entries(range[0], range[1], today), [tick, range[0], range[1]]);
  const all = (data.data ?? []).filter((e) => kinds.has(e.kind));
  const onDay = (d: string) => all.filter((e) => covers(e, d));
  const m = parse(sel);

  return (
    <>
      <TopBar title="Kalender" onBack={pop} right={<button className="iconbtn" aria-label="Termin anlegen" onClick={() => setEdit({ date: sel })}><Icon name="plus" size={22} /></button>} />
      <div className="segmented" role="tablist" aria-label="Ansicht">
        {(['monat', 'woche', 'liste'] as const).map((v) => <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{v === 'monat' ? 'Monat' : v === 'woche' ? 'Woche' : 'Liste'}</button>)}
      </div>
      {view !== 'liste' && (
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <button className="iconbtn" aria-label={view === 'monat' ? 'Vorheriger Monat' : 'Vorherige Woche'} onClick={() => setSel(view === 'monat' ? iso(new Date(m.getFullYear(), m.getMonth() - 1, 1)) : shift(sel, -7))}><Icon name="back" /></button>
          <strong data-testid="kalender-titel">{view === 'monat' ? `${MONTHS[m.getMonth()]} ${m.getFullYear()}` : `${fmtDate(range[0])} – ${fmtDate(range[1])}`}</strong>
          <button className="iconbtn" aria-label={view === 'monat' ? 'Nächster Monat' : 'Nächste Woche'} onClick={() => setSel(view === 'monat' ? iso(new Date(m.getFullYear(), m.getMonth() + 1, 1)) : shift(sel, 7))}><Icon name="chevron" /></button>
        </div>
      )}
      {view === 'monat' && (
        <div className="cal-grid" role="grid" aria-label={`${MONTHS[m.getMonth()]} ${m.getFullYear()}`}>
          {WD.map((w) => <div key={w} className="wd" aria-hidden="true">{w}</div>)}
          {Array.from({ length: 42 }, (_, i) => shift(gridStart, i)).map((d) => {
            const items = onDay(d);
            const ks = KINDS.filter((k) => items.some((e) => e.kind === k));
            return (
              <button key={d} type="button" className={`cal-day ${d.slice(0, 7) !== sel.slice(0, 7) ? 'other' : ''} ${d === today ? 'today' : ''} ${d === sel ? 'sel' : ''}`}
                aria-label={`${fmtDate(d)}${items.length ? `, ${items.length} Einträge` : ''}`} aria-pressed={d === sel} onClick={() => setSel(d)}>
                <span className="n">{+d.slice(8, 10)}</span>
                <span className="cal-dots">{ks.slice(0, 4).map((k) => <i key={k} className={`k-${k}`} />)}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="cal-legend" role="group" aria-label="Arten ein- und ausblenden">
        {KINDS.map((k) => (
          <label key={k}><input type="checkbox" checked={kinds.has(k)} onChange={() => setKinds((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; })} /> <span><i className={`k-${k}`} style={{ width: 8, height: 8, borderRadius: 4, display: 'inline-block' }} />{ENTRY_KIND_LABEL[k]}</span></label>
        ))}
      </div>
      {view === 'monat' && <DayList date={sel} items={onDay(sel)} onEdit={(e) => setEdit({ e })} onAdd={() => setEdit({ date: sel })} />}
      {view !== 'monat' && (() => {
        const days: string[] = [];
        for (let d = range[0]; d <= range[1]; d = shift(d, 1)) days.push(d);
        const shown = days.filter((d) => view === 'woche' || onDay(d).length);
        return shown.length ? shown.map((d) => <DayList key={d} date={d} items={onDay(d)} onEdit={(e) => setEdit({ e })} compact />) : <p className="muted">In den nächsten 60 Tagen steht nichts an.</p>;
      })()}
      <button className="btn secondary" onClick={() => setIcs('termine')}>Termine in den iPhone-Kalender</button>
      <button className="btn secondary" onClick={() => setIcs('fristen')}>Fristen in den iPhone-Kalender</button>
      <p className="footnote">Zahlungen sind Prognosen aus geplanten Buchungen und Serien im Haushaltsbuch. Fristen, Aufgaben und Lieferungen kommen aus ihren Modulen und werden dort bearbeitet.</p>
      {edit && <EventSheet e={edit.e} date={edit.date} onClose={() => setEdit(null)} />}
      {ics === 'termine' && <EventsExportSheet onClose={() => setIcs(null)} />}
      {ics === 'fristen' && <CalendarExportSheet onClose={() => setIcs(null)} />}
    </>
  );
}

function DayList({ date, items, onEdit, onAdd, compact }: { date: string; items: CalEntry[]; onEdit: (e: CalEvent) => void; onAdd?: () => void; compact?: boolean }) {
  const { app, push, toast } = useApp();
  const today = localToday();
  const title = `${WD_LONG[parse(date).getDay()]}, ${fmtDate(date)}${date === today ? ' · heute' : ''}`;
  async function open(e: CalEntry) {
    if (e.kind === 'termin') { try { onEdit(await app.calendar.event(e.sourceId)); } catch (er) { toast((er as Error).message); } return; }
    openEntity(push, e.sourceType, e.sourceId, e.sourceModule);
  }
  return (
    <Section title={title}>
      {items.length === 0 && !compact && <Row title={<span className="muted">Keine Einträge</span>} chevron={false} />}
      {items.length === 0 && compact && <Row title={<span className="muted">–</span>} chevron={false} />}
      {items.map((e) => (
        <Row key={e.key} title={<><i className={`k-${e.kind}`} style={{ width: 8, height: 8, borderRadius: 4, display: 'inline-block', marginRight: 8 }} aria-hidden="true" />{e.title}</>}
          sub={[ENTRY_KIND_LABEL[e.kind], e.time ? `${e.time}${e.endTime ? `–${e.endTime}` : ''}` : e.endDate ? `bis ${fmtDate(e.endDate)}` : null, e.detail].filter(Boolean).join(' · ')}
          right={e.amount ? <span className="num" style={{ color: e.amount.minor < 0n ? undefined : 'var(--ok)' }}>{formatMoney(e.amount)}</span> : undefined}
          onClick={() => void open(e)} />
      ))}
      {onAdd && <div className="row"><button type="button" className="chip" onClick={onAdd}>Termin an diesem Tag</button></div>}
    </Section>
  );
}

const REMINDERS: [string, number | null][] = [['Keine', null], ['Zur Startzeit', 0], ['15 Minuten vorher', 15], ['1 Stunde vorher', 60], ['1 Tag vorher', 1440], ['1 Woche vorher', 10080]];
const REMINDERS_DAY: [string, number | null][] = [['Keine', null], ['Am Tag, 9 Uhr', 0], ['1 Tag vorher, 9 Uhr', 1440], ['1 Woche vorher, 9 Uhr', 10080]];

function EventSheet({ e, date, onClose }: { e?: CalEvent; date?: string; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState(e?.title ?? '');
  const [start, setStart] = useState(e?.start_date ?? date ?? localToday());
  const [end, setEnd] = useState(e?.end_date ?? '');
  const [allDay, setAllDay] = useState(e ? !e.start_time : true);
  const [t1, setT1] = useState(e?.start_time ?? '09:00');
  const [t2, setT2] = useState(e?.end_time ?? '');
  const [location, setLocation] = useState(e?.location ?? '');
  const [repeatOn, setRepeatOn] = useState(!!e?.rep);
  const [every, setEvery] = useState(String(e?.rep?.every ?? 1));
  const [unit, setUnit] = useState<RepeatUnit>(e?.rep?.unit ?? 'wochen');
  const [until, setUntil] = useState(e?.repeat_until ?? '');
  const [reminder, setReminder] = useState<string>(e?.reminder_minutes != null ? String(e.reminder_minutes) : '');
  const [notes, setNotes] = useState(e?.notes ?? '');
  const [err, setErr] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  async function save() {
    const input = {
      title, startDate: start, endDate: end || null, startTime: allDay ? null : t1, endTime: allDay ? null : t2 || null, location, notes,
      repeat: repeatOn ? { every: Number(every), unit } : null, repeatUntil: repeatOn ? until || null : null, reminderMinutes: reminder === '' ? null : Number(reminder),
    };
    try {
      if (e) await app.calendar.update(e.id, input, e.version); else await app.calendar.create(input);
      refresh(); toast(e ? 'Gespeichert' : 'Termin angelegt'); onClose();
    } catch (er) { setErr((er as Error).message); }
  }
  return (
    <Sheet label={e ? 'Termin bearbeiten' : 'Neuer Termin'} onClose={onClose}>
      <form onSubmit={(ev) => { ev.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="ct">Titel</label><input id="ct" className="input" value={title} onChange={(ev) => setTitle(ev.target.value)} /></div>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={allDay} onChange={(ev) => setAllDay(ev.target.checked)} /> Ganztägig</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cs">Beginn</label><input id="cs" className="input" type="date" value={start} onChange={(ev) => setStart(ev.target.value)} /></div>
          {!allDay && <div className="field" style={{ flex: 1 }}><label htmlFor="ct1">Uhrzeit</label><input id="ct1" className="input" type="time" value={t1} onChange={(ev) => setT1(ev.target.value)} /></div>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="ce">Ende (optional)</label><input id="ce" className="input" type="date" value={end} onChange={(ev) => setEnd(ev.target.value)} /></div>
          {!allDay && <div className="field" style={{ flex: 1 }}><label htmlFor="ct2">bis Uhrzeit</label><input id="ct2" className="input" type="time" value={t2} onChange={(ev) => setT2(ev.target.value)} /></div>}
        </div>
        <div className="field"><label htmlFor="cl">Ort</label><input id="cl" className="input" value={location} onChange={(ev) => setLocation(ev.target.value)} /></div>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={repeatOn} onChange={(ev) => setRepeatOn(ev.target.checked)} /> Wiederholen</label>
        {repeatOn && (
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="cw">Alle</label><input id="cw" className="input" inputMode="numeric" value={every} onChange={(ev) => setEvery(ev.target.value)} /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="cu">Einheit</label>
              <select id="cu" className="input" value={unit} onChange={(ev) => setUnit(ev.target.value as RepeatUnit)}>{Object.entries(REPEAT_UNIT_LABEL).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</select></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="cb">bis</label><input id="cb" className="input" type="date" value={until} onChange={(ev) => setUntil(ev.target.value)} /></div>
          </div>
        )}
        <div className="field"><label htmlFor="cr">Erinnerung (im iPhone-Kalender)</label>
          <select id="cr" className="input" value={reminder} onChange={(ev) => setReminder(ev.target.value)}>
            {(allDay ? REMINDERS_DAY : REMINDERS).map(([l, v]) => <option key={l} value={v === null ? '' : String(v)}>{l}</option>)}
          </select></div>
        <div className="field"><label htmlFor="cn">Notiz</label><textarea id="cn" className="input" rows={2} value={notes} onChange={(ev) => setNotes(ev.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!title.trim()}>Speichern</button>
        {e && !confirmDelete && <button type="button" className="btn danger" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={18} /> Löschen</button>}
        {e && confirmDelete && <button type="button" className="btn danger" onClick={async () => { await app.calendar.delete(e.id); refresh(); toast('In den Papierkorb verschoben'); onClose(); }}>{e.rep ? 'Ganze Serie in den Papierkorb' : 'In den Papierkorb'}</button>}
      </form>
    </Sheet>
  );
}

function EventsExportSheet({ onClose }: { onClose: () => void }) {
  const { app, toast } = useApp();
  const today = localToday();
  const [detailed, setDetailed] = useState(true);
  const preview = useAsync(() => app.calendar.eventsIcs(today, { detailed }), [detailed]);
  async function exportIcs() {
    if (!preview.data) return;
    const r = await saveFile(new TextEncoder().encode(preview.data.ics), `myhome-termine-${today}.ics`, 'text/calendar');
    if (r !== 'abgebrochen') toast(r === 'geteilt' ? 'Kalenderdatei geteilt' : 'Kalenderdatei gespeichert');
  }
  const n = preview.data?.count ?? 0;
  return (
    <Sheet label="Termine in den Kalender" onClose={onClose}>
      <p className="small">{n ? `${n} Termin${n === 1 ? '' : 'e'} der nächsten 12 Monate (Wiederholungen einzeln). Erneut exportieren aktualisiert die Einträge.` : 'Keine eigenen Termine in den nächsten 12 Monaten.'}</p>
      <label className="row" style={{ padding: '8px 0' }}>
        <input type="checkbox" className="toggle" checked={detailed} onChange={(ev) => setDetailed(ev.target.checked)} />
        <span className="grow">Titel, Ort und Notiz mitschicken</span>
      </label>
      <p className="small muted">{detailed ? 'Wird der iPhone-Kalender mit iCloud oder einem anderen Dienst abgeglichen, liegen diese Angaben dort.' : 'Im Kalender steht nur „MyHome: Termin“.'}</p>
      <button className="btn" disabled={!n} onClick={() => void exportIcs()}>Kalenderdatei erstellen</button>
      <p className="footnote">Fristen, Aufgaben und Zahlungen sind nicht enthalten; Fristen haben einen eigenen Export.</p>
    </Sheet>
  );
}
