import { useEffect, useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { KIND_LABEL, telHref, type Entry, type EntryKind } from '../../../modules/emergency/emergency';

/** Notfallzentrale (Modul 28). Nur nach Entsperren lesbar (E-09); Notfallblatt zum Ausdrucken für den Zettel am Kühlschrank. */
export function EmergencyScreen() {
  const { app, tick, pop, refresh } = useApp();
  const list = useAsync(() => app.emergency.list(), [tick]);
  const lease = useAsync(async () => (app.registry.isEnabled('home.lease') ? app.lease.current(localToday()) : null), [tick]);
  const home = useAsync(() => (app.registry.isEnabled('home.inventory') ? app.inventory.current() : Promise.resolve(null)), [tick]);
  const [edit, setEdit] = useState<Entry | EntryKind | null>(null);
  const [sorting, setSorting] = useState(false);

  // Beim ersten Öffnen Vorschläge anlegen (bundesweite Notrufnummern, leere Ortsangaben).
  useEffect(() => {
    if (list.data && list.data.length === 0) void app.emergency.seedDefaults().then((n) => { if (n) refresh(); });
  }, [list.data, app, refresh]);

  const groups: EntryKind[] = ['kontakt', 'ort', 'info'];
  const all = list.data ?? [];
  const c = lease.data;
  return (
    <>
      <TopBar title="Notfall" onBack={pop}
        right={<button className="iconbtn no-print" onClick={() => window.print()} aria-label="Notfallblatt drucken oder als PDF sichern"><Icon name="backup" size={20} /></button>} />
      <p className="print-only small">MyHome · Notfallblatt{home.data ? ` · ${home.data.name}${home.data.address ? `, ${home.data.address}` : ''}` : ''} · Stand {fmtDate(localToday())}</p>
      <a className="btn danger no-print" href="tel:112" style={{ textAlign: 'center', textDecoration: 'none' }}>112 anrufen</a>
      {home.data?.address && <p className="small no-print">Deine Adresse für den Notruf: <strong>{home.data.address}</strong></p>}
      {groups.map((k) => (
        <Section key={k} title={KIND_LABEL[k]}>
          {all.filter((e) => e.kind === k).map((e, i, arr) => (
            // Kein Link/Knopf im Knopf: Eintrag (zum Bearbeiten) und Anruf-/Sortierknöpfe nebeneinander.
            <div key={e.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
              <button type="button" style={{ all: 'unset', flex: 1, cursor: sorting ? 'default' : 'pointer' }} disabled={sorting} onClick={() => setEdit(e)} aria-label={`${e.title} bearbeiten`}>
                <span className="title" style={{ display: 'block' }}>{e.title}</span>
                <span className="sub small muted" style={{ display: 'block' }}>{[e.phone, e.detail].filter(Boolean).join(' · ') || (k === 'ort' ? 'Ort noch nicht eingetragen' : '')}</span>
              </button>
              {sorting ? (
                <span className="row" style={{ gap: 4, padding: 0 }}>
                  <button type="button" className="iconbtn" disabled={i === 0} aria-label={`${e.title} nach oben`} onClick={async () => { await app.emergency.move(e.id, -1); refresh(); }} style={{ transform: 'rotate(90deg)' }}><Icon name="back" size={18} /></button>
                  <button type="button" className="iconbtn" disabled={i === arr.length - 1} aria-label={`${e.title} nach unten`} onClick={async () => { await app.emergency.move(e.id, 1); refresh(); }} style={{ transform: 'rotate(-90deg)' }}><Icon name="back" size={18} /></button>
                </span>
              ) : e.phone ? <a className="chip no-print" href={telHref(e.phone)} aria-label={`${e.title} anrufen`}>Anrufen</a> : null}
            </div>
          ))}
          {k === 'kontakt' && c && (
            <>
              <Row title={`Vermieter: ${c.landlord}`} sub={c.landlord_contact ?? 'aus „Mietwohnung“'} chevron={false} />
              {c.manager && <Row title={`Hausverwaltung: ${c.manager}`} sub={c.manager_contact ?? 'aus „Mietwohnung“'} chevron={false} />}
            </>
          )}
          <div className="row no-print"><button type="button" className="chip" onClick={() => setEdit(k)}>Hinzufügen</button></div>
        </Section>
      ))}
      <div className="row no-print" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className={`chip ${sorting ? 'on' : ''}`} aria-pressed={sorting} onClick={() => setSorting(!sorting)}>{sorting ? 'Fertig' : 'Reihenfolge ändern'}</button>
        <button type="button" className="chip" onClick={() => window.print()}>Notfallblatt drucken oder als PDF</button>
      </div>
      <p className="footnote no-print">Die Notfallzentrale ist wie alles in MyHome verschlüsselt und erst nach dem Entsperren lesbar. Für Gäste oder den Fall, dass das iPhone gesperrt ist: Notfallblatt ausdrucken und gut sichtbar aufhängen. Die 112 erreichst du auch vom Sperrbildschirm über „Notruf“.</p>
      {edit && <EntrySheet e={typeof edit === 'string' ? undefined : edit} kind={typeof edit === 'string' ? edit : edit.kind} onClose={() => setEdit(null)} />}
    </>
  );
}

function EntrySheet({ e, kind, onClose }: { e?: Entry; kind: EntryKind; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [k, setK] = useState<EntryKind>(kind);
  const [title, setTitle] = useState(e?.title ?? '');
  const [phone, setPhone] = useState(e?.phone ?? '');
  const [detail, setDetail] = useState(e?.detail ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try {
      const i = { kind: k, title, phone, detail };
      if (e) await app.emergency.update(e.id, i, e.version); else await app.emergency.create(i);
      refresh(); toast('Gespeichert'); onClose();
    } catch (x) { setErr((x as Error).message); }
  }
  return (
    <Sheet label={e ? 'Notfalleintrag bearbeiten' : 'Notfalleintrag hinzufügen'} onClose={onClose}>
      <form onSubmit={(ev) => { ev.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="ek">Gruppe</label>
          <select id="ek" className="input" value={k} onChange={(ev) => setK(ev.target.value as EntryKind)}>
            {(Object.keys(KIND_LABEL) as EntryKind[]).map((x) => <option key={x} value={x}>{KIND_LABEL[x]}</option>)}
          </select></div>
        <div className="field"><label htmlFor="et">Bezeichnung</label><input id="et" className="input" placeholder={k === 'ort' ? 'z. B. Sicherungskasten' : 'z. B. Hausärztin, Schlüsseldienst, Nachbar'} value={title} onChange={(ev) => setTitle(ev.target.value)} /></div>
        <div className="field"><label htmlFor="ep">Telefon</label><input id="ep" className="input" inputMode="tel" value={phone} onChange={(ev) => setPhone(ev.target.value)} /></div>
        <div className="field"><label htmlFor="ed">{k === 'ort' ? 'Wo genau?' : 'Details'}</label><textarea id="ed" className="input" rows={2} placeholder={k === 'ort' ? 'z. B. Flur links hinter der Garderobe' : ''} value={detail} onChange={(ev) => setDetail(ev.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
        {e && <button type="button" className="btn secondary" style={{ marginTop: 8 }} onClick={async () => { await app.emergency.delete(e.id); refresh(); toast('Gelöscht (im Papierkorb)'); onClose(); }}>Löschen</button>}
      </form>
    </Sheet>
  );
}
