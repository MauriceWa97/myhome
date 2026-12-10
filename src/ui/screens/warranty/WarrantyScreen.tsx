import { useState, useEffect } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, parseEuroInput, type Money } from '../../../core/money';
import { GUARANTEE_KIND_LABEL, type Coverage, type Guarantee, type GuaranteeKind, type Statutory } from '../../../modules/warranty/warranty';
import type { Item } from '../../../modules/inventory/inventory';
import { moneyInput } from '../finance/forms';
import { openItemNext } from '../inventory/InventoryScreen';

let pendingOpen: string | null = null;
/** Öffnet beim nächsten Anzeigen direkt diese Garantie oder Gewährleistung. */
export function openCoverageNext(id: string) { pendingOpen = id; }

const typeLabel = (c: Coverage) => (c.type === 'garantie' ? GUARANTEE_KIND_LABEL[c.kind] : 'Gewährleistung');
const STATE_BADGE: Record<Coverage['state'], { text: string; cls: string }> = {
  laeuft: { text: 'läuft', cls: 'ok' }, 'endet-bald': { text: 'endet bald', cls: 'warn' }, abgelaufen: { text: 'abgelaufen', cls: '' }, beginnt: { text: 'beginnt später', cls: '' },
};

function coverageSub(c: Coverage): string {
  return [
    `bis ${fmtDate(c.end)}${c.manual_end ? ' (korrigiert)' : ''}`,
    c.type === 'gewaehrleistung' && c.reversalActive ? `Beweislastumkehr bis ${fmtDate(c.reversalEnd)}` : null,
    c.type === 'garantie' && c.registration_required && !c.registered_on ? 'noch nicht registriert' : null,
  ].filter(Boolean).join(' · ');
}

/** Garantie & Gewährleistung (Modul 12). */
export function WarrantyScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const list = useAsync(() => app.warranty.list(today), [tick]);
  const [openId, setOpenId] = useState<string | null>(() => pendingOpen);
  // Erst nach dem Einblenden zurücksetzen: ein verworfener Render (z. B. Nachladen) darf das Ziel nicht verlieren.
  useEffect(() => { pendingOpen = null; }, []);
  const [showExpired, setShowExpired] = useState(false);
  const all = list.data ?? [];
  const soon = all.filter((c) => c.state === 'endet-bald');
  const running = all.filter((c) => c.state === 'laeuft' || c.state === 'beginnt');
  const expired = all.filter((c) => c.state === 'abgelaufen');
  const row = (c: Coverage & { itemName: string }) => (
    <Row key={c.id} icon={c.type === 'garantie' ? 'shield' : 'check'} title={<>{c.itemName} <span className={`badge ${STATE_BADGE[c.state].cls}`} style={{ marginLeft: 6 }}>{typeLabel(c)}</span></>}
      sub={coverageSub(c)} onClick={() => setOpenId(c.id)} />
  );
  return (
    <>
      <TopBar title="Garantie & Gewährleistung" onBack={pop} />
      <div className="card small">
        <strong>Gewährleistung</strong> ist dein gesetzliches Recht gegenüber dem Verkäufer (2 Jahre ab Übergabe). <strong>Garantie</strong> ist ein freiwilliges Versprechen, meist vom Hersteller, mit eigenen Bedingungen. Beides läuft unabhängig voneinander.
      </div>
      {list.data && all.length === 0 && <p className="muted">Noch nichts eingetragen. Öffne im Inventar einen Gegenstand und trage dort Gewährleistung oder Garantie ein; bei der Übernahme aus einer Bestellung geht das automatisch.</p>}
      {soon.length > 0 && <Section title="Endet in den nächsten 30 Tagen">{soon.map(row)}</Section>}
      {running.length > 0 && <Section title="Läuft">{running.map(row)}</Section>}
      {expired.length > 0 && (
        <Section title="Abgelaufen">
          {showExpired ? expired.map(row) : <Row title={`${expired.length} abgelaufene anzeigen`} onClick={() => setShowExpired(true)} chevron={false} />}
        </Section>
      )}
      <p className="footnote">Fristen sind eine Orientierung nach BGB und den von dir eingetragenen Daten, keine Rechtsberatung. Sie erscheinen im Kalender und in der Kalenderdatei.</p>
      {openId && <CoverageSheet id={openId} onClose={() => setOpenId(null)} showItemLink />}
    </>
  );
}

