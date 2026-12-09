import { useState } from 'react';
import { useApp } from '../AppContext';
import { Sheet, localToday, useAsync } from '../components/common';
import { TransactionSheet } from './finance/forms';
import { QUICK_TYPE_LABEL, QUICK_TYPE_MODULE, type QuickIntent } from '../../core/quickLink';
import { MeterWarning } from '../../core/meters';
import { fmtQty } from '../../core/quantity';

const norm = (s: string) => s.trim().toLocaleLowerCase('de');

/** Bestätigung einer Schnellerfassung per Link: vorausgefüllt, gespeichert wird erst mit „Speichern“. */
export function QuickLinkSheet({ intent, onClose, fromLink = true }: { intent: QuickIntent; onClose: () => void; fromLink?: boolean }) {
  const { app } = useApp();
  const mod = QUICK_TYPE_MODULE[intent.typ];
  if (mod && !app.registry.isEnabled(mod)) {
    return (
      <Sheet label="Schnellerfassung per Link" onClose={onClose}>
        <p>{QUICK_TYPE_LABEL[intent.typ]}: das Modul dafür ist ausgeschaltet. Du kannst es in den Einstellungen unter Module einschalten.</p>
        <button className="btn" onClick={onClose}>Schließen</button>
      </Sheet>
    );
  }
  if (intent.typ === 'ausgabe') return <TransactionSheet onClose={onClose} prefill={{ amount: intent.betrag, counterparty: intent.text, purpose: intent.zweck }} />;
  return (
    <Sheet label={fromLink ? `${QUICK_TYPE_LABEL[intent.typ]} aus Link` : QUICK_TYPE_LABEL[intent.typ]} onClose={onClose}>
      {fromLink && <p className="small muted">Vorausgefüllt aus einem Link oder Kurzbefehl. Bitte prüfen; gespeichert wird erst mit „Speichern“.</p>}
      {intent.typ === 'aufgabe' && <TaskForm intent={intent} onClose={onClose} />}
      {intent.typ === 'einkauf' && <ShoppingForm intent={intent} onClose={onClose} />}
      {intent.typ === 'vorrat' && <PantryForm intent={intent} onClose={onClose} />}
      {intent.typ === 'zaehler' && <MeterForm intent={intent} onClose={onClose} />}
      {intent.typ === 'test' && (
        <>
          <p data-testid="link-test">Der Link ist in MyHome angekommen{app.dataspace === 'simulation' ? ' (Simulationsraum)' : ''}. Kurzbefehle mit diesem Format funktionieren also auf diesem Gerät.</p>
          <button className="btn" onClick={onClose}>OK</button>
        </>
      )}
    </Sheet>
  );
}

function TaskForm({ intent, onClose }: { intent: Extract<QuickIntent, { typ: 'aufgabe' }>; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState(intent.titel);
  const [due, setDue] = useState(intent.faellig ?? '');
  return (
    <form onSubmit={async (e) => { e.preventDefault(); if (!title.trim()) return; await app.tasks.create({ title: title.trim(), dueDate: due || null }, { sourceModule: 'core.quickadd' }); refresh(); toast('Aufgabe gespeichert'); onClose(); }}>
      <div className="field"><label htmlFor="ql-t">Aufgabe</label><input id="ql-t" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div className="field"><label htmlFor="ql-d">Fällig</label><input id="ql-d" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
      <button className="btn" disabled={!title.trim()}>Speichern</button>
    </form>
  );
}

function ShoppingForm({ intent, onClose }: { intent: Extract<QuickIntent, { typ: 'einkauf' }>; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(intent.artikel);
  const [qty, setQty] = useState(intent.menge ? fmtQty(intent.menge) : '');
  const [err, setErr] = useState<string | null>(null);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      try {
        const list = await app.shopping.defaultList();
        await app.shopping.addItem(list, { name: name.trim(), quantity: qty.trim() || null });
        refresh(); toast('Auf die Einkaufsliste gesetzt'); onClose();
      } catch (x) { setErr((x as Error).message); }
    }}>
      <div className="field"><label htmlFor="ql-a">Artikel</label><input id="ql-a" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field"><label htmlFor="ql-m">Menge (optional)</label><input id="ql-m" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={!name.trim()}>Speichern</button>
    </form>
  );
}

