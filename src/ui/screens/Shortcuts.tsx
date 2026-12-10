import { useState } from 'react';
import { useApp } from '../AppContext';
import { Section, TopBar, useAsync } from '../components/common';
import { badgePermission, badgeSupported, requestBadgePermission } from '../../platform/badge';
import type { BadgeMode } from '../../core/assistant';
import { buildCommand, buildQuickLink, QUICK_TYPE_LABEL, type QuickIntent } from '../../core/quickLink';

export type Typ = Exclude<QuickIntent['typ'], 'test' | 'tag'>;
export const FIELDS: Record<Typ, [key: string, label: string, hint: string][]> = {
  ausgabe: [['betrag', 'Betrag', 'z. B. 3,50'], ['text', 'Empfänger', 'z. B. Bäckerei'], ['zweck', 'Verwendungszweck', 'optional']],
  einnahme: [['betrag', 'Betrag', 'z. B. 50'], ['text', 'Von', 'z. B. Rückerstattung'], ['zweck', 'Verwendungszweck', 'optional']],
  termin: [['titel', 'Titel', 'z. B. Zahnarzt'], ['datum', 'Datum', 'heute, morgen oder JJJJ-MM-TT'], ['zeit', 'Uhrzeit', 'HH:MM, optional']],
  bestellung: [['beschreibung', 'Was', 'z. B. Laufschuhe'], ['haendler', 'Händler', 'optional'], ['betrag', 'Betrag', 'optional']],
  oeffnen: [['ziel', 'Ziel', 'finanzen, einkaufsliste, aufgaben, kalender, vorraete, zaehler, smarthome, backup …']],
  backup: [],
  dokument: [],
  anwesenheit: [['status', 'Status', 'anwesend oder abwesend']],
  szene: [['name', 'Szene', 'Name wie unter Automatisierungen']],
  geraet: [['name', 'Gerät', 'Name wie unter Geräte'], ['aktion', 'Aktion', 'an oder aus']],
  text: [['text', 'Text', 'z. B. Milch zur Einkaufsliste']],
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
  const { app, pop, toast, tick, refresh } = useApp();
  const base = `${location.origin}${location.pathname}`;
  const [typ, setTyp] = useState<Typ>('ausgabe');
  const [vals, setVals] = useState<Record<string, string>>({});
  const url = buildQuickLink(base, { typ, ...Object.fromEntries(FIELDS[typ].map(([k]) => [k, (vals[`${typ}.${k}`] ?? '').trim()])) });
  const test = buildQuickLink(base, { typ: 'test' });
  const copy = async (s: string, ok = 'Link kopiert') => {
    try { await navigator.clipboard.writeText(s); toast(ok); } catch { toast('Kopieren nicht möglich; Link bitte markieren und kopieren'); }
  };
  const tpls = useAsync(() => app.quickTemplates(), [tick]);
  const [name, setName] = useState('');
  const params = { typ, ...Object.fromEntries(FIELDS[typ].map(([k]) => [k, (vals[`${typ}.${k}`] ?? '').trim()])) };
  const saveTemplate = async () => {
    try { await app.addQuickTemplate(name, params); setName(''); refresh(); toast('Vorlage gespeichert; sie steht jetzt im +-Menü'); }
    catch (e) { toast((e as Error).message); }
  };
  return (
    <>
      <TopBar title="iPhone-Integration" large={false} onBack={pop} />
      <BadgeSection />
      <Section title="Schnellvorlagen">
        <div style={{ padding: '8px 16px', display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="vorlagen">
          <span className="small">Häufige Einträge mit einem Tipp: Vorlagen erscheinen oben im +-Menü und öffnen ein vorausgefülltes Formular. Gespeichert wird erst mit „Speichern“.</span>
          {tpls.data?.length === 0 && <span className="small muted">Noch keine Vorlage. Lege unten eine an.</span>}
          {tpls.data?.map((t) => (
            <div key={t.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
              <span style={{ flex: 1 }}>{t.name}<span className="small muted" style={{ display: 'block' }}>{QUICK_TYPE_LABEL[new URLSearchParams(t.query).get('typ') as Typ] ?? ''}</span></span>
              <button type="button" className="chip" aria-label={`Vorlage ${t.name} löschen`} onClick={async () => { await app.removeQuickTemplate(t.id); refresh(); }}>Löschen</button>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Vorlage oder Link anlegen">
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
          <div className="field"><label htmlFor="sc-name">Name der Vorlage</label><input id="sc-name" className="input" placeholder="z. B. Bäcker" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <button type="button" className="btn" disabled={!name.trim()} onClick={() => void saveTemplate()}>Als Vorlage speichern</button>
          <span className="small muted">Leere Felder fragt MyHome beim Öffnen ab.</span>
        </div>
      </Section>
      <Section title="Kurzbefehle über die Zwischenablage">
        <div style={{ padding: '8px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="small">Weil iOS Links aus Kurzbefehlen in Safari öffnet, übergibt ein Kurzbefehl den Befehl über die Zwischenablage: Aktion „Text“ mit dem Befehl unten → „In Zwischenablage kopieren“ → MyHome öffnen → <b>+ → Aus Kurzbefehl einfügen</b>. MyHome prüft den Befehl und zeigt ein vorausgefülltes Formular; ohne Bestätigung wird nichts gespeichert. Anleitung für alle Kurzbefehle und Siri: <b>docs/KURZBEFEHLE.md</b>.</span>
          <code className="small" style={{ wordBreak: 'break-all' }} data-testid="gebauter-befehl">{buildCommand(params)}</code>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="chip" onClick={() => void copy(buildCommand(params), 'Befehl kopiert')}>Befehl kopieren</button>
          </div>
        </div>
      </Section>
      <Section title="Links (öffnen in Safari)">
        <div style={{ padding: '8px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="small">Dieselben Angaben als Link. <b>Auf deinem iPhone öffnet iOS solche Links in Safari</b> (getestet am 10.12.2026). Safari zeigt dann eine Übergabe-Seite: ein Tipp kopiert den Eintrag, in MyHome fügst du ihn über + → Aus Kurzbefehl einfügen ein.</span>
          <code className="small" style={{ wordBreak: 'break-all' }} data-testid="gebauter-link">{url}</code>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="chip" onClick={() => void copy(url)}>Link kopieren</button>
            <a className="chip" style={{ textDecoration: 'none', color: 'var(--text)' }} href={url.slice(url.indexOf('#'))}>Hier ausprobieren</a>
            <button type="button" className="chip" onClick={() => void copy(test)}>Test-Link kopieren</button>
          </div>
          <code className="small muted" style={{ wordBreak: 'break-all' }} data-testid="test-link">{test}</code>
        </div>
      </Section>
    </>
  );
}
