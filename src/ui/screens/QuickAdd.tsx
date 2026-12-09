import { useState } from 'react';
import { useApp } from '../AppContext';
import { Sheet, localToday } from '../components/common';
import { TransactionSheet } from './finance/forms';
import { QuickLinkSheet } from './QuickLink';

/** Schnellerfassung: Aufgabe, Ausgabe (Haushaltsbuch), Einkauf (Einkaufsliste), Zählerstand. */
export function QuickAdd({ onClose }: { onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [mode, setMode] = useState<'aufgabe' | 'ausgabe' | 'einkauf' | 'zaehler'>('aufgabe');
  const shopOn = app.registry.isEnabled('household.shopping');
  const metersOn = ['energy.power', 'energy.water', 'energy.climate'].some((m) => app.registry.isEnabled(m));
  const ledgerOn = app.registry.isEnabled('finance.ledger');
  const today = localToday();
  const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

  async function save() {
    if (!title.trim()) return;
    await app.store.create('task', { title: title.trim(), due_date: due || null, source_module: 'core.quickadd' });
    refresh();
    toast('Aufgabe gespeichert');
    onClose();
  }

  if (mode === 'ausgabe') return <TransactionSheet onClose={onClose} />;
  if (mode === 'einkauf') return <QuickLinkSheet fromLink={false} intent={{ typ: 'einkauf', artikel: '', menge: null }} onClose={onClose} />;
  if (mode === 'zaehler') return <QuickLinkSheet fromLink={false} intent={{ typ: 'zaehler', zaehler: null, stand: null }} onClose={onClose} />;
  return (
    <Sheet label="Schnellerfassung" onClose={onClose}>
      <div className="segmented" role="tablist" aria-label="Typ">
        <button className="on" role="tab" aria-selected="true">Aufgabe</button>
        <button role="tab" aria-selected="false" disabled={!ledgerOn} title={ledgerOn ? undefined : 'Haushaltsbuch ist deaktiviert'} onClick={() => setMode('ausgabe')}>Ausgabe</button>
        {shopOn && <button role="tab" aria-selected="false" onClick={() => setMode('einkauf')}>Einkauf</button>}
        {metersOn && <button role="tab" aria-selected="false" onClick={() => setMode('zaehler')}>Zähler</button>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="field"><label htmlFor="qa">Was ist zu tun?</label><input id="qa" className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className={`chip ${due === today ? 'on' : ''}`} onClick={() => setDue(due === today ? '' : today)}>Heute</button>
          <button type="button" className={`chip ${due === tomorrow ? 'on' : ''}`} onClick={() => setDue(due === tomorrow ? '' : tomorrow)}>Morgen</button>
          <input aria-label="Datum" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} style={{ flex: 1, padding: '6px 10px' }} />
        </div>
        <button className="btn" disabled={!title.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}
