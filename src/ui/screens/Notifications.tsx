import { useState } from 'react';
import { useApp } from '../AppContext';
import { Row, Section, TopBar, useAsync, fmtDateTime } from '../components/common';
import { saveFile } from '../../platform/files';
import { openEntity } from '../openEntity';
import { NOTIFY_CATEGORIES, alarmText, categoryLabel, isEnabled, leadFor, type NotifyPrefs, type Priority } from '../../core/notify';
import { localDate } from '../../modules/core';

type View = 'verlauf' | 'anstehend' | 'einstellungen';
const PRIO: { v: Priority; label: string }[] = [{ v: 'info', label: 'Alle' }, { v: 'warnung', label: 'Wichtige' }, { v: 'kritisch', label: 'Nur dringende' }];
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const atLabel = (at: string) => `${at.slice(8, 10)}.${at.slice(5, 7)}. ${at.slice(11, 16)}`;

/** Erinnerungen (11.2): Mitteilungszentrale, Vorschau, Einstellungen und Kalender-Wecker. */
export function NotificationsPage() {
  const { pop } = useApp();
  const [view, setView] = useState<View>('verlauf');
  return (
    <>
      <TopBar title="Erinnerungen" large={false} onBack={pop} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Ansicht">
        {([['verlauf', 'Verlauf'], ['anstehend', 'Anstehend'], ['einstellungen', 'Einstellungen']] as [View, string][]).map(([k, l]) => (
          <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'verlauf' && <History />}
      {view === 'anstehend' && <Upcoming />}
      {view === 'einstellungen' && <PrefsView />}
    </>
  );
}

function History() {
  const { app, tick, refresh, push } = useApp();
  const list = useAsync(async () => { await app.checkReminders(); return app.notifyHistory(); }, [tick]);
  const items = list.data ?? [];
  return (
    <>
      <Section title="Mitteilungszentrale" footer="Erinnerungen erscheinen hier, sobald MyHome geöffnet ist. Für Erinnerungen bei geschlossener App: Einstellungen → „In Apple Kalender übernehmen“.">
        {items.length === 0 && <div className="row muted">Noch keine Erinnerungen.</div>}
        {items.slice(0, 60).map((h) => (
          <Row key={h.key + h.shownAt} title={<span style={{ fontWeight: h.read ? 400 : 600 }}>{h.text}</span>} sub={`${categoryLabel(h.category)} · ${fmtDateTime(h.shownAt)}`}
            right={h.priority !== 'info' ? <span className={`badge ${h.priority === 'kritisch' ? 'crit' : 'warn'}`}>{h.priority === 'kritisch' ? 'dringend' : 'wichtig'}</span> : undefined}
            onClick={async () => {
              await app.markRemindersRead([h.key]);
              if (h.sourceType === 'notice') push({ kind: 'module', id: 'core.assistant' });
              else openEntity(push, h.sourceType, h.sourceId, h.sourceModule);
            }} />
        ))}
      </Section>
      {items.length > 0 && (
        <div style={{ display: 'flex', gap: 8, margin: '8px 16px' }}>
          <button className="chip" onClick={async () => { await app.markRemindersRead(); refresh(); }}>Alle gelesen</button>
          <button className="chip" onClick={async () => { await app.clearReminderHistory(); refresh(); }}>Verlauf leeren</button>
        </div>
      )}
    </>
  );
}

function Upcoming() {
  const { app, tick } = useApp();
  const list = useAsync(() => app.upcomingReminders(), [tick]);
  return (
    <Section title="Nächste 14 Tage" footer="Zeitpunkte nach deinen Einstellungen (Vorlauf, Uhrzeit, Ruhezeit).">
      {list.loading && <div className="row muted">Wird berechnet …</div>}
      {list.data && list.data.length === 0 && <div className="row muted">Keine anstehenden Erinnerungen.</div>}
      {(list.data ?? []).map((a) => <Row key={a.key} title={alarmText(a, true)} sub={`${atLabel(a.at)} · ${categoryLabel(a.reminder.category)}`} chevron={false} />)}
    </Section>
  );
}

function PrefsView() {
  const { app, tick, refresh, toast } = useApp();
  const prefs = useAsync(() => app.notifyPrefs(), [tick]);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<NotifyPrefs | null>(null);
  const p = local ?? prefs.data;
  if (!p) return null;
  // Sofort anzeigen, dann speichern (kontrollierte Schalter springen sonst kurz zurück)
  const set = async (patch: Partial<NotifyPrefs>) => { setLocal({ ...p, ...patch }); setLocal(await app.setNotifyPrefs(patch)); };

  async function exportIcs() {
    setBusy(true);
    try {
      const { ics, count } = await app.remindersIcs();
      const r = await saveFile(new TextEncoder().encode(ics), `myhome-erinnerungen-${localDate(new Date())}.ics`, 'text/calendar');
      if (r !== 'abgebrochen') { await app.settings.set('notify.icsExportedAt', new Date().toISOString()); toast(`${count} Einträge mit Weckern übergeben`); }
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); refresh(); }
  }

  return (
    <>
      <Section title="Bei geschlossener App" footer="iOS weckt dich über den Kalender – auch bei geschlossener App und nach einem Neustart. Die Datei enthält die nächsten 60 Tage; nach Änderungen erneut übernehmen (gleiche Einträge werden aktualisiert). Push-Mitteilungen bräuchten einen Server (Entscheidung E-12 offen).">
        <button className="btn" style={{ margin: '8px 16px', width: 'calc(100% - 32px)' }} disabled={busy} onClick={() => void exportIcs()}>{busy ? 'Bitte warten …' : 'In Apple Kalender übernehmen'}</button>
        <label className="row">
          <span className="grow">Namen und Beträge zeigen</span>
          <input type="checkbox" className="toggle" aria-label="Namen und Beträge zeigen" checked={p.detailed} onChange={(e) => void set({ detailed: e.target.checked })} />
        </label>
        <div className="row small muted">{p.detailed ? 'Im Kalender und auf dem Sperrbildschirm stehen Vertragsnamen, Produkte und Gegenparteien.' : 'Im Kalender steht nur „MyHome: Vertragsfrist“, „MyHome: Termin“ usw. – keine Namen oder Beträge.'}</div>
      </Section>

      <Section title="Zeiten">
        <TimeRow label="Uhrzeit der Erinnerungen" value={p.time} onChange={(v) => void set({ time: v })} />
        <label className="row">
          <span className="grow">Ruhezeit</span>
          <input type="checkbox" className="toggle" aria-label="Ruhezeit" checked={!!p.quiet} onChange={(e) => void set({ quiet: e.target.checked ? { from: '22:00', to: '07:00' } : null })} />
        </label>
        {p.quiet && <TimeRow label="Ruhezeit von" value={p.quiet.from} onChange={(v) => void set({ quiet: { ...p.quiet!, from: v } })} />}
        {p.quiet && <TimeRow label="Ruhezeit bis" value={p.quiet.to} onChange={(v) => void set({ quiet: { ...p.quiet!, to: v } })} />}
        <div className="segmented" role="group" aria-label="Priorität" style={{ margin: '8px 16px' }}>
          {PRIO.map((x) => <button key={x.v} className={p.minPriority === x.v ? 'on' : ''} aria-pressed={p.minPriority === x.v} onClick={() => void set({ minPriority: x.v })}>{x.label}</button>)}
        </div>
      </Section>

      <Section title="Zusammenfassungen" footer="Als Kalendereintrag mit Wecker: Tagesüberblick mit den Anlässen des Tages, Wochenvorschau mit Hinweis auf den Wochenrückblick im Assistenten.">
        <label className="row">
          <span className="grow">Täglich</span>
          <input type="checkbox" className="toggle" aria-label="Tägliche Zusammenfassung" checked={p.daily.on} onChange={(e) => void set({ daily: { ...p.daily, on: e.target.checked } })} />
        </label>
        {p.daily.on && <TimeRow label="Uhrzeit Tagesüberblick" value={p.daily.time} onChange={(v) => void set({ daily: { ...p.daily, time: v } })} />}
        <label className="row">
          <span className="grow">Wöchentlich</span>
          <input type="checkbox" className="toggle" aria-label="Wöchentliche Zusammenfassung" checked={p.weekly.on} onChange={(e) => void set({ weekly: { ...p.weekly, on: e.target.checked } })} />
        </label>
        {p.weekly.on && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Wochentag">
            {WD.map((d, i) => <button key={d} className={`chip ${p.weekly.weekday === i + 1 ? 'on' : ''}`} aria-pressed={p.weekly.weekday === i + 1} onClick={() => void set({ weekly: { ...p.weekly, weekday: i + 1 } })}>{d}</button>)}
          </div>
        )}
      </Section>

      <Section title="Anlässe" footer="Vorlauf in Tagen vor dem Anlass, durch Komma getrennt (höchstens drei Werte, 0 = am Tag selbst).">
        {NOTIFY_CATEGORIES.map((c) => (
          <div key={c.id} className="row" style={{ gap: 8 }}>
            <input type="checkbox" className="toggle" aria-label={c.label} checked={isEnabled(p, c.id)} onChange={(e) => void set({ enabled: { ...p.enabled, [c.id]: e.target.checked } })} />
            <span className="grow">{c.label}</span>
            {isEnabled(p, c.id) && <LeadInput label={`Vorlauf ${c.label}`} value={leadFor(p, c.id)} onChange={(v) => void set({ leadDays: { ...p.leadDays, [c.id]: v } })} />}
          </div>
        ))}
      </Section>
    </>
  );
}

function TimeRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="row">
      <span className="grow">{label}</span>
      <input className="input" type="time" aria-label={label} style={{ width: 110 }} value={value} onChange={(e) => { if (/^\d{2}:\d{2}$/.test(e.target.value)) onChange(e.target.value); }} />
    </label>
  );
}

function LeadInput({ label, value, onChange }: { label: string; value: number[]; onChange: (v: number[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  return (
    <input className="input" style={{ width: 96, textAlign: 'right' }} aria-label={label} inputMode="numeric" value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const nums = text.split(/[,;\s]+/).filter(Boolean).map(Number);
        if (nums.length && nums.length <= 3 && nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 90)) onChange(nums);
        else setText(value.join(', '));
      }} />
  );
}
