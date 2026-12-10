import { useEffect, useState } from 'react';
import { useApp } from '../AppContext';
import { Sheet, localToday, useAsync } from '../components/common';
import { TransactionSheet } from './finance/forms';
import { OPEN_TARGET_LABEL, QUICK_TYPE_LABEL, QUICK_TYPE_MODULE, type OpenTarget, type QuickIntent } from '../../core/quickLink';
import { parseSpoken, type SpokenResult } from '../../core/spoken';
import { parseEuroInput } from '../../core/money';
import { logger } from '../../core/log';
import type { PresenceSource } from '../../core/presence';
import type { Route } from '../AppContext';
import { MeterWarning } from '../../core/meters';
import { fmtQty } from '../../core/quantity';

const norm = (s: string) => s.trim().toLocaleLowerCase('de');

export type CommandSource = 'link' | 'kurzbefehl' | 'nfc' | 'sprache' | 'vorlage' | 'manuell';

/** Ziel → Ansicht in der App. */
export function routeFor(z: OpenTarget): Route | 'uebersicht' {
  switch (z) {
    case 'uebersicht': return 'uebersicht';
    case 'finanzen': return { kind: 'module', id: 'finance.ledger' };
    case 'einkaufsliste': return { kind: 'module', id: 'household.shopping' };
    case 'aufgaben': return { kind: 'module', id: 'org.tasks' };
    case 'kalender': return { kind: 'module', id: 'org.calendar' };
    case 'vorraete': return { kind: 'module', id: 'household.pantry' };
    case 'zaehler': return { kind: 'module', id: 'energy.power' };
    case 'smarthome': return { kind: 'module', id: 'smarthome.devices' };
    case 'assistent': return { kind: 'module', id: 'core.assistant' };
    case 'backup': return { kind: 'settings', page: 'backup' };
    case 'erinnerungen': return { kind: 'settings', page: 'erinnerungen' };
    case 'dokumente': return { kind: 'module', id: 'core.documents' };
    case 'waesche': return { kind: 'module', id: 'household.laundry' };
    case 'putzen': return { kind: 'module', id: 'household.cleaning' };
  }
}

/** Bestätigung einer Schnellerfassung per Link: vorausgefüllt, gespeichert wird erst mit „Speichern“. */
export function QuickLinkSheet({ intent, onClose, fromLink = true, source }: { intent: QuickIntent; onClose: () => void; fromLink?: boolean; source?: CommandSource }) {
  const { app } = useApp();
  const src: CommandSource = source ?? (fromLink ? 'link' : 'manuell');
  if (intent.typ === 'tag') return <TagRunner id={intent.id} onClose={onClose} />;
  if (intent.typ === 'text') return <SpokenSheet text={intent.text} onClose={onClose} />;
  if (intent.typ === 'oeffnen' || intent.typ === 'backup' || intent.typ === 'dokument') return <Navigate intent={intent} onClose={onClose} />;
  const mod = QUICK_TYPE_MODULE[intent.typ];
  if (mod && !app.registry.isEnabled(mod)) {
    return (
      <Sheet label="Schnellerfassung per Link" onClose={onClose}>
        <p>{QUICK_TYPE_LABEL[intent.typ]}: das Modul dafür ist ausgeschaltet. Du kannst es in den Einstellungen unter Module einschalten.</p>
        <button className="btn" onClick={onClose}>Schließen</button>
      </Sheet>
    );
  }
  if (intent.typ === 'ausgabe' || intent.typ === 'einnahme') return <TransactionSheet onClose={onClose} prefill={{ amount: intent.betrag, counterparty: intent.text, purpose: intent.zweck, kind: intent.typ, category: intent.zweck }} />;
  return (
    <Sheet label={src === 'link' || src === 'kurzbefehl' ? `${QUICK_TYPE_LABEL[intent.typ]} aus Link` : QUICK_TYPE_LABEL[intent.typ]} onClose={onClose}>
      {src !== 'manuell' && src !== 'vorlage' && <p className="small muted">{src === 'nfc' ? 'Ausgelöst durch ein NFC-Tag.' : src === 'sprache' ? 'Aus deiner Eingabe erkannt.' : 'Vorausgefüllt aus einem Link oder Kurzbefehl.'} Bitte prüfen; ausgeführt wird erst mit deiner Bestätigung.</p>}
      {intent.typ === 'aufgabe' && <TaskForm intent={intent} onClose={onClose} />}
      {intent.typ === 'einkauf' && <ShoppingForm intent={intent} onClose={onClose} />}
      {intent.typ === 'vorrat' && <PantryForm intent={intent} onClose={onClose} />}
      {intent.typ === 'zaehler' && <MeterForm intent={intent} onClose={onClose} />}
      {intent.typ === 'termin' && <EventForm intent={intent} onClose={onClose} />}
      {intent.typ === 'bestellung' && <OrderForm intent={intent} onClose={onClose} />}
      {intent.typ === 'anwesenheit' && <PresenceConfirm intent={intent} source={src === 'nfc' ? 'nfc' : src === 'manuell' || src === 'sprache' ? 'manuell' : 'kurzbefehl'} onClose={onClose} />}
      {intent.typ === 'szene' && <SceneConfirm name={intent.name} onClose={onClose} />}
      {intent.typ === 'geraet' && <DeviceConfirm name={intent.name} on={intent.aktion === 'an'} onClose={onClose} />}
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
        await app.shopping.addItem(list, { name: name.trim(), quantity: qty.trim() || null, unit: intent.einheit ?? null });
        refresh(); toast('Auf die Einkaufsliste gesetzt'); onClose();
      } catch (x) { setErr((x as Error).message); }
    }}>
      <div className="field"><label htmlFor="ql-a">Artikel</label><input id="ql-a" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field"><label htmlFor="ql-m">Menge (optional){intent.einheit ? ` in ${intent.einheit}` : ''}</label><input id="ql-m" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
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

