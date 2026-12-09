import { describe, expect, it } from 'vitest';
import { buildIcs, icsEscape, icsFold, triggerFor } from '../src/core/ics';
import { deadlinesIcs, upcomingDeadlines } from '../src/core/deadlines';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { Contracts } from '../src/modules/contracts/contracts';
import { parseEuroInput as eur } from '../src/core/money';

const NOW = new Date('2026-12-09T10:00:00Z');

describe('Kalenderdatei (ICS)', () => {
  it('Grundaufbau: ganztägig, CRLF, Erinnerungen um 9 Uhr', () => {
    const ics = buildIcs([{ uid: 'a@myhome', date: '2027-02-28', summary: 'Test', reminderDays: [1, 30, 7, 7] }], { now: NOW });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).not.toMatch(/[^\r]\n/);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301');
    expect(ics).toContain('DTSTAMP:20261209T100000Z');
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(3);
    expect(ics.indexOf('TRIGGER:-P29DT15H')).toBeLessThan(ics.indexOf('TRIGGER:-P0DT15H'));
    expect(triggerFor(7)).toBe('-P6DT15H');
    expect(() => buildIcs([{ uid: 'x', date: '28.02.2027', summary: 'x' }])).toThrow();
  });

  it('Escaping und Zeilenfaltung (UTF-8)', () => {
    expect(icsEscape('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    const long = 'SUMMARY:' + 'Ä'.repeat(60);
    const folded = icsFold(long);
    for (const l of folded.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(folded.split('\r\n').map((l, i) => (i ? l.slice(1) : l)).join('')).toBe(long);
  });

  it('Fristen aus Verträgen: mit Details oder neutral', async () => {
    const db = await migratedDb();
    const store = new EntityStore(db, 'produktiv');
    const ledger = new Ledger(db, store);
    const contracts = new Contracts(db, store, ledger);
    await contracts.create({ name: 'Handy, Vertrag; Test', startDate: '2026-01-01', minTermMonths: 24, renewal: 'verlaengerung', renewalMonths: 12, noticeValue: 3, noticeUnit: 'monate', cost: eur('10'), costInterval: 'monatlich' }, '2026-12-09');
    const list = await upcomingDeadlines(db, new Set(['contracts.contracts']), '2026-12-09');
    expect(list).toHaveLength(1);
    expect(list[0]!.title).toBe('Handy, Vertrag; Test');
    const detailed = deadlinesIcs(list, { detailed: true, now: NOW });
    expect(detailed).toContain('SUMMARY:Kündigungsfrist: Handy\\, Vertrag\\; Test');
    expect(detailed).toContain('DTSTART;VALUE=DATE:20270930');
    expect(detailed).toContain('TRIGGER:-P29DT15H');
    const neutral = deadlinesIcs(list, { detailed: false, now: NOW });
    expect(neutral).toContain('SUMMARY:MyHome: Frist');
    expect(neutral).not.toContain('Handy');
    expect(await upcomingDeadlines(db, new Set(), '2026-12-09')).toHaveLength(0);
  });
});
