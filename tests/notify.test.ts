import { describe, expect, it } from 'vitest';
import {
  addToHistory, alarmsFor, alarmText, dueAlarms, fromCalendar, fromNotices, fromPantry, fromReceivables, normalizeNotifyPrefs, outOfQuiet, relTrigger, remindersIcs, upcomingAlarms,
  DEFAULT_NOTIFY, type Reminder,
} from '../src/core/notify';

const P = normalizeNotifyPrefs(null);
const r = (o: Partial<Reminder> = {}): Reminder => ({
  key: 'frist:1', category: 'vertraege', priority: 'warnung', title: 'Kündigungsfrist: Fitnessstudio', neutral: 'Vertragsfrist', date: '2026-12-20',
  sourceType: 'con_contract', sourceId: 'c1', sourceModule: 'contracts.contracts', ...o,
});

describe('Erinnerungen – Einstellungen und Zeitpunkte', () => {
  it('normalisiert ungültige Einstellungen', () => {
    expect(P).toEqual(DEFAULT_NOTIFY);
    const p = normalizeNotifyPrefs({ time: '25:00', minPriority: 'egal', leadDays: { vertraege: [7, 7, -1, 200, 30, 1, 2] }, weekly: { on: true, weekday: 9 }, quiet: null });
    expect(p.time).toBe('09:00');
    expect(p.minPriority).toBe('info');
    expect(p.leadDays.vertraege).toEqual([30, 7, 2]);
    expect(p.weekly).toEqual({ on: true, weekday: 7, time: '18:00' });
    expect(p.quiet).toBeNull();
  });
  it('Ruhezeit verschiebt an ihr Ende (auch über Mitternacht)', () => {
    const q = { from: '22:00', to: '07:00' };
    expect(outOfQuiet('2026-12-10T23:15', q)).toBe('2026-12-11T07:00');
    expect(outOfQuiet('2026-12-31T22:00', q)).toBe('2027-01-01T07:00');
    expect(outOfQuiet('2026-12-10T05:00', q)).toBe('2026-12-10T07:00');
    expect(outOfQuiet('2026-12-10T09:00', q)).toBe('2026-12-10T09:00');
    expect(outOfQuiet('2026-12-10T13:30', { from: '13:00', to: '15:00' })).toBe('2026-12-10T15:00');
    expect(outOfQuiet('2026-12-10T13:30', null)).toBe('2026-12-10T13:30');
  });
  it('Wecker je Vorlauf zur eingestellten Uhrzeit; Termine mit Uhrzeit eine Stunde vorher', () => {
    expect(alarmsFor(r(), P).map((a) => a.at)).toEqual(['2026-11-20T09:00', '2026-12-13T09:00', '2026-12-19T09:00']);
    const p = normalizeNotifyPrefs({ time: '06:30', leadDays: { termine: [0] } });
    expect(alarmsFor(r({ category: 'termine', time: '14:15' }), p).map((a) => a.at)).toEqual(['2026-12-20T13:15']);
    expect(alarmsFor(r({ category: 'aufgaben' }), p).map((a) => a.at)).toEqual(['2026-12-20T07:00']); // 06:30 in Ruhezeit
  });
  it('Kategorie aus und Mindestpriorität unterdrücken Wecker', () => {
    expect(alarmsFor(r(), normalizeNotifyPrefs({ enabled: { vertraege: false } }))).toEqual([]);
    expect(alarmsFor(r({ priority: 'info' }), normalizeNotifyPrefs({ minPriority: 'warnung' }))).toEqual([]);
    expect(alarmsFor(r({ priority: 'kritisch' }), normalizeNotifyPrefs({ minPriority: 'warnung' }))).toHaveLength(3);
  });
  it('Text neutral oder ausführlich', () => {
    const [a] = alarmsFor(r(), normalizeNotifyPrefs({ leadDays: { vertraege: [1] } }));
    expect(alarmText(a!, false)).toBe('Vertragsfrist (morgen)');
    expect(alarmText(a!, true)).toBe('Kündigungsfrist: Fitnessstudio (morgen)');
  });
});

