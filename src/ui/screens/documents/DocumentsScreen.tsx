import { useState, useEffect } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { DOCUMENT_CATEGORY_LABEL, RELATION_LABEL, type DocumentInfo } from '../../../core/documents';
import { registeredTables } from '../../../core/repo/entityStore';
import { formatBytes } from '../../../platform/storage';
import { AddDocumentSheet, DocumentPreview, OcrButton, docIcon, docSub, pickDocument, type PickedFile } from './parts';

let pendingOpen: string | null = null;
/** Öffnet beim nächsten Anzeigen der Ablage direkt dieses Dokument (z. B. aus der Suche). */
export function openDocumentNext(id: string) { pendingOpen = id; }

/** Dokumentablage (Modul 27): verschlüsselt, einmal gespeichert, mehrfach verknüpft. */
export function DocumentsScreen() {
  const { app, tick, pop, toast } = useApp();
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(() => pendingOpen);
  // Erst nach dem Einblenden zurücksetzen: ein verworfener Render (z. B. Nachladen) darf das Ziel nicht verlieren.
  useEffect(() => { pendingOpen = null; }, []);
  const [add, setAdd] = useState<{ picked: PickedFile; camera: boolean } | null>(null);
  const list = useAsync(() => app.documents.list({ category: category || null }), [tick, category]);
  const usage = useAsync(() => app.documents.usage(), [tick]);
  const all = list.data ?? [];
  const items = all.filter((d) => !q || `${d.title} ${d.ocr_text ?? ''}`.toLowerCase().includes(q.toLowerCase()));

  if (openId) return <DocumentView id={openId} onBack={() => setOpenId(null)} />;

  async function pick(camera: boolean) {
    try { const p = await pickDocument(camera); if (p) setAdd({ picked: p, camera }); } catch (e) { toast((e as Error).message); }
  }

  return (
    <>
      <TopBar title="Dokumente" onBack={pop} />
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn" onClick={() => void pick(true)}><Icon name="plus" size={18} /> Foto aufnehmen</button>
        <button className="btn secondary" onClick={() => void pick(false)}>Datei wählen</button>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="input" style={{ flex: 1 }} placeholder="Titel oder Stichwort" aria-label="Dokumente filtern" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ flex: 1 }} aria-label="Nach Kategorie filtern" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Alle Kategorien</option>
          {Object.entries(DOCUMENT_CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {list.data && all.length === 0 && !category && <p className="muted">Rechnungen, Verträge, Policen, Garantiebelege: als Foto oder PDF. Alles wird auf dem iPhone verschlüsselt gespeichert und ist im Backup enthalten.</p>}
      {items.length > 0 && <Section title={`${items.length} Dokument${items.length === 1 ? '' : 'e'}`}>{items.map((d) => <Row key={d.id} icon={docIcon(d.mime)} title={d.title} sub={`${docSub(d)}${d.links ? ` · ${d.links}× verknüpft` : ''}`} onClick={() => setOpenId(d.id)} />)}</Section>}
      {list.data && all.length > 0 && items.length === 0 && <p className="muted">Keine Treffer.</p>}
      {usage.data && usage.data.count > 0 && <p className="footnote">{usage.data.count} Dokumente, {formatBytes(usage.data.bytes)} verschlüsselt gespeichert. Fotos werden verkleinert und ohne Ortsdaten abgelegt.</p>}
      {add && <AddDocumentSheet picked={add.picked} camera={add.camera} onClose={() => setAdd(null)} onAdded={(id) => setOpenId(id)} />}
    </>
  );
}