function PantryForm({ intent, onClose }: { intent: Extract<QuickIntent, { typ: 'vorrat' }>; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const products = useAsync(() => app.pantry.products(), []);
  const match = products.data?.find((p) => norm(p.name) === norm(intent.produkt)) ?? products.data?.find((p) => norm(p.name).includes(norm(intent.produkt)));
  const [pid, setPid] = useState<string | null>(null);
  const [qty, setQty] = useState(intent.menge ? fmtQty(intent.menge) : '1');
  const [err, setErr] = useState<string | null>(null);
  const id = pid ?? match?.id ?? '';
  const sel = products.data?.find((p) => p.id === id);
  if (!products.data) return null;
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      try {
        const miss = await app.pantry.consumeProduct(id, qty, localToday());
        refresh(); toast(miss ? `Ausgetragen; ${fmtQty(miss)} ${sel?.unit ?? ''} waren nicht im Bestand` : 'Als verbraucht ausgetragen'); onClose();
      } catch (x) { setErr((x as Error).message); }
    }}>
      {!match && <p className="small">„{intent.produkt}“ gibt es nicht in den Vorräten. Bitte ein Produkt wählen.</p>}
      <div className="field"><label htmlFor="ql-p">Produkt</label>
        <select id="ql-p" className="input" value={id} onChange={(e) => setPid(e.target.value)}>
          <option value="">– wählen –</option>
          {products.data.map((p) => <option key={p.id} value={p.id}>{p.name} ({fmtQty(p.total)} {p.unit})</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor="ql-q">Verbraucht{sel ? ` (${sel.unit})` : ''}</label><input id="ql-q" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={!id || !qty.trim()}>Speichern</button>
    </form>
  );
}

function MeterForm({ intent, onClose }: { intent: Extract<QuickIntent, { typ: 'zaehler' }>; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const meters = useAsync(() => app.meters.meters(), []);
  const match = intent.zaehler ? meters.data?.find((m) => norm(m.label) === norm(intent.zaehler!) || norm(m.meter_no ?? '') === norm(intent.zaehler!)) : meters.data?.length === 1 ? meters.data[0] : undefined;
  const [mid, setMid] = useState<string | null>(null);
  const [value, setValue] = useState(intent.stand ? fmtQty(intent.stand) : '');
  const [warn, setWarn] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const id = mid ?? match?.id ?? '';
  const sel = meters.data?.find((m) => m.id === id);
  if (!meters.data) return null;
  if (!meters.data.length) return <><p>Es ist noch kein Zähler angelegt.</p><button className="btn" onClick={onClose}>Schließen</button></>;
  const save = async (confirm: boolean) => {
    try {
      await app.meters.addReading(id, { date: localToday(), value, source: 'manuell', confirm, today: localToday() });
      refresh(); toast('Zählerstand gespeichert'); onClose();
    } catch (x) { if (x instanceof MeterWarning) setWarn(x.message); else setErr((x as Error).message); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(false); }}>
      <div className="field"><label htmlFor="ql-z">Zähler</label>
        <select id="ql-z" className="input" value={id} onChange={(e) => { setMid(e.target.value); setWarn(null); }}>
          <option value="">– wählen –</option>
          {meters.data.map((m) => <option key={m.id} value={m.id}>{m.label}{m.last ? ` (zuletzt ${fmtQty(m.last.value)} ${m.unit})` : ''}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor="ql-s">Stand heute{sel ? ` (${sel.unit})` : ''}</label><input id="ql-s" className="input" inputMode="decimal" value={value} onChange={(e) => { setValue(e.target.value); setWarn(null); }} /></div>
      {warn && <p className="error" role="alert">{warn}</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {warn ? <button type="button" className="btn" onClick={() => void save(true)}>Trotzdem speichern</button> : <button className="btn" disabled={!id || !value.trim()}>Speichern</button>}
    </form>
  );
}
