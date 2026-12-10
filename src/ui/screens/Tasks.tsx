import { useState, useEffect } from 'react';
import { useApp } from '../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, fmtDateTime, localToday, useAsync } from '../components/common';
import { Icon } from '../components/Icon';
import { PRIORITY_LABEL, REPEAT_UNIT_LABEL, repeatText, type Repeat, type RepeatUnit, type Task } from '../../core/tasks';
import { openContractNext } from './contracts/ContractsScreen';
import { openOrderNext } from './orders/OrdersScreen';
import { openDocumentNext } from './documents/DocumentsScreen';
import { openWishNext } from './wishlist/WishlistScreen';

const OPEN_NEXT: Record<string, (id: string) => void> = { con_contract: openContractNext, ord_order: openOrderNext, document: openDocumentNext, wish_item: openWishNext };

let pendingOpen: string | null = null;
/** Öffnet beim nächsten Anzeigen direkt diese Aufgabe. */
export function openTaskNext(id: string) { pendingOpen = id; }

function sub(t: Task, today: string): string {
  return [
    t.due_date ? (t.status === 'offen' && t.due_date < today ? `überfällig seit ${fmtDate(t.due_date)}` : t.due_date === today ? 'heute' : `fällig ${fmtDate(t.due_date)}`) : null,
    t.repeat ? repeatText(t.repeat) : null,
    t.items.length ? `${t.items.filter((i) => i.d).length}/${t.items.length}` : null,
    t.priority === 1 ? 'wichtig' : null,
    t.category,
  ].filter(Boolean).join(' · ');
}

function TaskLine({ t, onOpen }: { t: Task; onOpen: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  async function toggle() {
    try {
      if (t.status === 'offen') {
        const next = await app.tasks.complete(t.id, today);
        toast(next ? 'Erledigt, nächster Termin angelegt' : 'Erledigt');
      } else { await app.tasks.reopen(t.id); }
      refresh();
    } catch (e) { toast((e as Error).message); }
  }
  return (
    <div className="row">
      <button className="iconbtn" aria-label={t.status === 'offen' ? `„${t.title}“ erledigt` : `„${t.title}“ wieder öffnen`} onClick={toggle} style={{ color: t.status === 'erledigt' ? 'var(--ok)' : 'var(--text-3)' }}>
        <Icon name={t.status === 'erledigt' ? 'check' : 'circle'} />
      </button>
      <button style={{ all: 'unset', flex: 1, cursor: 'pointer' }} onClick={onOpen}>
        <div className="title" style={t.status === 'erledigt' ? { textDecoration: 'line-through', color: 'var(--text-2)' } : undefined}>{t.title}</div>
        {sub(t, today) && <div className="sub" style={t.overdue ? { color: 'var(--crit)' } : undefined}>{sub(t, today)}</div>}
      </button>
    </div>
  );
}

/** Aufgaben (Modul 09). */
export function TasksScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const [showDone, setShowDone] = useState(false);
  const [openId, setOpenId] = useState<string | null>(() => pendingOpen);
  // Erst nach dem Einblenden zurücksetzen: ein verworfener Render (z. B. Nachladen) darf das Ziel nicht verlieren.
  useEffect(() => { pendingOpen = null; }, []);
  const [create, setCreate] = useState(false);
  const list = useAsync(() => app.tasks.list(today, { includeDone: true }), [tick]);
  const all = list.data ?? [];
  const open = all.find((t) => t.id === openId);
  if (openId && open) return <TaskView t={open} onBack={() => setOpenId(null)} onOpen={setOpenId} />;
  const active = all.filter((t) => t.status === 'offen');
  const week = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const groups: [string, Task[]][] = [
    ['Überfällig', active.filter((t) => t.overdue)],
    ['Heute', active.filter((t) => t.due_date === today)],
    ['Nächste 7 Tage', active.filter((t) => t.due_date && t.due_date > today && t.due_date <= week)],
    ['Später', active.filter((t) => t.due_date && t.due_date > week)],
    ['Ohne Datum', active.filter((t) => !t.due_date)],
  ];
  const done = all.filter((t) => t.status === 'erledigt').sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''));
  return (
    <>
      <TopBar title="Aufgaben" onBack={pop} />
      <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Aufgabe anlegen</button>
      {list.data && active.length === 0 && <p className="muted">Keine Aufgaben.</p>}
      {groups.filter(([, l]) => l.length).map(([title, l]) => <Section key={title} title={title}>{l.map((t) => <TaskLine key={t.id} t={t} onOpen={() => setOpenId(t.id)} />)}</Section>)}
      {done.length > 0 && (showDone
        ? <Section title="Erledigt">{done.slice(0, 50).map((t) => <TaskLine key={t.id} t={t} onOpen={() => setOpenId(t.id)} />)}</Section>
        : <button className="btn secondary" onClick={() => setShowDone(true)}>Erledigte anzeigen ({done.length})</button>)}
      {create && <TaskSheet onClose={() => setCreate(false)} onSaved={setOpenId} />}
    </>
  );
}

