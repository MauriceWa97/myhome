import { useState } from 'react';
import { useApp } from '../AppContext';
import { Section, TopBar, useAsync } from '../components/common';
import { badgePermission, badgeSupported, requestBadgePermission } from '../../platform/badge';
import type { BadgeMode } from '../../core/assistant';
import { buildQuickLink, QUICK_TYPE_LABEL, type QuickIntent } from '../../core/quickLink';

type Typ = Exclude<QuickIntent['typ'], 'test'>;
const FIELDS: Record<Typ, [key: string, label: string, hint: string][]> = {
  ausgabe: [['betrag', 'Betrag', 'z. B. 3,50'], ['text', 'Empfänger', 'z. B. Bäckerei'], ['zweck', 'Verwendungszweck', 'optional']],
  aufgabe: [['titel', 'Titel', 'z. B. Müll rausbringen'], ['faellig', 'Fällig', 'heute, morgen oder JJJJ-MM-TT']],
  einkauf: [['artikel', 'Artikel', 'z. B. Milch'], ['menge', 'Menge', 'optional']],
  vorrat: [['produkt', 'Produkt', 'Name wie in den Vorräten'], ['menge', 'Menge', 'z. B. 1']],
  zaehler: [['zaehler', 'Zähler', 'Name oder Zählernummer'], ['stand', 'Stand', 'leer lassen, um ihn einzutippen']],
};

const BADGE_LABEL: Record<BadgeMode, string> = { aus: 'Aus', wichtig: 'Nur wichtige', alle: 'Alle offenen' };

/** App-Kennzeichen: Zahl offener Hinweise am App-Symbol (10.3). */
function BadgeSection() {
  const { app, toast, tick, refresh } = useApp();
  const mode = useAsync(() => app.badgeMode(), [tick]);
  const supported = badgeSupported();
  const perm = badgePermission();
  const choose = async (m: BadgeMode) => {
    if (m !== 'aus' && supported && !(await requestBadgePermission())) {
      toast('Ohne Erlaubnis für Mitteilungen zeigt iOS kein Kennzeichen. Du kannst sie in den iPhone-Einstellungen unter Mitteilungen → MyHome erteilen.');
    }
    await app.setBadgeMode(m);
    refresh();
  };
  return (
    <Section title="Kennzeichen am App-Symbol">
      <div style={{ padding: '8px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="small">Zeigt die Zahl offener Hinweise als roten Punkt am MyHome-Symbol. Die Zahl wird nur aktualisiert, solange MyHome geöffnet ist; MyHome sendet dafür keine Mitteilungen und nutzt keinen Dienst. Die Zahl ist auch bei gesperrtem iPhone sichtbar.</span>
        <div className="segmented" role="radiogroup" aria-label="Kennzeichen">
          {(['aus', 'wichtig', 'alle'] as BadgeMode[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode.data === m} className={mode.data === m ? 'on' : ''} onClick={() => void choose(m)}>{BADGE_LABEL[m]}</button>
          ))}
        </div>
        {!supported && <span className="small muted" data-testid="badge-hinweis">Hier nicht verfügbar. Auf dem iPhone geht das nur in der installierten App (Home-Bildschirm), ab iOS 16.4.</span>}
        {supported && perm === 'denied' && <span className="small error">Mitteilungen sind für MyHome abgelehnt. Erlauben unter iPhone-Einstellungen → Mitteilungen → MyHome.</span>}
      </div>
    </Section>
  );
}

/** Einstellungen → iPhone-Integration: App-Kennzeichen, Links für die Schnellerfassung bauen und testen (10.1–10.3). */
export function ShortcutsPage() {
  const { pop, toast } = useApp();
  const base = `${location.origin}${location.pathname}`;
  const [typ, setTyp] = useState<Typ>('ausgabe');
  const [vals, setVals] = useState<Record<string, string>>({});
  const url = buildQuickLink(base, { typ, ...Object.fromEntries(FIELDS[typ].map(([k]) => [k, (vals[`${typ}.${k}`] ?? '').trim()])) });
  const test = buildQuickLink(base, { typ: 'test' });
  const copy = async (s: string) => {
    try { await navigator.clipboard.writeText(s); toast('Link kopiert'); } catch { toast('Kopieren nicht möglich; Link bitte markieren und kopieren'); }
  };
  return (
    <>
      <TopBar title="iPhone-Integration" large={false} onBack={pop} />
      <BadgeSection />
      <h2 className="small muted" style={{ margin: '16px 4px 4px', textTransform: 'uppercase' }}>Kurzbefehle & Links</h2>
      <p className="small muted" style={{ padding: '0 4px' }}>
        Ein Link füllt in MyHome ein Formular vor (Ausgabe, Aufgabe, Einkauf, Vorrat, Zählerstand). Gespeichert wird nie automatisch: erst nach dem Entsperren und mit „Speichern“. Den Link kannst du in der App „Kurzbefehle“ mit der Aktion „URL öffnen“ verwenden, z. B. für Siri, einen NFC-Aufkleber oder „Wenn ich nach Hause komme“.
      </p>
      <Section title="1. Erst testen">
        <div style={{ padding: '8px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="small">iOS öffnet Links aus Kurzbefehlen oft in Safari statt in der installierten App. Safari hat getrennte Daten; dann erscheint dort die Einrichtung. Lege zuerst einen Kurzbefehl mit diesem Test-Link an und starte ihn: Erscheint in MyHome „Link-Test“, funktionieren Links auf deinem iPhone.</span>
          <code className="small" style={{ wordBreak: 'break-all' }} data-testid="test-link">{test}</code>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="chip" onClick={() => void copy(test)}>Test-Link kopieren</button>
            <a className="chip" style={{ textDecoration: 'none', color: 'var(--text)' }} href={test.slice(test.indexOf('#'))}>Hier ausprobieren</a>
          </div>
        </div>
      </Section>
      <Section title="2. Link bauen">
        <div style={{ padding: '8px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="field"><label htmlFor="sc-typ">Art</label>
            <select id="sc-typ" className="input" value={typ} onChange={(e) => setTyp(e.target.value as Typ)}>
              {(Object.keys(FIELDS) as Typ[]).map((t) => <option key={t} value={t}>{QUICK_TYPE_LABEL[t]}</option>)}
            </select>
          </div>
          {FIELDS[typ].map(([k, label, hint]) => (
            <div className="field" key={`${typ}.${k}`}><label htmlFor={`sc-${k}`}>{label}</label>
              <input id={`sc-${k}`} className="input" placeholder={hint} value={vals[`${typ}.${k}`] ?? ''} onChange={(e) => setVals({ ...vals, [`${typ}.${k}`]: e.target.value })} />
            </div>
          ))}
          <code className="small" style={{ wordBreak: 'break-all' }} data-testid="gebauter-link">{url}</code>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="chip" onClick={() => void copy(url)}>Link kopieren</button>
            <a className="chip" style={{ textDecoration: 'none', color: 'var(--text)' }} href={url.slice(url.indexOf('#'))}>Hier ausprobieren</a>
          </div>
          <span className="small muted">Leere Felder fragt MyHome beim Öffnen ab. Ein Link enthält nur, was du hier einträgst; lege keine privaten Angaben in Kurzbefehle, die du teilst.</span>
        </div>
      </Section>
    </>
  );
}
