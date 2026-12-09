import { useEffect, useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { DOCUMENT_CATEGORY_LABEL, DOCUMENT_MIME, type DocumentInfo } from '../../../core/documents';
import { pickFile, saveFile } from '../../../platform/files';
import { prepareImage } from '../../../platform/image';
import { recognizeText } from '../../../platform/ocr';
import { formatBytes } from '../../../platform/storage';

export const ACCEPT = 'application/pdf,image/*,text/plain';

export interface PickedFile { bytes: Uint8Array; mime: string; name: string; reduced: boolean; originalSize: number }

/** Datei wählen bzw. Foto aufnehmen; Fotos werden verkleinert und ohne Ortsdaten gespeichert. */
export async function pickDocument(camera: boolean): Promise<PickedFile | null> {
  const f = await pickFile(camera ? 'image/*' : ACCEPT, camera ? 'environment' : undefined);
  if (!f) return null;
  const type = f.type || (f.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');
  if (type.startsWith('image/')) {
    const p = await prepareImage(f.type ? f : new Blob([await f.arrayBuffer()], { type }));
    return { bytes: p.bytes, mime: p.mime, name: f.name, reduced: p.changed, originalSize: f.size };
  }
  return { bytes: new Uint8Array(await f.arrayBuffer()), mime: type, name: f.name, reduced: false, originalSize: f.size };
}

export function defaultTitle(p: PickedFile, camera: boolean) {
  if (camera || /^image\d*\.(jpe?g|heic)$/i.test(p.name)) return `Foto ${localToday().split('-').reverse().join('.')}`;
  return p.name.replace(/\.[a-z0-9]{1,5}$/i, '');
}

export function docIcon(mime: string) { return mime === 'application/pdf' ? 'list' : mime.startsWith('image/') ? 'grid' : 'edit'; }

export function docSub(d: Pick<DocumentInfo, 'mime' | 'size' | 'category' | 'issued_at' | 'created_at'>) {
  return [DOCUMENT_CATEGORY_LABEL[d.category ?? 'sonstiges'], DOCUMENT_MIME[d.mime] ?? d.mime, formatBytes(d.size), fmtDate(d.issued_at ?? d.created_at.slice(0, 10))].filter(Boolean).join(' · ');
}

/** Entschlüsselt ein Dokument nur im Arbeitsspeicher und liefert eine temporäre Adresse. */
export function useDocumentUrl(id: string | null) {
  const { app } = useApp();
  const [state, setState] = useState<{ url: string; mime: string; bytes: Uint8Array; title: string } | { error: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let url: string | null = null;
    let cancelled = false;
    setState(null);
    app.documents.read(id).then(({ bytes, doc }) => {
      if (cancelled) return;
      url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: doc.mime }));
      setState({ url, mime: doc.mime, bytes, title: doc.title });
    }, (e: Error) => { if (!cancelled) setState({ error: e.message }); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [id, app]);
  return state;
}

export function fileNameFor(title: string, mime: string) {
  const ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/gif': 'gif', 'text/plain': 'txt' }[mime] ?? 'bin';
  return `${title.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80)}.${ext}`;
}

export function DocumentPreview({ id, compact }: { id: string; compact?: boolean }) {
  const { toast } = useApp();
  const s = useDocumentUrl(id);
  if (!s) return <p className="muted small">Wird entschlüsselt …</p>;
  if ('error' in s) return <div className="error" role="alert">{s.error}</div>;
  return (
    <>
      {s.mime.startsWith('image/') && <img src={s.url} alt={s.title} style={{ width: '100%', maxHeight: compact ? 260 : 520, objectFit: 'contain', borderRadius: 12, background: 'var(--bg-2)' }} />}
      {s.mime === 'application/pdf' && <iframe title={`Vorschau ${s.title}`} src={s.url} style={{ width: '100%', height: compact ? 300 : 520, border: 0, borderRadius: 12, background: '#fff' }} />}
      {s.mime === 'text/plain' && <pre className="card small" style={{ whiteSpace: 'pre-wrap', maxHeight: 300, overflow: 'auto' }}>{new TextDecoder().decode(s.bytes.subarray(0, 20000))}</pre>}
      <button className="btn secondary" onClick={async () => { const r = await saveFile(s.bytes, fileNameFor(s.title, s.mime), s.mime); if (r === 'heruntergeladen') toast('Unverschlüsselte Kopie gespeichert'); }}>
        <Icon name="backup" size={18} /> Öffnen / Teilen
      </button>
    </>
  );
}

/** „Text erkennen“: lokale Texterkennung für Fotos; Ergebnis landet editierbar im Stichwortfeld. */
export function OcrButton({ mime, getImage, onText }: { mime: string; getImage: () => Promise<Blob>; onText: (text: string) => void }) {
  const [state, setState] = useState<{ busy: boolean; status?: string; info?: string; error?: string }>({ busy: false });
  if (!mime.startsWith('image/')) return mime === 'application/pdf' ? <p className="small muted">Texterkennung gibt es für Fotos. Bei PDFs Text in der Vorschau markieren und kopieren.</p> : null;
  async function run() {
    setState({ busy: true, status: 'Lade Texterkennung' });
    try {
      const r = await recognizeText(await getImage(), (status, p) => setState({ busy: true, status: `${status} ${Math.round(p * 100)} %` }));
      if (!r.text) { setState({ busy: false, info: 'Kein Text erkannt.' }); return; }
      onText(r.text);
      setState({ busy: false, info: `Erkannt in ${(r.ms / 1000).toFixed(1).replace('.', ',')} s, Sicherheit ${r.confidence} %. Bitte prüfen.` });
    } catch (e) {
      setState({ busy: false, error: `Texterkennung fehlgeschlagen: ${(e as Error).message}` });
    }
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
      <button type="button" className="chip" disabled={state.busy} onClick={() => void run()} style={{ alignSelf: 'flex-start' }}>{state.busy ? 'Erkenne …' : 'Text erkennen'}</button>
      <span className="small muted" role="status" aria-live="polite">{state.busy ? state.status : state.info ?? ''}</span>
      {state.error && <span className="error small" role="alert">{state.error}</span>}
    </div>
  );
}

/** Neues Dokument erfassen (Metadaten), optional direkt verknüpft. */
export function AddDocumentSheet({ picked, camera, link, defaultCategory, onClose, onAdded }: {
  picked: PickedFile; camera: boolean; link?: { entityType: string; entityId: string; relation?: string }; defaultCategory?: string; onClose: () => void; onAdded?: (id: string) => void;
}) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState(defaultTitle(picked, camera));
  const [category, setCategory] = useState(defaultCategory ?? 'sonstiges');
  const [issued, setIssued] = useState('');
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const r = await app.documents.add({ bytes: picked.bytes, mime: picked.mime, title, category, issuedAt: issued || null, text }, link);
      refresh(); toast(r.duplicate ? 'Bereits vorhanden – verknüpft statt doppelt gespeichert' : 'Verschlüsselt gespeichert'); onClose(); onAdded?.(r.id);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet label="Dokument speichern" onClose={onClose}>
      <p className="small muted">{DOCUMENT_MIME[picked.mime] ?? picked.mime} · {formatBytes(picked.bytes.length)}{picked.reduced ? ` (verkleinert von ${formatBytes(picked.originalSize)}, ohne Ortsdaten)` : ''}</p>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="dt">Titel</label><input id="dt" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="field"><label htmlFor="dk">Kategorie</label>
          <select id="dk" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(DOCUMENT_CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        <div className="field"><label htmlFor="dd">Datum des Dokuments (optional)</label><input id="dd" className="input" type="date" value={issued} onChange={(e) => setIssued(e.target.value)} /></div>
        <div className="field"><label htmlFor="dx">Stichworte für die Suche (optional)</label><textarea id="dx" className="input" rows={text.length > 80 ? 5 : 2} placeholder="z. B. Händler, Seriennummer, Rechnungsnummer" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <OcrButton mime={picked.mime} getImage={async () => new Blob([picked.bytes as BlobPart], { type: picked.mime })} onText={(t) => setText((prev) => (prev.trim() ? `${prev.trim()}\n${t}` : t))} />
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={busy || !title.trim()}>{busy ? 'Wird verschlüsselt …' : 'Speichern'}</button>
      </form>
    </Sheet>
  );
}

