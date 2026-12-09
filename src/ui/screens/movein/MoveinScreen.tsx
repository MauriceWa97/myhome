import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { DAMAGE_LABEL, METER_LABEL, METER_UNIT, type DamageResp, type Handover, type MeterKind, type Project } from '../../../modules/movein/movein';
import { Attachments } from '../documents/parts';

type View = 'umzug' | 'uebergabe';
const dePlural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Einzugsplanung (Modul 10): Umzug mit Checkliste und Übergabeprotokolle. */
export function MoveinScreen() {
  const { pop } = useApp();
  const [view, setView] = useState<View>('umzug');
  return (
    <>
      <TopBar title="Umzug" onBack={pop} />
      <div className="row" style={{ gap: 8 }} role="group" aria-label="Bereich">
        <button type="button" className={`chip ${view === 'umzug' ? 'on' : ''}`} aria-pressed={view === 'umzug'} onClick={() => setView('umzug')}>Umzug</button>
        <button type="button" className={`chip ${view === 'uebergabe' ? 'on' : ''}`} aria-pressed={view === 'uebergabe'} onClick={() => setView('uebergabe')}>Übergabeprotokolle</button>
      </div>
      {view === 'umzug' ? <Projects /> : <Handovers />}
    </>
  );
}

function ResidenceSelect({ id, label, value, onChange, optional }: { id: string; label: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  const { app, tick } = useApp();
  const list = useAsync(() => app.inventory.residences(), [tick]);
  return (
    <div className="field"><label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {optional && <option value="">nicht angegeben</option>}
        {(list.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      {list.data && list.data.length === 0 && <p className="small muted">Lege Wohnungen im Inventar an (Inventar → Wohnung).</p>}
    </div>
  );
}

// ---------------- Umzug ----------------
function Projects() {
  const { app, tick } = useApp();
  const list = useAsync(() => app.movein.projects(), [tick]);
  const [create, setCreate] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <p className="muted small">Plane den Umzug mit einer Checkliste. Die Punkte landen als Aufgaben (Kategorie „Umzug“) in deinen Aufgaben, mit Terminen relativ zum Umzugstag.</p>
      <Section>
        {(list.data ?? []).map((p) => (
          <Row key={p.id} icon="box" title={p.title} sub={[`Umzug ${fmtDate(p.move_date)}`, p.toName ? `nach ${p.toName}` : null, p.status === 'abgeschlossen' ? 'abgeschlossen' : null].filter(Boolean).join(' · ')} onClick={() => setOpen(p.id)} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch kein Umzug geplant</span>} chevron={false} />}
      </Section>
      <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Umzug planen</button>
      {create && <ProjectSheet onClose={() => setCreate(false)} onCreated={setOpen} />}
      {open && list.data?.find((p) => p.id === open) && <ProjectView p={list.data.find((p) => p.id === open)!} onClose={() => setOpen(null)} />}
    </>
  );
}

function ProjectSheet({ p, onClose, onCreated }: { p?: Project; onClose: () => void; onCreated?: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState(p?.title ?? 'Umzug');
  const [date, setDate] = useState(p?.move_date ?? '');
  const [to, setTo] = useState(p?.to_residence_id ?? '');
  const [from, setFrom] = useState(p?.from_residence_id ?? '');
  const [notes, setNotes] = useState(p?.notes ?? '');
  const [checklist, setChecklist] = useState(true);
  const [err, setErr] = useState('');
  async function save() {
    try {
      const i = { title, moveDate: date, toResidenceId: to || null, fromResidenceId: from || null, notes };
      if (p) { await app.movein.updateProject(p.id, i, p.version); toast(p.move_date !== date ? 'Gespeichert, offene Punkte verschoben' : 'Gespeichert'); }
      else { const id = await app.movein.createProject(i, { checklist, today: localToday() }); toast(checklist ? 'Umzug mit Checkliste angelegt' : 'Umzug angelegt'); onCreated?.(id); }
      refresh(); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={p ? 'Umzug bearbeiten' : 'Umzug planen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="mpt">Bezeichnung</label><input id="mpt" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="field"><label htmlFor="mpd">Umzugstag</label><input id="mpd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <ResidenceSelect id="mpto" label="Neue Wohnung" value={to} onChange={setTo} optional />
        <ResidenceSelect id="mpfrom" label="Bisherige Wohnung" value={from} onChange={setFrom} optional />
        <div className="field"><label htmlFor="mpn">Notizen</label><textarea id="mpn" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {!p && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={checklist} onChange={(e) => setChecklist(e.target.checked)} /> Checkliste als Aufgaben anlegen</label>}
        {p && <p className="small muted">Änderst du den Umzugstag, verschieben sich alle offenen Checklistenpunkte mit.</p>}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function ProjectView({ p, onClose }: { p: Project; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const list = useAsync(() => app.movein.checklist(p.id), [tick, p.id]);
  const [edit, setEdit] = useState(false);
  const items = list.data ?? [];
  const done = items.filter((t) => t.status === 'erledigt').length;
  async function toggle(t: { id: string; status: string }) {
    if (t.status === 'offen') await app.tasks.complete(t.id, today); else await app.tasks.reopen(t.id);
    refresh();
  }
  return (
    <Sheet label={p.title} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{p.title}</h2>
      <p className="small muted">Umzug am {fmtDate(p.move_date)}{p.fromName ? ` · von ${p.fromName}` : ''}{p.toName ? ` · nach ${p.toName}` : ''}</p>
      {p.notes && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{p.notes}</p>}
      <Section title={`Checkliste (${done} von ${items.length} erledigt)`}>
        {items.map((t) => (
          <label key={t.id} className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={t.status === 'erledigt'} onChange={() => void toggle(t)} aria-label={t.title} />
            <span style={{ flex: 1 }}>
              <span style={t.status === 'erledigt' ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{t.title}</span>
              <span className="small muted" style={{ display: 'block' }}>{t.due_date ? `bis ${fmtDate(t.due_date)}` : ''}{t.status === 'offen' && t.due_date && t.due_date < today ? ' · überfällig' : ''}</span>
              {t.notes && <span className="small muted" style={{ display: 'block' }}>{t.notes}</span>}
            </span>
          </label>
        ))}
        {list.data && items.length === 0 && <Row title={<span className="muted">Keine Checkliste</span>} chevron={false} />}
      </Section>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {items.length === 0 && <button type="button" className="chip" onClick={async () => { const n = await app.movein.addChecklist(p.id, today); refresh(); toast(dePlural(n, 'Punkt', 'Punkte') + ' angelegt'); }}>Checkliste anlegen</button>}
        <button type="button" className="chip" onClick={() => setEdit(true)}>Bearbeiten</button>
        <button type="button" className="chip" onClick={async () => { await app.movein.finishProject(p.id, p.status !== 'abgeschlossen'); refresh(); }}>{p.status === 'abgeschlossen' ? 'Wieder öffnen' : 'Umzug abschließen'}</button>
        <button type="button" className="chip" onClick={async () => { await app.movein.deleteProject(p.id); refresh(); toast('Umzug gelöscht (im Papierkorb), offene Punkte entfernt'); onClose(); }}>Löschen</button>
      </div>
      <p className="footnote">Fristen wie die Anmeldung beim Bürgeramt (zwei Wochen, § 17 BMG) sind Orientierung, keine Rechtsberatung.</p>
      {edit && <ProjectSheet p={p} onClose={() => setEdit(false)} />}
    </Sheet>
  );
}

// ---------------- Übergabe ----------------
function Handovers() {
  const { app, tick } = useApp();
  const list = useAsync(() => app.movein.handovers(), [tick]);
  const [create, setCreate] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const h = list.data?.find((x) => x.id === open);
  return (
    <>
      <p className="muted small">Halte bei Einzug und Auszug Zählerstände, Schlüssel und Schäden fest, am besten mit Fotos. Das hilft später bei Kaution und Nebenkostenabrechnung.</p>
      <Section>
        {(list.data ?? []).map((x) => (
          <Row key={x.id} icon="list" title={`${x.kind === 'einzug' ? 'Einzug' : 'Auszug'} ${x.residenceName}`} sub={[fmtDate(x.date), x.signed ? 'unterschrieben' : 'nicht unterschrieben'].join(' · ')} onClick={() => setOpen(x.id)} />
        ))}
        {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch kein Übergabeprotokoll</span>} chevron={false} />}
      </Section>
      <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Übergabeprotokoll anlegen</button>
      {create && <HandoverSheet onClose={() => setCreate(false)} onCreated={setOpen} />}
      {h && <HandoverView h={h} onClose={() => setOpen(null)} />}
    </>
  );
}

function HandoverSheet({ h, onClose, onCreated }: { h?: Handover; onClose: () => void; onCreated?: (id: string) => void }) {
  const { app, tick, refresh, toast } = useApp();
  const cur = useAsync(() => app.inventory.current(), [tick]);
  const [residence, setResidence] = useState(h?.residence_id ?? '');
  const [kind, setKind] = useState<'einzug' | 'auszug'>(h?.kind ?? 'einzug');
  const [date, setDate] = useState(h?.date ?? localToday());
  const [participants, setParticipants] = useState(h?.participants ?? '');
  const [keys, setKeys] = useState(h?.keys ?? '');
  const [notes, setNotes] = useState(h?.notes ?? '');
  const [signed, setSigned] = useState(!!h?.signed);
  const [err, setErr] = useState('');
  const res = residence || cur.data?.id || '';
  async function save() {
    try {
      const i = { residenceId: res, kind, date, participants, keys, notes, signed };
      if (h) await app.movein.updateHandover(h.id, i, h.version);
      else onCreated?.(await app.movein.createHandover(i));
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={h ? 'Protokoll bearbeiten' : 'Übergabeprotokoll anlegen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <ResidenceSelect id="hor" label="Wohnung" value={res} onChange={setResidence} />
        <div className="field"><label htmlFor="hok">Art</label>
          <select id="hok" className="input" value={kind} onChange={(e) => setKind(e.target.value as 'einzug' | 'auszug')}><option value="einzug">Einzug</option><option value="auszug">Auszug</option></select></div>
        <div className="field"><label htmlFor="hod">Datum</label><input id="hod" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="hop">Anwesend</label><input id="hop" className="input" placeholder="z. B. du, Vermieter, Hausverwaltung" value={participants} onChange={(e) => setParticipants(e.target.value)} /></div>
        <div className="field"><label htmlFor="hos">Schlüssel</label><input id="hos" className="input" placeholder="z. B. 2 Wohnung, 1 Briefkasten, 1 Keller" value={keys} onChange={(e) => setKeys(e.target.value)} /></div>
        <div className="field"><label htmlFor="hon">Notizen</label><textarea id="hon" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {h && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={signed} onChange={(e) => setSigned(e.target.checked)} /> Von beiden Seiten unterschrieben</label>}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function HandoverView({ h, onClose }: { h: Handover; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const meters = useAsync(() => app.movein.meters(h.id), [tick, h.id]);
  const damages = useAsync(() => app.movein.damages(h.id), [tick, h.id]);
  const use = useAsync(() => app.movein.consumption(h.residence_id), [tick, h.residence_id]);
  const [edit, setEdit] = useState(false);
  const [addMeter, setAddMeter] = useState(false);
  const [addDamage, setAddDamage] = useState(false);
  return (
    <Sheet label={`${h.kind === 'einzug' ? 'Einzug' : 'Auszug'} ${h.residenceName}`} onClose={onClose}>
      <h2 style={{ margin: 0 }}>{h.kind === 'einzug' ? 'Einzug' : 'Auszug'} {h.residenceName}</h2>
      <p className="small muted">{fmtDate(h.date)}{h.participants ? ` · ${h.participants}` : ''} · {h.signed ? 'unterschrieben' : 'nicht unterschrieben'}</p>
      {h.keys && <p className="small">Schlüssel: {h.keys}</p>}
      {h.notes && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{h.notes}</p>}
      <Section title="Zählerstände">
        {(meters.data ?? []).map((m) => (
          <Row key={m.id} title={`${METER_LABEL[m.kind]}: ${m.reading.replace('.', ',')} ${m.unit}`} sub={[m.meter_no ? `Zähler ${m.meter_no}` : null, 'manuell erfasst', m.note].filter(Boolean).join(' · ')}
            right={<button type="button" className="iconbtn" aria-label={`Zählerstand ${METER_LABEL[m.kind]} löschen`} onClick={async () => { await app.movein.deleteMeter(m.id); refresh(); }}><Icon name="trash" size={18} /></button>} chevron={false} />
        ))}
        {meters.data && meters.data.length === 0 && <Row title={<span className="muted">Noch keine Zählerstände</span>} chevron={false} />}
        <div className="row"><button type="button" className="chip" onClick={() => setAddMeter(true)}>Zählerstand erfassen</button></div>
      </Section>
      {use.data && use.data.length > 0 && (
        <Section title="Verbrauch zwischen Einzug und Auszug">
          {use.data.map((u, i) => <Row key={i} title={`${METER_LABEL[u.kind]}: ${u.used.replace('.', ',')} ${u.unit}`} sub={`${u.from.replace('.', ',')} → ${u.to.replace('.', ',')}${u.meterNo ? ` · Zähler ${u.meterNo}` : ''}`} chevron={false} />)}
        </Section>
      )}
      <Section title="Schäden und Mängel">
        {(damages.data ?? []).map((d) => (
          <Row key={d.id} title={d.description}
            sub={<>
              <span style={{ display: 'block' }}>{[d.roomName, DAMAGE_LABEL[d.responsible], d.fixed ? 'behoben' : null].filter(Boolean).join(' · ')}</span>
              <span className="row" style={{ gap: 8, padding: 0, marginTop: 4 }}>
                <button type="button" className="chip" onClick={async () => { await app.movein.setDamageFixed(d.id, !d.fixed); refresh(); }}>{d.fixed ? 'Wieder offen' : 'Behoben'}</button>
                <button type="button" className="chip" aria-label="Schaden löschen" onClick={async () => { await app.movein.deleteDamage(d.id); refresh(); }}>Löschen</button>
              </span>
            </>} chevron={false} />
        ))}
        {damages.data && damages.data.length === 0 && <Row title={<span className="muted">Keine Schäden notiert</span>} chevron={false} />}
        <div className="row"><button type="button" className="chip" onClick={() => setAddDamage(true)}>Schaden notieren</button></div>
      </Section>
      <Attachments entityType="mov_handover" entityId={h.id} relation="dokument" title="Fotos & unterschriebenes Protokoll" defaultCategory="wohnung" />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="chip" onClick={() => setEdit(true)}>Bearbeiten</button>
        <button type="button" className="chip" onClick={async () => { await app.movein.deleteHandover(h.id); refresh(); toast('Protokoll gelöscht (im Papierkorb)'); onClose(); }}>Löschen</button>
      </div>
      {edit && <HandoverSheet h={h} onClose={() => setEdit(false)} />}
      {addMeter && <MeterSheet handoverId={h.id} onClose={() => setAddMeter(false)} />}
      {addDamage && <DamageSheet handoverId={h.id} residenceId={h.residence_id} onClose={() => setAddDamage(false)} />}
    </Sheet>
  );
}

function MeterSheet({ handoverId, onClose }: { handoverId: string; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [kind, setKind] = useState<MeterKind>('strom');
  const [no, setNo] = useState('');
  const [reading, setReading] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    try { await app.movein.addMeter(handoverId, { kind, meterNo: no, reading, note }); refresh(); toast('Zählerstand gespeichert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Zählerstand erfassen" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="mk">Zähler</label>
          <select id="mk" className="input" value={kind} onChange={(e) => setKind(e.target.value as MeterKind)}>
            {(Object.keys(METER_LABEL) as MeterKind[]).map((k) => <option key={k} value={k}>{METER_LABEL[k]}</option>)}
          </select></div>
        <div className="field"><label htmlFor="mn">Zählernummer</label><input id="mn" className="input" value={no} onChange={(e) => setNo(e.target.value)} /></div>
        <div className="field"><label htmlFor="mr">Stand{METER_UNIT[kind] ? ` (${METER_UNIT[kind]})` : ''}</label><input id="mr" className="input" inputMode="decimal" placeholder="z. B. 12345,6" value={reading} onChange={(e) => setReading(e.target.value)} /></div>
        <div className="field"><label htmlFor="mo">Notiz</label><input id="mo" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <p className="small muted">Tipp: Zähler mit Stand fotografieren und unten im Protokoll anhängen.</p>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function DamageSheet({ handoverId, residenceId, onClose }: { handoverId: string; residenceId: string; onClose: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const rooms = useAsync(() => app.inventory.rooms(residenceId), [tick, residenceId]);
  const [room, setRoom] = useState('');
  const [desc, setDesc] = useState('');
  const [resp, setResp] = useState<DamageResp>('vorhanden');
  const [err, setErr] = useState('');
  async function save() {
    try { await app.movein.addDamage(handoverId, { roomId: room || null, description: desc, responsible: resp }); refresh(); toast('Schaden notiert'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Schaden notieren" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="dr">Raum</label>
          <select id="dr" className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">Ohne Raum</option>
            {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select></div>
        <div className="field"><label htmlFor="dd">Beschreibung</label><textarea id="dd" className="input" rows={2} placeholder="z. B. Kratzer im Parkett vor dem Fenster, ca. 10 cm" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div className="field"><label htmlFor="dz">Zuständig</label>
          <select id="dz" className="input" value={resp} onChange={(e) => setResp(e.target.value as DamageResp)}>
            {(Object.keys(DAMAGE_LABEL) as DamageResp[]).map((k) => <option key={k} value={k}>{DAMAGE_LABEL[k]}</option>)}
          </select></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}
