import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, useAsync } from '../../components/common';
import type { Item } from '../../../modules/inventory/inventory';
import { Attachments } from '../documents/parts';
import { openItemNext } from '../inventory/InventoryScreen';

/** Bedienungsanleitungen & Pflege (Modul 13): Übersicht über alle Gegenstände mit Anleitung oder Pflegehinweis. */
export function ManualsScreen() {
  const { app, tick, pop, push } = useApp();
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  const list = useAsync(() => app.manuals.list({ all, text }), [tick, all, text]);
  const open = (id: string) => { openItemNext(id); push({ kind: 'module', id: 'home.inventory' }); };
  return (
    <>
      <TopBar title="Anleitungen & Pflege" onBack={pop} />
      <p className="muted small">Anleitungen hängst du am Gegenstand im Inventar an (Foto oder PDF). Sie liegen verschlüsselt auf dem iPhone und sind auch offline lesbar.</p>
      <div className="field"><label htmlFor="msuche">Suchen</label><input id="msuche" className="input" type="search" placeholder="Gerät, Hersteller, Modell, Pflegehinweis" value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div className="row" style={{ gap: 8 }} role="group" aria-label="Ansicht">
        <button type="button" className={`chip ${!all ? 'on' : ''}`} aria-pressed={!all} onClick={() => setAll(false)}>Mit Anleitung oder Pflege</button>
        <button type="button" className={`chip ${all ? 'on' : ''}`} aria-pressed={all} onClick={() => setAll(true)}>Alle Gegenstände</button>
      </div>
      <Section>
        {(list.data ?? []).map((e) => (
          <Row key={e.itemId} icon="list" title={e.itemName}
            sub={[[e.manufacturer, e.model].filter(Boolean).join(' ') || null, e.roomName, e.manuals ? `${e.manuals} ${e.manuals === 1 ? 'Anleitung' : 'Anleitungen'}` : 'keine Anleitung', e.care?.care ? 'Pflegehinweis' : null].filter(Boolean).join(' · ')}
            onClick={() => open(e.itemId)} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">{all ? 'Noch keine Gegenstände im Inventar' : 'Noch keine Anleitungen hinterlegt'}</span>} chevron={false} />}
      </Section>
    </>
  );
}

/** Abschnitt in der Gegenstandsansicht: Anleitung, Pflege und Kundendienst. */
export function ItemManuals({ item }: { item: Item }) {
  const { app, tick } = useApp();
  const care = useAsync(() => app.manuals.care(item.id), [tick, item.id]);
  const [edit, setEdit] = useState(false);
  const c = care.data;
  return (
    <>
      <Attachments entityType="item" entityId={item.id} relation="anleitung" only title="Bedienungsanleitung" defaultCategory="anleitung" />
      <Section title="Pflege & Kundendienst">
        {c?.care && <Row title="Pflegehinweise" sub={<span style={{ whiteSpace: 'pre-wrap' }}>{c.care}</span>} chevron={false} />}
        {c?.support_phone && <a className="row" href={`tel:${c.support_phone.replace(/[^\d+]/g, '')}`} style={{ color: 'var(--accent)' }}>Kundendienst anrufen: {c.support_phone}</a>}
        {c?.support_url && <a className="row" href={c.support_url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }}>Support-Seite öffnen</a>}
        {c?.manual_url && <a className="row" href={c.manual_url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }}>Anleitung beim Hersteller</a>}
        <div className="row"><button type="button" className="chip" onClick={() => setEdit(true)}>{c ? 'Bearbeiten' : 'Pflegehinweise eintragen'}</button></div>
      </Section>
      {edit && care.data !== undefined && <CareSheet itemId={item.id} c={c ?? null} onClose={() => setEdit(false)} />}
    </>
  );
}

function CareSheet({ itemId, c, onClose }: { itemId: string; c: { care: string | null; support_phone: string | null; support_url: string | null; manual_url: string | null; version: number } | null; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [care, setCare] = useState(c?.care ?? '');
  const [phone, setPhone] = useState(c?.support_phone ?? '');
  const [url, setUrl] = useState(c?.support_url ?? '');
  const [manualUrl, setManualUrl] = useState(c?.manual_url ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try { await app.manuals.saveCare(itemId, { care, supportPhone: phone, supportUrl: url, manualUrl }, c?.version); refresh(); toast('Gespeichert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Pflege & Kundendienst" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="cc">Pflegehinweise</label><textarea id="cc" className="input" rows={4} placeholder="z. B. Flusensieb monatlich reinigen, Trommelreinigung 60 °C" value={care} onChange={(e) => setCare(e.target.value)} /></div>
        <div className="field"><label htmlFor="cp">Kundendienst Telefon</label><input id="cp" className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        <div className="field"><label htmlFor="cu">Support-Seite</label><input id="cu" className="input" inputMode="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
        <div className="field"><label htmlFor="cm">Anleitung beim Hersteller (Link)</label><input id="cm" className="input" inputMode="url" placeholder="https://…" value={manualUrl} onChange={(e) => setManualUrl(e.target.value)} /></div>
        <p className="small muted">Links öffnen sich nur, wenn du sie antippst; MyHome ruft nichts selbst ab.</p>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}
