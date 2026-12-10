/**
 * Widget-Schnittstelle (11.5, ADR-051).
 *
 * Eine Web-App kann unter iOS keine Widgets auf Home- oder Sperrbildschirm anlegen (WidgetKit
 * braucht eine native App). MyHome liefert daher:
 *  - eine versionierte Daten-Schnittstelle „myhome-widget/1“, die eine spätere native
 *    Begleit-App (App Group) oder eine kostenlose Widget-App direkt lesen kann,
 *  - Ersatzlösungen: Kurzbefehle-Widget für Schnellzugriffe und eine exportierbare
 *    Momentaufnahme (Datei in iCloud Drive), standardmäßig ohne Beträge und Namen.
 */
export type WidgetPrivacy = 'neutral' | 'detailliert';

export interface WidgetFull {
  finanzen: { income: string; expense: string; budgetLeft: string | null; budgetState: 'ok' | 'knapp' | 'ueberschritten' | 'keins'; savingsPercent: number | null } | null;
  organisation: { tasksToday: string[]; overdue: number; nextEvents: { date: string; time: string | null; title: string }[]; deadlines: { date: string; title: string }[] } | null;
  haushalt: { shopping: string[]; cleaningDue: string[]; nextWaste: { date: string; type: string } | null } | null;
  smarthome: { rooms: { name: string; temperature: string | null; humidity: number | null }[]; devicesOn: number; unavailable: number; scenes: string[] } | null;
}

export interface WidgetSnapshot {
  format: 'myhome-widget';
  version: 1;
  createdAt: string;
  privacy: WidgetPrivacy;
  /** Kurzer Hinweis, dass die Daten eine Momentaufnahme sind. */
  note: string;
  finanzen?: { title: string; lines: string[] };
  organisation?: { title: string; lines: string[] };
  haushalt?: { title: string; lines: string[] };
  smarthome?: { title: string; lines: string[] };
  schnellzugriff: { title: string; actions: { label: string; command: string }[] };
}

const de = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const BUDGET_WORD = { ok: 'im Rahmen', knapp: 'knapp', ueberschritten: 'überschritten', keins: 'kein Budget' } as const;

export const QUICK_ACTIONS: { label: string; command: string }[] = [
  { label: 'Ausgabe erfassen', command: 'myhome:typ=ausgabe' },
  { label: 'Aufgabe erstellen', command: 'myhome:typ=aufgabe&titel=Neue%20Aufgabe' },
  { label: 'Einkaufsliste öffnen', command: 'myhome:typ=oeffnen&ziel=einkaufsliste' },
  { label: 'MyHome öffnen', command: 'myhome:typ=oeffnen&ziel=uebersicht' },
];

/** Baut die Momentaufnahme; „neutral“ lässt Beträge, Titel und Artikel weg (Sperrbildschirm, iCloud). */
export function buildSnapshot(full: WidgetFull, privacy: WidgetPrivacy, now: Date): WidgetSnapshot {
  const d = privacy === 'detailliert';
  const out: WidgetSnapshot = {
    format: 'myhome-widget', version: 1, createdAt: now.toISOString(), privacy,
    note: `Stand ${now.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} – Momentaufnahme, Details in MyHome.`,
    schnellzugriff: { title: 'Schnellzugriff', actions: QUICK_ACTIONS },
  };
  if (full.finanzen) {
    const f = full.finanzen;
    out.finanzen = {
      title: 'Finanzen (Monat)',
      lines: d
        ? [`Einnahmen ${f.income}`, `Ausgaben ${f.expense}`, f.budgetLeft ? `Budget übrig ${f.budgetLeft}` : `Budget: ${BUDGET_WORD[f.budgetState]}`, ...(f.savingsPercent !== null ? [`Sparziele ${f.savingsPercent} %`] : [])]
        : [`Budget: ${BUDGET_WORD[f.budgetState]}`, ...(f.savingsPercent !== null ? [`Sparziele ${f.savingsPercent} %`] : [])],
    };
  }
  if (full.organisation) {
    const o = full.organisation;
    out.organisation = {
      title: 'Heute',
      lines: [
        d && o.tasksToday.length ? `Aufgaben: ${o.tasksToday.slice(0, 3).join(', ')}${o.tasksToday.length > 3 ? ' …' : ''}` : plural(o.tasksToday.length, 'Aufgabe heute', 'Aufgaben heute'),
        ...(o.overdue ? [plural(o.overdue, 'Aufgabe überfällig', 'Aufgaben überfällig')] : []),
        ...o.nextEvents.slice(0, 2).map((e) => `${de(e.date)}${e.time ? ` ${e.time}` : ''} ${d ? e.title : 'Termin'}`),
        ...(o.deadlines.length ? [d ? `Frist ${de(o.deadlines[0]!.date)}: ${o.deadlines[0]!.title}` : `${plural(o.deadlines.length, 'Frist', 'Fristen')} in 14 Tagen, nächste ${de(o.deadlines[0]!.date)}`] : []),
      ],
    };
  }
  if (full.haushalt) {
    const h = full.haushalt;
    out.haushalt = {
      title: 'Haushalt',
      lines: [
        d && h.shopping.length ? `Einkauf: ${h.shopping.slice(0, 4).join(', ')}${h.shopping.length > 4 ? ' …' : ''}` : `Einkaufsliste: ${plural(h.shopping.length, 'Artikel', 'Artikel')}`,
        ...(h.cleaningDue.length ? [d ? `Putzen: ${h.cleaningDue.slice(0, 2).join(', ')}` : plural(h.cleaningDue.length, 'Putzaufgabe fällig', 'Putzaufgaben fällig')] : []),
        ...(h.nextWaste ? [`Abfuhr ${de(h.nextWaste.date)}: ${h.nextWaste.type}`] : []),
      ],
    };
  }
  if (full.smarthome) {
    const s = full.smarthome;
    out.smarthome = {
      title: 'Zuhause',
      lines: [
        ...s.rooms.slice(0, 3).map((r) => `${r.name}: ${r.temperature ? `${r.temperature} °C` : '–'}${r.humidity !== null ? ` · ${r.humidity} %` : ''}`),
        `${plural(s.devicesOn, 'Gerät an', 'Geräte an')}${s.unavailable ? ` · ${s.unavailable} nicht erreichbar` : ''}`,
        ...(s.scenes.length ? [`Szenen: ${s.scenes.slice(0, 3).join(', ')}`] : []),
      ],
    };
  }
  return out;
}
