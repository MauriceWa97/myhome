import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Contracts } from '../src/modules/contracts/contracts';
import { Orders } from '../src/modules/orders/orders';
import { Tasks } from '../src/core/tasks';
import { Calendar, CalendarError, occurrenceStarts, parseEvent } from '../src/modules/calendar/calendar';
import { parseEuroInput as eur } from '../src/core/money';
import { schemaVersions } from '../src/core/db/migrations';

const TODAY = '2026-12-09';
const NOW = new Date('2026-12-09T10:00:00Z');

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  await ledger.ensureDefaultCategories();
  const tasks = new Tasks(db, store);
  const orders = new Orders(db, store, ledger);
  const contracts = new Contracts(db, store, ledger);
  const cal = new Calendar(db, store, { tasks, ledger, orders, activeModules: new Set(['finance.ledger', 'contracts.contracts', 'org.orders', 'org.tasks', 'org.calendar']) });
  const giro = await ledger.createAccount({ name: 'Giro Test', kind: 'giro', openingBalance: eur('500'), openingDate: '2026-01-01' });
  return { db, store, ledger, tasks, orders, contracts, cal, giro };
}

describe('Kalender', () => {
  it('Wiederholungen: Monatsende, Ende, mehrtägige Termine im Zeitraum', () => {
    const e = parseEvent({ id: 'x', title: 'Miete prüfen', start_date: '2026-01-31', end_date: null, start_time: null, end_time: null, location: null, repeat: JSON.stringify({ every: 1, unit: 'monate', day: 31 }), repeat_until: '2026-05-01', reminder_minutes: null, notes: null, version: 1 });
    expect(occurrenceStarts(e, '2026-01-01', '2026-12-31')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    const trip = parseEvent({ ...e, start_date: '2026-12-07', end_date: '2026-12-11', repeat: null, repeat_until: null });
    expect(occurrenceStarts(trip, '2026-12-09', '2026-12-09')).toEqual(['2026-12-07']);
    expect(occurrenceStarts(trip, '2026-12-12', '2026-12-31')).toEqual([]);
  });

  it('Eigene Termine: Schema, Validierung, Anlegen', async () => {
    const { db, cal } = await setup();
    expect((await schemaVersions(db))['org.calendar']).toBe(1);
    await expect(cal.create({ title: '', startDate: TODAY })).rejects.toThrow(CalendarError);
    await expect(cal.create({ title: 'X', startDate: TODAY, endDate: '2026-12-01' })).rejects.toThrow(CalendarError);
    await expect(cal.create({ title: 'X', startDate: TODAY, startTime: '25:00' })).rejects.toThrow(CalendarError);
    await expect(cal.create({ title: 'X', startDate: TODAY, startTime: '10:00', endTime: '09:00' })).rejects.toThrow(CalendarError);
    await expect(cal.create({ title: 'X', startDate: TODAY, endTime: '09:00' })).rejects.toThrow(CalendarError);
    const id = await cal.create({ title: 'Zahnarzt', startDate: '2026-12-15', startTime: '14:30', endTime: '15:00', location: 'Praxis Beispiel', reminderMinutes: 60 });
    const e = await cal.event(id);
    expect(e.end_date).toBeNull();
    expect(e.reminder_minutes).toBe(60);
  });

  it('Zusammenführung: Termine, Fristen, Aufgaben, Zahlungen (Prognose), Lieferungen', async () => {
    const { cal, tasks, orders, contracts, ledger, giro } = await setup();
    await cal.create({ title: 'Yoga', startDate: '2026-12-02', startTime: '18:00', repeat: { every: 1, unit: 'wochen' } });
    await tasks.create({ title: 'Steuer abgeben', dueDate: '2026-12-20' });
    await tasks.create({ title: 'Ohne Datum' });
    await orders.create({ merchant: 'Shop', description: 'Lampe', orderDate: '2026-12-05', total: eur('30'), expectedOn: '2026-12-12' });
    await contracts.create({ name: 'Handy', startDate: '2025-01-15', minTermMonths: 24, renewal: 'verlaengerung', renewalMonths: 12, noticeValue: 1, noticeUnit: 'monate', cost: eur('20'), costInterval: 'monatlich', accountId: giro }, TODAY);
    await ledger.addTransaction({ accountId: giro, date: '2026-12-01', amount: eur('-50'), counterparty: 'Alt', status: 'geplant' });
    const list = await cal.entries('2026-12-01', '2026-12-31', TODAY);
    const kinds = (k: string) => list.filter((e) => e.kind === k);
    expect(kinds('termin').map((e) => e.date)).toEqual(['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
    expect(kinds('aufgabe').map((e) => e.title)).toEqual(['Steuer abgeben']);
    expect(kinds('lieferung')).toMatchObject([{ date: '2026-12-12', title: 'Lampe', sourceType: 'ord_order' }]);
    expect(kinds('frist')).toMatchObject([{ date: '2026-12-14', sourceType: 'con_contract' }]);
    const pay = kinds('zahlung');
    expect(pay.every((p) => p.forecast && p.date >= TODAY)).toBe(true);
    expect(pay.find((p) => p.title === 'Alt')).toMatchObject({ date: TODAY });
    expect(pay.some((p) => p.title === 'Handy' || p.amount?.minor === -2000n)).toBe(true);
    // Sortierung: ganztägige Einträge vor Terminen mit Uhrzeit
    const day = list.filter((e) => e.date === TODAY);
    expect(day.at(-1)).toMatchObject({ kind: 'termin', time: '18:00' });
    // Filter und Vergangenheit: keine Zahlungen vor heute
    expect((await cal.entries('2026-11-01', '2026-11-30', TODAY, { kinds: ['zahlung'] }))).toEqual([]);
  });

  it('Ohne Module: nur eigene Termine und Fristen', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const cal = new Calendar(db, store, { tasks: null, ledger: null, orders: null, activeModules: new Set(['org.calendar']) });
    await cal.create({ title: 'Nur ich', startDate: TODAY });
    expect((await cal.entries('2026-12-01', '2026-12-31', TODAY)).map((e) => e.title)).toEqual(['Nur ich']);
  });

  it('Kalenderdatei: Uhrzeit, mehrtägig, Wiederholung ausgeschrieben, neutral', async () => {
    const { cal } = await setup();
    await cal.create({ title: 'Zahnarzt; Kontrolle', startDate: '2026-12-15', startTime: '14:30', endTime: '15:00', location: 'Praxis', reminderMinutes: 60 });
    await cal.create({ title: 'Urlaub', startDate: '2027-01-02', endDate: '2027-01-06', reminderMinutes: 1440 });
    await cal.create({ title: 'Müll', startDate: '2026-12-10', repeat: { every: 2, unit: 'wochen' }, repeatUntil: '2027-01-31' });
    const { ics, count } = await cal.eventsIcs(TODAY, { detailed: true, now: NOW });
    expect(count).toBe(1 + 1 + 4);
    expect(ics).toContain('DTSTART:20261215T143000\r\nDTEND:20261215T150000\r\nSUMMARY:Zahnarzt\\; Kontrolle');
    expect(ics).toContain('LOCATION:Praxis');
    expect(ics).toContain('TRIGGER:-PT60M');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270102\r\nDTEND;VALUE=DATE:20270107');
    expect(ics).toContain('TRIGGER:-P0DT15H');
    expect(ics).toContain('UID:');
    const neutral = (await cal.eventsIcs(TODAY, { detailed: false, now: NOW })).ics;
    expect(neutral).not.toContain('Zahnarzt');
    expect(neutral).not.toContain('Praxis');
    expect(neutral).toContain('SUMMARY:MyHome: Termin');
  });
});