/** Vorhandenes Dokument auswählen und verknüpfen. */
function PickExistingSheet({ link, onClose }: { link: { entityType: string; entityId: string; relation?: string }; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const list = useAsync(() => app.documents.list(), []);
  const [q, setQ] = useState('');
  const items = (list.data ?? []).filter((d) => !q || `${d.title} ${d.ocr_text ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Sheet label="Vorhandenes Dokument verknüpfen" onClose={onClose}>
      <input className="input" placeholder="Filtern" aria-label="Dokumente filtern" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="group" style={{ marginTop: 12 }}>
        {list.data && items.length === 0 && <div className="row muted">Keine Dokumente.</div>}
        {items.slice(0, 50).map((d) => (
          <Row key={d.id} icon={docIcon(d.mime)} title={d.title} sub={docSub(d)} onClick={async () => { await app.documents.link(d.id, link.entityType, link.entityId, link.relation); refresh(); toast('Verknüpft'); onClose(); }} />
        ))}
      </div>
    </Sheet>
  );
}

/** Belege/Unterlagen an einem Eintrag (Buchung, Vertrag …). */
export function Attachments({ entityType, entityId, relation = 'beleg', title = 'Belege', defaultCategory = 'rechnung', only = false, footer }: { entityType: string; entityId: string; relation?: string; title?: string; defaultCategory?: string; only?: boolean; footer?: string }) {
  const { app, tick, refresh, toast } = useApp();
  const docs = useAsync(() => app.documents.documentsFor(entityType, entityId), [tick, entityId]);
  const [add, setAdd] = useState<{ picked: PickedFile; camera: boolean } | null>(null);
  const [existing, setExisting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const link = { entityType, entityId, relation };
  async function pick(camera: boolean) {
    try { const p = await pickDocument(camera); if (p) setAdd({ picked: p, camera }); } catch (e) { toast((e as Error).message); }
  }
  const list = (docs.data ?? []).filter((d) => !only || d.relation === relation);
  const current = list.find((d) => d.id === open);
  return (
    <>
      <Section title={`${title}${list.length ? ` (${list.length})` : ''}`} footer={footer}>
        {list.map((d) => <Row key={d.id} icon={docIcon(d.mime)} title={d.title} sub={docSub(d)} onClick={() => setOpen(d.id)} />)}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="chip" onClick={() => void pick(true)}>Foto aufnehmen</button>
          <button type="button" className="chip" onClick={() => void pick(false)}>Datei wählen</button>
          <button type="button" className="chip" onClick={() => setExisting(true)}>Vorhandenes</button>
        </div>
      </Section>
      {add && <AddDocumentSheet picked={add.picked} camera={add.camera} link={link} defaultCategory={defaultCategory} onClose={() => setAdd(null)} />}
      {existing && <PickExistingSheet link={link} onClose={() => setExisting(false)} />}
      {current && (
        <Sheet label={current.title} onClose={() => setOpen(null)}>
          <p className="small muted">{docSub(current)}{current.links > 1 ? ` · auch an ${current.links - 1} weiteren Einträgen` : ''}</p>
          <DocumentPreview id={current.id} compact />
          <button className="btn secondary" onClick={async () => { await app.documents.unlink(current.id, entityType, entityId); refresh(); toast('Verknüpfung gelöst – das Dokument bleibt in der Ablage'); setOpen(null); }}>Verknüpfung lösen</button>
        </Sheet>
      )}
    </>
  );
}