describe('Erinnerungen – Mitteilungszentrale', () => {
  it('fällige Wecker, je Anlass nur der jüngste, keine Doppelten', () => {
    const now = new Date('2026-12-19T10:00:00');
    const due = dueAlarms([r()], P, now, []);
    expect(due.map((a) => a.leadDays)).toEqual([1]); // nicht zusätzlich „in 7 Tagen“
    const hist = addToHistory([], due, P, now);
    expect(dueAlarms([r()], P, now, hist)).toEqual([]);
    // Am Folgetag nichts Neues (Frist ist am 20., Vorlauf 0 nicht eingestellt)
    expect(dueAlarms([r()], P, new Date('2026-12-20T10:00:00'), hist)).toEqual([]);
  });
  it('alte Wecker (älter als 3 Tage) werden nicht nachgeholt', () => {
    expect(dueAlarms([r({ date: '2026-12-01' })], P, new Date('2026-12-19T10:00:00'), [])).toEqual([]);
  });
  it('Verlauf ist begrenzt und wichtige zuerst', () => {
    const now = new Date('2026-12-20T10:00:00');
    const rs = [r({ key: 'a', category: 'aufgaben', priority: 'info' }), r({ key: 'b', category: 'aufgaben', priority: 'kritisch' })];
    const due = dueAlarms(rs, normalizeNotifyPrefs({ leadDays: { aufgaben: [0] } }), now, []);
    expect(due.map((d) => d.reminder.key)).toEqual(['b', 'a']);
    const h = addToHistory(Array.from({ length: 199 }, (_, i) => ({ key: `x${i}`, at: '', shownAt: '', text: '', category: 'aufgaben' as const, priority: 'info' as const, sourceType: '', sourceId: '', sourceModule: '', read: true })), due, P, now);
    expect(h).toHaveLength(200);
    expect(h[0]!.key).toBe('b|0');
  });
  it('Vorschau der nächsten 14 Tage', () => {
    const list = upcomingAlarms([r()], P, new Date('2026-12-10T10:00:00'), 14);
    expect(list.map((a) => a.at)).toEqual(['2026-12-13T09:00', '2026-12-19T09:00']);
  });
});