function TaskView({ t, onBack, onOpen }: { t: Task; onBack: () => void; onOpen: (id: string) => void }) {
  const { app, tick, push, refresh, toast } = useApp();
  const today = localToday();
  const refs = useAsync(() => app.tasks.refs(t.id), [tick, t.id]);
  const series = useAsync(() => app.tasks.seriesHistory(t.id), [tick, t.id]);
  const history = useAsync(() => app.store.history('task', t.id), [tick, t.id]);
  const [sheet, setSheet] = useState<'edit' | 'delete' | null>(null);
  return (
    <>
      <TopBar title={t.title} large={false} onBack={onBack} backLabel="Aufgaben"
        right={<button className="iconbtn" onClick={() => setSheet('edit')} aria-label="Aufgabe bearbeiten"><Icon name="edit" size={20} /></button>} />
      <div className="card">
        <div className="small muted">{t.status === 'erledigt' ? `Erledigt ${t.completed_at ? fmtDateTime(t.completed_at) : ''}` : t.overdue ? 'Überfällig' : 'Offen'}</div>
        <div style={{ fontSize: 20, fontWeight: 600 }} data-testid="aufgabe-faellig">{t.due_date ? `Fällig ${fmtDate(t.due_date)}` : 'Ohne Datum'}</div>
        <div className="small muted">{[`Priorität ${PRIORITY_LABEL[t.priority]?.toLowerCase()}`, t.repeat ? repeatText(t.repeat) : null, t.category].filter(Boolean).join(' · ')}</div>
      </div>
      <button className="btn" onClick={async () => {
        try {
          if (t.status === 'offen') { const next = await app.tasks.complete(t.id, today); refresh(); toast(next ? 'Erledigt, nächster Termin angelegt' : 'Erledigt'); if (next) onOpen(next); }
          else { await app.tasks.reopen(t.id); refresh(); }
        } catch (e) { toast((e as Error).message); }
      }}>{t.status === 'offen' ? 'Erledigt' : 'Wieder öffnen'}</button>
      {t.items.length > 0 && (
        <Section title={`Checkliste (${t.items.filter((i) => i.d).length}/${t.items.length})`}>
          {t.items.map((i, n) => (
            <label key={n} className="row" style={{ gap: 10 }}>
              <input type="checkbox" checked={i.d} onChange={async () => { await app.tasks.toggleItem(t.id, n); refresh(); }} />
              <span style={i.d ? { textDecoration: 'line-through', color: 'var(--text-2)' } : undefined}>{i.t}</span>
            </label>
          ))}
        </Section>
      )}
      {(refs.data?.length ?? 0) > 0 && (
        <Section title="Gehört zu">
          {refs.data!.map((r) => <Row key={r.type + r.id} title={r.title || 'ohne Titel'} sub={r.label} onClick={() => { OPEN_NEXT[r.type]?.(r.id); push({ kind: 'module', id: r.type === 'document' ? 'core.documents' : r.module }); }} />)}
        </Section>
      )}
      {t.notes && <Section title="Notiz"><Row title={<span style={{ whiteSpace: 'pre-wrap' }}>{t.notes}</span>} chevron={false} /></Section>}
      {(series.data?.length ?? 0) > 0 && (
        <Section title="Frühere Erledigungen">
          {series.data!.slice(0, 12).map((s) => <Row key={s.id} title={s.completed_at ? fmtDateTime(s.completed_at) : 'offen'} sub={s.due_date ? `fällig war ${fmtDate(s.due_date)}` : undefined} chevron={false} />)}
        </Section>
      )}
      <Section title="Änderungshistorie">
        <div className="small muted" style={{ padding: '8px 16px' }}>{(history.data ?? []).map((h, i) => <div key={i}>{fmtDateTime(h.at)} · {h.action}</div>)}</div>
      </Section>
      <button className="btn danger" onClick={() => setSheet('delete')}><Icon name="trash" size={18} /> Löschen</button>
      {sheet === 'edit' && <TaskSheet t={t} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && (
        <Sheet label="Aufgabe löschen?" onClose={() => setSheet(null)}>
          <p className="small">„{t.title}“ kommt in den Papierkorb.{t.repeat ? ' Die Wiederholung endet damit.' : ''}</p>
          <button className="btn danger" onClick={async () => { await app.tasks.delete(t.id); refresh(); toast('In den Papierkorb verschoben'); onBack(); }}>In den Papierkorb</button>
        </Sheet>
      )}
    </>
  );
}