function Navigate({ intent, onClose }: { intent: Extract<QuickIntent, { typ: 'oeffnen' | 'backup' | 'dokument' }>; onClose: () => void }) {
  const { app, push, setTab, toast, refresh } = useApp();
  useEffect(() => {
    if (intent.typ === 'backup') {
      push({ kind: 'settings', page: 'backup' });
      app.autoBackup.maybeRun('manuell').then(
        (e) => { refresh(); toast(e ? 'Backup erstellt und geprüft – „Neueste Sicherung in iCloud ablegen“ sichert es außerhalb des iPhones' : 'Backup-Seite geöffnet'); },
        (e: Error) => { logger.error('backup', 'befehl-fehlgeschlagen', e.message); toast(`Backup fehlgeschlagen: ${e.message}`); },
      );
    } else if (intent.typ === 'dokument') push({ kind: 'module', id: 'core.documents' });
    else {
      const r = routeFor(intent.ziel);
      if (r === 'uebersicht') setTab('uebersicht'); else push(r);
      if (intent.ziel !== 'uebersicht') toast(`${OPEN_TARGET_LABEL[intent.ziel]} geöffnet`);
    }
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function TagRunner({ id, onClose }: { id: string; onClose: () => void }) {
  const { app } = useApp();
  const res = useAsync(() => app.nfc.resolve(id, localToday()), [id]);
  if (res.error) return <Sheet label="NFC-Tag" onClose={onClose}><p role="alert">{res.error.message}</p><button className="btn" onClick={onClose}>Schließen</button></Sheet>;
  if (!res.data) return null;
  return <QuickLinkSheet intent={res.data.intent} source="nfc" onClose={onClose} />;
}

/** Freitext/Sprache (11.4): Deutung anzeigen, bei Unsicherheit Alternativen anbieten. */
export function SpokenSheet({ text, onClose }: { text: string; onClose: () => void }) {
  const [chosen, setChosen] = useState<QuickIntent | null>(null);
  const r: SpokenResult | null = parseSpoken(text, localToday());
  if (chosen) return <QuickLinkSheet intent={chosen} source="sprache" onClose={onClose} />;
  if (r && r.confidence >= 0.6 && !r.alternatives.length && !r.notes.length) return <QuickLinkSheet intent={r.intent} source="sprache" onClose={onClose} />;
  return (
    <Sheet label="Was meinst du?" onClose={onClose}>
      <p className="small muted">„{text}“</p>
      {!r && <p>Das habe ich nicht verstanden. Beispiele: „Milch zur Einkaufsliste“, „Ausgabe 25 Euro Lebensmittel“, „Aufgabe morgen Müll rausbringen“.</p>}
      {r && r.notes.length > 0 && <p className="small">{r.notes.join(' · ')} – du kannst es im nächsten Schritt ergänzen.</p>}
      {r && [r.intent, ...r.alternatives].map((i, n) => (
        <button key={n} className={n === 0 ? 'btn' : 'btn secondary'} onClick={() => setChosen(i)}>{describe(i)}</button>
      ))}
      <button className="btn secondary" onClick={onClose}>Abbrechen</button>
    </Sheet>
  );
}

export function describe(i: QuickIntent): string {
  switch (i.typ) {
    case 'einkauf': return `Einkaufsliste: ${i.menge ? `${i.menge.replace('.', ',')}${i.einheit ? ` ${i.einheit}` : ''} ` : ''}${i.artikel}`;
    case 'ausgabe': case 'einnahme': return `${QUICK_TYPE_LABEL[i.typ]}${i.betrag ? ` ${i.betrag} €` : ''}${i.zweck ? ` · ${i.zweck}` : ''}`;
    case 'aufgabe': return `Aufgabe: ${i.titel}${i.faellig ? ` (${i.faellig.split('-').reverse().join('.')})` : ''}`;
    case 'termin': return `Termin: ${i.titel}${i.datum ? ` am ${i.datum.split('-').reverse().join('.')}` : ''}${i.zeit ? ` um ${i.zeit}` : ''}`;
    case 'vorrat': return `Verbraucht: ${i.produkt}`;
    case 'zaehler': return `Zählerstand ${i.zaehler ?? ''}${i.stand ? `: ${i.stand.replace('.', ',')}` : ''}`;
    case 'oeffnen': return `Öffnen: ${OPEN_TARGET_LABEL[i.ziel]}`;
    case 'anwesenheit': return i.status === 'abwesend' ? 'Abwesenheit aktivieren' : 'Anwesenheit aktivieren';
    case 'szene': return `Szene „${i.name}“ ausführen`;
    case 'geraet': return `${i.name} ${i.aktion === 'an' ? 'einschalten' : 'ausschalten'}`;
    default: return QUICK_TYPE_LABEL[i.typ];
  }
}

function EventForm({ intent, onClose }: { intent: Extract<QuickIntent, { typ: 'termin' }>; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState(intent.titel);
  const [date, setDate] = useState(intent.datum ?? localToday());
  const [time, setTime] = useState(intent.zeit ?? '');
  const [err, setErr] = useState<string | null>(null);
  return (
    <form onSubmit={async (e) => { e.preventDefault(); try { await app.calendar.create({ title: title.trim(), startDate: date, startTime: time || null }); refresh(); toast('Termin gespeichert'); onClose(); } catch (x) { setErr((x as Error).message); } }}>
      <div className="field"><label htmlFor="ql-et">Termin</label><input id="ql-et" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div className="field"><label htmlFor="ql-ed">Datum</label><input id="ql-ed" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <div className="field"><label htmlFor="ql-ez">Uhrzeit (optional)</label><input id="ql-ez" className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></div>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={!title.trim() || !date}>Speichern</button>
    </form>
  );
}

function OrderForm({ intent, onClose }: { intent: Extract<QuickIntent, { typ: 'bestellung' }>; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [desc, setDesc] = useState(intent.beschreibung);
  const [merchant, setMerchant] = useState(intent.haendler ?? '');
  const [total, setTotal] = useState(intent.betrag ?? '');
  const [err, setErr] = useState<string | null>(null);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      try {
        await app.orders.create({ description: desc.trim(), merchant: merchant.trim(), orderDate: localToday(), total: parseEuroInput(total || '0'), isDistance: true });
        refresh(); toast('Bestellung gespeichert'); onClose();
      } catch (x) { setErr((x as Error).message); }
    }}>
      <div className="field"><label htmlFor="ql-ob">Was</label><input id="ql-ob" className="input" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
      <div className="field"><label htmlFor="ql-oh">Händler</label><input id="ql-oh" className="input" value={merchant} onChange={(e) => setMerchant(e.target.value)} /></div>
      <div className="field"><label htmlFor="ql-ot">Betrag</label><input id="ql-ot" className="input" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} /></div>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={!desc.trim() || !merchant.trim()}>Speichern</button>
    </form>
  );
}

function PresenceConfirm({ intent, source, onClose }: { intent: Extract<QuickIntent, { typ: 'anwesenheit' }>; source: PresenceSource; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const off = intent.status === 'abwesend';
  return (
    <>
      <p>{off ? 'Abwesenheitsmodus aktivieren? Regeln „beim Verlassen der Wohnung“ werden ausgeführt (echte Geräte erst nach Freigabe F-HW-1).' : 'Anwesenheit aktivieren? Regeln „beim Erreichen der Wohnung“ werden ausgeführt.'}</p>
      <button className="btn" onClick={async () => {
        try {
          const r = await app.presence.report(intent.status, source);
          refresh();
          toast(r.result === 'wartet' ? `Wird ${r.note}` : r.result === 'verworfen' ? `Nicht übernommen: ${r.note}` : off ? 'Abwesenheit aktiv' : 'Anwesenheit aktiv');
          onClose();
        } catch (e) { toast((e as Error).message); }
      }}>{off ? 'Abwesenheit aktivieren' : 'Anwesenheit aktivieren'}</button>
      <button className="btn secondary" onClick={onClose}>Abbrechen</button>
    </>
  );
}

function SceneConfirm({ name, onClose }: { name: string; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const scene = useAsync(async () => {
    const s = (await app.automations.scenes()).find((x) => x.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'));
    return s ? { s, hoch: await app.automations.sceneNeedsConfirm(s.id) } : null;
  }, [name]);
  if (scene.loading) return null;
  if (!scene.data) return <><p role="alert">Keine Szene „{name}“ gefunden.</p><button className="btn" onClick={onClose}>Schließen</button></>;
  if (scene.data.hoch) return <><p role="alert">„{scene.data.s.name}“ enthält Aktionen der Sicherheitsklasse „hoch“. Bitte unter Automatisierungen ausführen und mit Face ID bestätigen.</p><button className="btn" onClick={onClose}>Schließen</button></>;
  return (
    <>
      <p>Szene „{scene.data.s.name}“ jetzt ausführen?</p>
      <button className="btn" onClick={async () => { const r = await app.automations.runScene(scene.data!.s.id); refresh(); toast(`Szene: ${r.result === 'ok' ? 'ausgeführt' : r.result}`); onClose(); }}>Ausführen</button>
      <button className="btn secondary" onClick={onClose}>Abbrechen</button>
    </>
  );
}

function DeviceConfirm({ name, on, onClose }: { name: string; on: boolean; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const dev = useAsync(async () => {
    const n = name.toLocaleLowerCase('de').replace(/\s+/g, '');
    return (await app.devices.list()).find((d) => d.name.toLocaleLowerCase('de').replace(/\s+/g, '') === n) ?? null;
  }, [name]);
  if (dev.loading) return null;
  if (!dev.data) return <><p role="alert">Kein Gerät „{name}“ gefunden.</p><button className="btn" onClick={onClose}>Schließen</button></>;
  if (dev.data.kind !== 'licht' && dev.data.kind !== 'steckdose') return <><p role="alert">„{dev.data.name}“ lässt sich per Sprache nur ein- und ausschalten, wenn es ein Licht oder eine Steckdose ist.</p><button className="btn" onClick={onClose}>Schließen</button></>;
  return (
    <>
      <p>„{dev.data.name}“ {on ? 'einschalten' : 'ausschalten'}?{dev.data.adapter === 'homeassistant' ? ' (Home Assistant – erst nach Freigabe F-HW-1)' : ''}</p>
      <button className="btn" onClick={async () => {
        try { await app.devices.execute(dev.data!.id, { name: on ? 'ein' : 'aus' }, { actor: 'nutzer' }); refresh(); toast(`${dev.data!.name} ${on ? 'eingeschaltet' : 'ausgeschaltet'}`); onClose(); }
        catch (e) { toast((e as Error).message); }
      }}>{on ? 'Einschalten' : 'Ausschalten'}</button>
      <button className="btn secondary" onClick={onClose}>Abbrechen</button>
    </>
  );
}
