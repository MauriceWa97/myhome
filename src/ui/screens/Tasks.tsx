import { useState } from 'react';
import { useApp } from '../AppContext';
import { Section, TopBar, fmtDate, useAsync, localToday, Sheet, fmtDateTime } from '../components/common';
import { Icon } from '../components/Icon';

interface Task { id: string; title: string; due_date: string | null; status: string; priority: number; notes: string | null; version: number }

/** Basis-Aufgabenliste (Kern-Entität task). Vollständiges Modul 09 folgt in Phase 4. */
export function TasksScreen() {
  const { app, tick, refresh, pop, toast } = useApp();
  const [showDone, setShowDone] = useState(false);
  const [detail, setDetail] = useState<Task | null>(null);
  const tasks = useAsync(() => app.store.list<Task>('task', { where: showDone ? undefined : "status = 'offen'", orderBy: 'status DESC, due_date ASC NULLS LAST' }), [tick, showDone]);
  const today = localToday();

  async function toggle(t: Task) {
    await app.store.update('task', t.id, { status: t.status === 'offen' ? 'erledigt' : 'offen', completed_at: t.status === 'offen' ? new Date().toISOString() : null });
    refresh();
  }

  return (
    <>
      <TopBar title="Aufgaben" large={false} onBack={pop} right={<button className="iconbtn" onClick={() => setShowDone(!showDone)}>{showDone ? 'Offene' : 'Alle'}</button>} />
      <Section footer="Neue Aufgaben über den Plus-Knopf (Schnellerfassung). Das vollständige Aufgabenmodul folgt in Phase 4.">
        {(tasks.data ?? []).length === 0 && <div className="row muted">Keine Aufgaben.</div>}
        {(tasks.data ?? []).map((t) => (
          <div key={t.id} className="row">
            <button className="iconbtn" aria-label={t.status === 'offen' ? 'Als erledigt markieren' : 'Wieder öffnen'} onClick={() => toggle(t)} style={{ color: t.status === 'erledigt' ? 'var(--ok)' : 'var(--text-3)' }}>
              <Icon name={t.status === 'erledigt' ? 'check' : 'circle'} />
            </button>
            <button className="grow" style={{ all: 'unset', flex: 1, cursor: 'pointer' }} onClick={() => setDetail(t)}>
              <div className="title" style={t.status === 'erledigt' ? { textDecoration: 'line-through', color: 'var(--text-2)' } : undefined}>{t.title}</div>
              {t.due_date && <div className="sub" style={t.due_date < today && t.status === 'offen' ? { color: 'var(--crit)' } : undefined}>fällig {fmtDate(t.due_date)}</div>}
            </button>
          </div>
        ))}
      </Section>
      {detail && (
        <Sheet label="Aufgabe" onClose={() => setDetail(null)}>
          <TaskDetail task={detail} onClose={() => setDetail(null)} onDeleted={() => { setDetail(null); refresh(); toast('In den Papierkorb verschoben'); }} />
        </Sheet>
      )}
    </>
  );
}

function TaskDetail({ task, onClose, onDeleted }: { task: Task; onClose: () => void; onDeleted: () => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState(task.title);
  const [due, setDue] = useState(task.due_date ?? '');
  const [notes, setNotes] = useState(task.notes ?? '');
  const history = useAsync(() => app.store.history('task', task.id), [task.id]);

  async function save() {
    if (!title.trim()) return;
    try {
      await app.store.update('task', task.id, { title: title.trim(), due_date: due || null, notes: notes || null }, task.version);
      refresh();
      onClose();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  return (
    <>
      <div className="field"><label htmlFor="tt">Titel</label><input id="tt" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div className="field"><label htmlFor="td">Fällig am</label><input id="td" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
      <div className="field"><label htmlFor="tn">Notiz</label><textarea id="tn" className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      <button className="btn" onClick={save}>Speichern</button>
      <button className="btn danger" onClick={async () => { await app.store.softDelete('task', task.id); onDeleted(); }}><Icon name="trash" size={18} /> Löschen</button>
      <div className="section-title">Änderungshistorie</div>
      <div className="small muted" style={{ padding: '0 16px' }}>
        {(history.data ?? []).map((h, i) => <div key={i}>{fmtDateTime(h.at)} · {h.action}</div>)}
      </div>
    </>
  );
}