describe('Erinnerungen – Quellen', () => {
  it('Kalender: Fristen je Modul, Aufgaben/Wartung, Termine, Zahlungen, Abfuhr', () => {
    const list = fromCalendar([
      { key: 'frist:1', kind: 'frist', date: '2026-12-12', title: 'Kündigungsfrist: Strom', sourceType: 'con_contract', sourceId: 'c', sourceModule: 'contracts.contracts' },
      { key: 'frist:2', kind: 'frist', date: '2026-12-30', title: 'Rückgabefrist: Schuhe', sourceType: 'ord_order', sourceId: 'o', sourceModule: 'org.orders' },
      { key: 'aufgabe:t1', kind: 'aufgabe', date: '2026-12-09', title: 'Filter tauschen', sourceType: 'task', sourceId: 't1', sourceModule: 'org.tasks' },
      { key: 'termin:e:2026-12-11', kind: 'termin', date: '2026-12-11', time: '10:00', title: 'Zahnarzt', sourceType: 'cal_event', sourceId: 'e', sourceModule: 'org.calendar' },
      { key: 'zahlung:x', kind: 'zahlung', date: '2026-12-15', title: 'Miete', sourceType: 'fin_transaction', sourceId: 'a', sourceModule: 'finance.ledger' },
      { key: 'abfuhr:w', kind: 'abfuhr', date: '2026-12-11', title: 'Restmüll', sourceType: 'waste_type', sourceId: 'w', sourceModule: 'org.waste' },
      { key: 'lieferung:l', kind: 'lieferung', date: '2026-12-11', title: 'Paket', sourceType: 'ord_order', sourceId: 'o', sourceModule: 'org.orders' },
    ], '2026-12-10', new Set(['t1']));
    expect(list.map((x) => [x.category, x.priority, x.neutral])).toEqual([
      ['vertraege', 'kritisch', 'Vertragsfrist'], ['ruecksendungen', 'warnung', 'Rücksendefrist'], ['wartung', 'warnung', 'Wartung fällig'],
      ['termine', 'info', 'Termin'], ['zahlungen', 'info', 'Zahlung fällig'], ['abfall', 'info', 'Abfuhr'],
    ]);
    expect(list[3]!.time).toBe('10:00');
  });
  it('Vorräte, Forderungen und Hinweise', () => {
    expect(fromPantry([{ id: 's', productName: 'Joghurt', due: '2026-12-09', state: 'abgelaufen' }, { id: 't', productName: 'Brot', due: null, state: 'ok' }], '2026-12-10'))
      .toMatchObject([{ category: 'lebensmittel', date: '2026-12-10', priority: 'warnung', neutral: 'Lebensmittel läuft ab' }]);
    expect(fromReceivables([{ id: 'f', direction: 'forderung', counterparty: 'Versand AG', due_date: '2026-12-12', overdue: false }], '2026-12-10'))
      .toMatchObject([{ category: 'erstattungen', title: 'Erstattung fällig: Versand AG' }]);
    const n = fromNotices([
      { id: '1', rule_id: 'core.backup-alt', severity: 'warnung', title: 'Letztes Backup vor 9 Tagen', source_module: 'core' },
      { id: '2', rule_id: 'finance.budget-prognose', severity: 'warnung', title: 'Budget Lebensmittel', source_module: 'finance.planning' },
      { id: '3', rule_id: 'energy.power.auffaellig', severity: 'info', title: 'Strom hoch', source_module: 'energy.power' },
      { id: '4', rule_id: 'smarthome.batterie', severity: 'info', title: 'Batterie', source_module: 'smarthome.devices' },
      { id: '5', rule_id: 'core.aufgaben-ueberfaellig', severity: 'warnung', title: '2 überfällig', source_module: 'core' },
    ], '2026-12-10');
    expect(n.map((x) => x.category)).toEqual(['backup', 'budget', 'energie', 'smarthome']);
  });
});

describe('Erinnerungen – Kalenderdatei', () => {
  it('relativer Wecker zum Tagesbeginn', () => {
    expect(relTrigger('2026-12-20', '2026-12-19T09:00')).toBe('-PT900M');
    expect(relTrigger('2026-12-20', '2026-12-20T09:00')).toBe('PT540M');
  });
  it('neutral ohne Namen, mit Weckern, stabile UIDs; Zusammenfassungen optional', () => {
    const { ics, count } = remindersIcs([r()], P, '2026-12-10', { now: new Date('2026-12-10T10:00:00Z') });
    expect(count).toBe(1);
    expect(ics).toContain('SUMMARY:MyHome: Vertragsfrist');
    expect(ics).not.toContain('Fitnessstudio');
    expect(ics).toContain('UID:erinnerung-frist:1@myhome');
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(3);
    expect(ics).toContain('TRIGGER:-PT900M');
    const full = remindersIcs([r()], normalizeNotifyPrefs({ detailed: true, daily: { on: true, time: '07:30' }, weekly: { on: true, weekday: 7, time: '18:00' } }), '2026-12-10', { days: 14 });
    expect(full.ics).toContain('SUMMARY:Kündigungsfrist: Fitnessstudio');
    expect(full.ics.match(/SUMMARY:MyHome: Tagesüberblick/g)).toHaveLength(15);
    expect(full.ics.match(/SUMMARY:MyHome: Wochenrückblick und Vorschau/g)).toHaveLength(2); // 13.12. und 20.12.
  });
});