/** Aufgabe anlegen/bearbeiten; mit `linkTo` wird sie an einen Eintrag gehängt. */
export function TaskSheet({ t, linkTo, defaultTitle, onClose, onSaved }: { t?: Task; linkTo?: { type: string; id: string }; defaultTitle?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState(t?.title ?? defaultTitle ?? '');
  const [due, setDue] = useState(t?.due_date ?? '');
  const [priority, setPriority] = useState(t?.priority ?? 2);
  const [repeatOn, setRepeatOn] = useState(!!t?.repeat);
  const [every, setEvery] = useState(String(t?.repeat?.every ?? 1));
  const [unit, setUnit] = useState<RepeatUnit>(t?.repeat?.unit ?? 'wochen');
  const [basis, setBasis] = useState<Repeat['basis']>(t?.repeat?.basis ?? 'faellig');
  const [items, setItems] = useState((t?.items ?? []).map((i) => i.t).join('\n'));
  const [category, setCategory] = useState(t?.category ?? '');
  const [notes, setNotes] = useState(t?.notes ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const n = Number(every.trim());
    const old = new Map((t?.items ?? []).map((i) => [i.t, i.d]));
    const input = {
      title, dueDate: due || null, priority, category, notes,
      repeat: repeatOn ? { every: Number.isInteger(n) ? n : NaN, unit, basis } : null,
      items: items.split('\n').map((s) => s.trim()).filter(Boolean).map((s) => ({ t: s, d: old.get(s) ?? false })),
    };
    try {
      if (t) { await app.tasks.update(t.id, input, t.version); refresh(); toast('Gespeichert'); onClose(); }
      else { const id = await app.tasks.create(input, { sourceModule: 'org.tasks', linkTo }); refresh(); toast('Aufgabe angelegt'); onClose(); onSaved?.(id); }
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={t ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="tt">Was ist zu tun?</label><input id="tt" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="td">Fällig am</label><input id="td" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="tp">Priorität</label>
            <select id="tp" className="input" value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
              {[1, 2, 3].map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </select></div>
        </div>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={repeatOn} onChange={(e) => setRepeatOn(e.target.checked)} /> Wiederholen</label>
        {repeatOn && (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              <div className="field" style={{ flex: 1 }}><label htmlFor="te">Alle</label><input id="te" className="input" inputMode="numeric" value={every} onChange={(e) => setEvery(e.target.value)} /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor="tu">Einheit</label>
                <select id="tu" className="input" value={unit} onChange={(e) => setUnit(e.target.value as RepeatUnit)}>
                  {Object.entries(REPEAT_UNIT_LABEL).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}
                </select></div>
            </div>
            <div className="field"><label htmlFor="tb">Nächster Termin</label>
              <select id="tb" className="input" value={basis} onChange={(e) => setBasis(e.target.value as Repeat['basis'])}>
                <option value="faellig">fester Rhythmus ab Fälligkeit</option>
                <option value="erledigt">ab dem Tag der Erledigung</option>
              </select></div>
          </>
        )}
        <div className="field"><label htmlFor="tc">Checkliste (ein Punkt pro Zeile)</label><textarea id="tc" className="input" rows={3} value={items} onChange={(e) => setItems(e.target.value)} /></div>
        <div className="field"><label htmlFor="tk">Kategorie</label><input id="tk" className="input" placeholder="z. B. Haushalt, Papierkram" value={category} onChange={(e) => setCategory(e.target.value)} /></div>
        <div className="field"><label htmlFor="tn">Notiz</label><textarea id="tn" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!title.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

/** Aufgaben an einem Eintrag (Vertrag, Bestellung, Wunsch, Versicherung …). */
export function RelatedTasks({ entityType, entityId, defaultTitle }: { entityType: string; entityId: string; defaultTitle?: string }) {
  const { app, tick, push } = useApp();
  const today = localToday();
  const list = useAsync(() => app.tasks.tasksFor(entityType, entityId, today), [tick, entityId]);
  const [add, setAdd] = useState(false);
  return (
    <Section title="Aufgaben">
      {(list.data ?? []).map((t) => <TaskLine key={t.id} t={t} onOpen={() => { openTaskNext(t.id); push({ kind: 'module', id: 'org.tasks' }); }} />)}
      <div className="row"><button type="button" className="chip" onClick={() => setAdd(true)}>Aufgabe hinzufügen</button></div>
      {add && <TaskSheet linkTo={{ type: entityType, id: entityId }} defaultTitle={defaultTitle} onClose={() => setAdd(false)} />}
    </Section>
  );
}