function DocumentView({ id, onBack }: { id: string; onBack: () => void }) {
  const { app, tick, refresh, toast, push } = useApp();
  const doc = useAsync(() => app.documents.get(id), [tick, id]);
  const links = useAsync(async () => {
    const tables = Object.fromEntries(registeredTables());
    return Promise.all((await app.documents.linksOf(id)).map(async (l) => {
      const spec = tables[l.entity_type];
      const row = spec ? await app.store.get<Record<string, unknown>>(l.entity_type, l.entity_id) : null;
      return { ...l, label: spec?.label ?? l.entity_type, module: spec?.module, title: row ? String(row[spec!.titleField] ?? '') : '(gelöscht)', deleted: !row || !!row.deleted_at };
    }));
  }, [tick, id]);
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  const d = doc.data;
  if (doc.data === null) return <><TopBar title="Dokument" large={false} onBack={onBack} backLabel="Dokumente" /><p className="muted">Nicht gefunden.</p></>;
  if (!d) return <TopBar title="Dokument" large={false} onBack={onBack} backLabel="Dokumente" />;
  return (
    <>
      <TopBar title={d.title} large={false} onBack={onBack} backLabel="Dokumente"
        right={<button className="iconbtn" onClick={() => setEdit(true)} aria-label="Dokument bearbeiten"><Icon name="edit" size={20} /></button>} />
      <DocumentPreview id={id} />
      <Section title="Angaben">
        <Row title="Kategorie" right={DOCUMENT_CATEGORY_LABEL[d.category ?? 'sonstiges']} chevron={false} />
        {d.issued_at && <Row title="Datum" right={fmtDate(d.issued_at)} chevron={false} />}
        <Row title="Größe" right={formatBytes(d.size)} chevron={false} />
        <Row title="Hinzugefügt" right={fmtDate(d.created_at.slice(0, 10))} chevron={false} />
        {d.ocr_text && <Row title="Stichworte" sub={d.ocr_text} chevron={false} />}
      </Section>
      <Section title="Verknüpft mit">
        {(links.data ?? []).length === 0 && <div className="row muted">Noch nicht verknüpft. Belege hängst du direkt an Buchungen oder Verträgen an.</div>}
        {(links.data ?? []).map((l) => (
          <Row key={l.entity_type + l.entity_id} title={l.title || l.label} sub={`${l.label} · ${RELATION_LABEL[l.relation] ?? l.relation}${l.deleted ? ' · im Papierkorb' : ''}`}
            onClick={l.module && l.module !== 'core' ? () => push({ kind: 'module', id: l.module! }) : undefined} />
        ))}
      </Section>
      <button className="btn danger" onClick={() => setDel(true)}><Icon name="trash" size={18} /> Löschen</button>
      <p className="footnote">Gespeichert mit eigenem Schlüssel, verschlüsselt mit AES-256. „Öffnen / Teilen“ erzeugt eine unverschlüsselte Kopie außerhalb der App.</p>
      {edit && <EditSheet d={d} onClose={() => setEdit(false)} />}
      {del && (
        <Sheet label="Dokument löschen?" onClose={() => setDel(false)}>
          <p className="small">„{d.title}“ kommt in den Papierkorb{d.links ? ` und hängt dann nicht mehr an ${d.links} Eintrag/Einträgen` : ''}. Nach 30 Tagen wird die Datei endgültig gelöscht.</p>
          <button className="btn danger" onClick={async () => { await app.documents.delete(id); refresh(); toast('Gelöscht (Papierkorb)'); onBack(); }}>In den Papierkorb</button>
        </Sheet>
      )}
    </>
  );
}

function EditSheet({ d, onClose }: { d: DocumentInfo; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState(d.title);
  const [category, setCategory] = useState(d.category ?? 'sonstiges');
  const [issued, setIssued] = useState(d.issued_at ?? '');
  const [text, setText] = useState(d.ocr_text ?? '');
  const [err, setErr] = useState('');
  async function save() {
    try { await app.documents.update(d.id, { title, category, issuedAt: issued || null, text }, d.version); refresh(); toast('Gespeichert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Dokument bearbeiten" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="et">Titel</label><input id="et" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="field"><label htmlFor="ek">Kategorie</label>
          <select id="ek" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(DOCUMENT_CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        <div className="field"><label htmlFor="ed">Datum des Dokuments</label><input id="ed" className="input" type="date" value={issued} onChange={(e) => setIssued(e.target.value)} /></div>
        <div className="field"><label htmlFor="ex">Stichworte für die Suche</label><textarea id="ex" className="input" rows={text.length > 80 ? 6 : 3} value={text} onChange={(e) => setText(e.target.value)} /></div>
        <OcrButton mime={d.mime} getImage={async () => { const r = await app.documents.read(d.id); return new Blob([r.bytes as BlobPart], { type: d.mime }); }} onText={(t) => setText((prev) => (prev.trim() ? `${prev.trim()}\n${t}` : t))} />
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}