/** Abschnitt in der Gegenstandsansicht. */
export function ItemWarranties({ item }: { item: Item }) {
  const { app, tick } = useApp();
  const today = localToday();
  const data = useAsync(() => app.warranty.forItem(item.id, today), [tick, item.id]);
  const [sheet, setSheet] = useState<{ kind: 'open'; id: string } | { kind: 'guarantee' } | { kind: 'statutory' } | null>(null);
  const list: Coverage[] = [...(data.data?.statutory ?? []), ...(data.data?.guarantees ?? [])];
  const gone = item.status === 'verkauft' || item.status === 'entsorgt';
  return (
    <Section title="Garantie & Gewährleistung">
      {list.map((c) => <Row key={c.id} icon={c.type === 'garantie' ? 'shield' : 'check'} title={<>{typeLabel(c)} <span className={`badge ${STATE_BADGE[c.state].cls}`} style={{ marginLeft: 6 }}>{STATE_BADGE[c.state].text}</span></>} sub={coverageSub(c)} onClick={() => setSheet({ kind: 'open', id: c.id })} />)}
      {data.data && list.length === 0 && <Row title={<span className="muted">Nichts eingetragen</span>} chevron={false} />}
      {!gone && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {(data.data?.statutory.length ?? 0) === 0 && <button type="button" className="chip" onClick={() => setSheet({ kind: 'statutory' })}>Gewährleistung eintragen</button>}
          <button type="button" className="chip" onClick={() => setSheet({ kind: 'guarantee' })}>Garantie eintragen</button>
        </div>
      )}
      {sheet?.kind === 'open' && <CoverageSheet id={sheet.id} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'guarantee' && <GuaranteeSheet itemId={item.id} item={item} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'statutory' && <StatutorySheet itemId={item.id} item={item} onClose={() => setSheet(null)} />}
    </Section>
  );
}

function CoverageSheet({ id, onClose, showItemLink }: { id: string; onClose: () => void; showItemLink?: boolean }) {
  const { app, tick, push, refresh, toast } = useApp();
  const today = localToday();
  const q = useAsync(() => app.warranty.coverage(id, today), [tick, id]);
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const c = q.data;
  if (q.error) return <Sheet label="Nicht gefunden" onClose={onClose}><p className="muted">Der Eintrag wurde gelöscht.</p></Sheet>;
  if (!c) return null;
  if (mode === 'edit') return c.type === 'garantie' ? <GuaranteeSheet itemId={c.item_id} g={c} onClose={onClose} /> : <StatutorySheet itemId={c.item_id} s={c} onClose={onClose} />;
  return (
    <Sheet label={`${typeLabel(c)}: ${c.label}`} onClose={onClose}>
      <div className="card">
        <div className="small muted">{STATE_BADGE[c.state].text}</div>
        <div style={{ fontSize: 20, fontWeight: 600 }} data-testid="deckung-ende">bis {fmtDate(c.end)}</div>
        {c.type === 'gewaehrleistung' && <div className="small muted">Beweislastumkehr bis {fmtDate(c.reversalEnd)}</div>}
        {c.daysLeft >= 0 && <div className="small muted">noch {c.daysLeft} Tage</div>}
      </div>
      <Section title="So berechnet">
        <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>{c.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      </Section>
      {c.type === 'garantie' && (
        <Section title="Angaben">
          {c.provider && <Row title="Garantiegeber" right={c.provider} chevron={false} />}
          {c.cost && <Row title="Kosten" right={<span className="num">{formatMoney(c.cost)}</span>} chevron={false} />}
          {c.registration_required ? <Row title="Registrierung" right={c.registered_on ? `am ${fmtDate(c.registered_on)}` : 'ausstehend'} chevron={false} /> : null}
          {c.conditions && <Row title="Bedingungen" sub={c.conditions} chevron={false} />}
          {c.notes && <Row title="Notizen" sub={c.notes} chevron={false} />}
        </Section>
      )}
      {c.type === 'gewaehrleistung' && (c.seller || c.notes || c.is_used) ? (
        <Section title="Angaben">
          {c.seller && <Row title="Verkäufer" right={c.seller} chevron={false} />}
          {c.is_used ? <Row title="Gebrauchte Ware" right="ja" chevron={false} /> : null}
          {c.notes && <Row title="Notizen" sub={c.notes} chevron={false} />}
        </Section>
      ) : null}
      {c.type === 'gewaehrleistung' && <p className="small muted">Ansprechpartner ist der Verkäufer, nicht der Hersteller. Melde Mängel schriftlich und bewahre den Kaufbeleg auf.</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={() => setMode('edit')}>Bearbeiten oder korrigieren</button>
        {c.type === 'garantie' && c.registration_required && !c.registered_on && <button type="button" className="chip" onClick={async () => { await app.warranty.markRegistered(c.id, today); refresh(); toast('Registrierung eingetragen'); }}>Heute registriert</button>}
        {showItemLink && <button type="button" className="chip" onClick={() => { openItemNext(c.item_id); onClose(); push({ kind: 'module', id: 'home.inventory' }); }}>Zum Gegenstand</button>}
      </div>
      {mode === 'delete' ? (
        <button className="btn danger" onClick={async () => { if (c.type === 'garantie') await app.warranty.deleteGuarantee(c.id); else await app.warranty.deleteStatutory(c.id); refresh(); toast('Gelöscht (Papierkorb)'); onClose(); }}>Wirklich löschen</button>
      ) : <button className="btn secondary" onClick={() => setMode('delete')}><Icon name="trash" size={18} /> Löschen</button>}
    </Sheet>
  );
}

function parseAmount(s: string): Money | null | 'fehler' {
  if (!s.trim()) return null;
  try { const m = parseEuroInput(s); return m.minor < 0n ? 'fehler' : m; } catch { return 'fehler'; }
}

function CorrectionFields({ end, setEnd, note, setNote, computed }: { end: string; setEnd: (v: string) => void; note: string; setNote: (v: string) => void; computed?: string }) {
  return (
    <details open={!!end}>
      <summary className="small">Ende manuell korrigieren{computed ? ` (berechnet: ${fmtDate(computed)})` : ''}</summary>
      <div style={{ display: 'flex', gap: 8 }}>
        <div className="field" style={{ flex: 1 }}><label htmlFor="ce">Korrigiertes Ende</label><input id="ce" className="input" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        <div className="field" style={{ flex: 2 }}><label htmlFor="cn">Woher stammt das Datum?</label><input id="cn" className="input" placeholder="z. B. Garantiezertifikat" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
    </details>
  );
}

function GuaranteeSheet({ itemId, item, g, onClose }: { itemId: string; item?: Item; g?: Guarantee; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [kind, setKind] = useState<GuaranteeKind>(g?.kind ?? 'hersteller');
  const [provider, setProvider] = useState(g?.provider ?? item?.manufacturer ?? '');
  const [start, setStart] = useState(g?.start_date ?? item?.purchase_date ?? localToday());
  const [years, setYears] = useState(g ? String(g.months % 12 === 0 ? g.months / 12 : '') : '2');
  const [months, setMonths] = useState(g && g.months % 12 !== 0 ? String(g.months) : '');
  const [reg, setReg] = useState(!!g?.registration_required);
  const [registeredOn, setRegisteredOn] = useState(g?.registered_on ?? '');
  const [cost, setCost] = useState(g?.cost ? moneyInput(g.cost) : '');
  const [conditions, setConditions] = useState(g?.conditions ?? '');
  const [notes, setNotes] = useState(g?.notes ?? '');
  const [end, setEnd] = useState(g?.manual_end ?? '');
  const [note, setNote] = useState(g?.manual_note ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const m = months.trim() ? Number(months) : Number(years.replace(',', '.')) * 12;
    const c = parseAmount(cost);
    if (c === 'fehler') { setErr('Kosten bitte als Euro-Betrag eingeben'); return; }
    const input = { kind, provider, startDate: start, months: m, registrationRequired: reg, registeredOn: reg ? registeredOn || null : null, cost: c, conditions, notes, manualEnd: end || null, manualNote: note };
    try {
      if (g) await app.warranty.updateGuarantee(g.id, input, g.version); else await app.warranty.createGuarantee(itemId, input);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={g ? 'Garantie bearbeiten' : 'Garantie eintragen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="gk">Art</label>
          <select id="gk" className="input" value={kind} onChange={(e) => setKind(e.target.value as GuaranteeKind)}>
            {Object.entries(GUARANTEE_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        <div className="field"><label htmlFor="gp">Garantiegeber</label><input id="gp" className="input" placeholder="z. B. Hersteller" value={provider} onChange={(e) => setProvider(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 2 }}><label htmlFor="gs">Beginn</label><input id="gs" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="gy">Jahre</label><input id="gy" className="input" inputMode="numeric" value={years} onChange={(e) => { setYears(e.target.value); setMonths(''); }} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="gm">oder Monate</label><input id="gm" className="input" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} /></div>
        </div>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={reg} onChange={(e) => setReg(e.target.checked)} /> Gilt nur nach Registrierung</label>
        {reg && <div className="field"><label htmlFor="gr">Registriert am</label><input id="gr" className="input" type="date" value={registeredOn} onChange={(e) => setRegisteredOn(e.target.value)} /></div>}
        {kind === 'verlaengert' && <div className="field"><label htmlFor="gc">Kosten in €</label><input id="gc" className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></div>}
        <div className="field"><label htmlFor="gb">Bedingungen (kurz)</label><textarea id="gb" className="input" rows={2} placeholder="z. B. nur Motor, Kaufbeleg nötig" value={conditions} onChange={(e) => setConditions(e.target.value)} /></div>
        <div className="field"><label htmlFor="gn">Notizen</label><input id="gn" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <CorrectionFields end={end} setEnd={setEnd} note={note} setNote={setNote} computed={g?.computedEnd} />
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function StatutorySheet({ itemId, item, s, onClose }: { itemId: string; item?: Item; s?: Statutory; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [seller, setSeller] = useState(s?.seller ?? item?.seller ?? '');
  const [handover, setHandover] = useState(s?.handover_date ?? item?.received_on ?? item?.purchase_date ?? localToday());
  const [used, setUsed] = useState(!!s?.is_used);
  const [short, setShort] = useState(s?.months === 12);
  const [notes, setNotes] = useState(s?.notes ?? '');
  const [end, setEnd] = useState(s?.manual_end ?? '');
  const [note, setNote] = useState(s?.manual_note ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const input = { seller, handoverDate: handover, isUsed: used, months: (used && short ? 12 : 24) as 12 | 24, notes, manualEnd: end || null, manualNote: note };
    try {
      if (s) await app.warranty.updateStatutory(s.id, input, s.version); else await app.warranty.createStatutory(itemId, input);
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={s ? 'Gewährleistung bearbeiten' : 'Gewährleistung eintragen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p className="small muted">Gilt beim Kauf von einem Händler oder Unternehmen. Bei Privatkauf ist sie meist ausgeschlossen.</p>
        <div className="field"><label htmlFor="ss">Verkäufer</label><input id="ss" className="input" value={seller} onChange={(e) => setSeller(e.target.value)} /></div>
        <div className="field"><label htmlFor="sh">Übergabe (Lieferung oder Mitnahme)</label><input id="sh" className="input" type="date" value={handover} onChange={(e) => setHandover(e.target.value)} /></div>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={used} onChange={(e) => { setUsed(e.target.checked); if (!e.target.checked) setShort(false); }} /> Gebrauchte Ware</label>
        {used && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={short} onChange={(e) => setShort(e.target.checked)} /> Verkäufer hat auf 1 Jahr verkürzt</label>}
        <div className="field"><label htmlFor="sn">Notizen</label><input id="sn" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <CorrectionFields end={end} setEnd={setEnd} note={note} setNote={setNote} computed={s?.computedEnd} />
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}
