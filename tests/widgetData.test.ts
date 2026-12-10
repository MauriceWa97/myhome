import { describe, expect, it } from 'vitest';
import { buildSnapshot, type WidgetFull } from '../src/core/widgetData';

const full: WidgetFull = {
  finanzen: { income: '2.500,00 €', expense: '1.234,56 €', budgetLeft: '300,00 €', budgetState: 'ok', savingsPercent: 40 },
  organisation: { tasksToday: ['Arzt anrufen'], overdue: 2, nextEvents: [{ date: '2026-12-11', time: '10:00', title: 'Zahnarzt Dr. Test' }], deadlines: [{ date: '2026-12-20', title: 'Kündigung Fitness' }] },
  haushalt: { shopping: ['Milch', 'Brot'], cleaningDue: ['Bad'], nextWaste: { date: '2026-12-12', type: 'Restmüll' } },
  smarthome: { rooms: [{ name: 'Wohnzimmer', temperature: '21,5', humidity: 48 }], devicesOn: 1, unavailable: 0, scenes: ['Abend'] },
};
const now = new Date('2026-12-10T08:00:00Z');

describe('Widget-Momentaufnahme', () => {
  it('neutral enthält keine Beträge, Titel oder Artikel', () => {
    const s = buildSnapshot(full, 'neutral', now);
    const text = JSON.stringify(s);
    for (const secret of ['2.500', '1.234', '300,00', 'Zahnarzt', 'Arzt anrufen', 'Kündigung', 'Milch', 'Bad']) expect(text).not.toContain(secret);
    expect(s.format).toBe('myhome-widget');
    expect(s.version).toBe(1);
    expect(s.finanzen!.lines).toContain('Budget: im Rahmen');
    expect(s.organisation!.lines).toContain('2 Aufgaben überfällig');
    expect(s.haushalt!.lines[0]).toBe('Einkaufsliste: 2 Artikel');
  });
  it('detailliert zeigt Beträge und Titel', () => {
    const s = buildSnapshot(full, 'detailliert', now);
    expect(s.finanzen!.lines[0]).toBe('Einnahmen 2.500,00 €');
    expect(s.organisation!.lines.join(' ')).toContain('Zahnarzt Dr. Test');
    expect(s.haushalt!.lines[0]).toContain('Milch, Brot');
  });
  it('lässt abgeschaltete Bereiche weg', () => {
    const s = buildSnapshot({ finanzen: null, organisation: null, haushalt: null, smarthome: null }, 'neutral', now);
    expect(s.finanzen).toBeUndefined();
    expect(s.schnellzugriff.actions.length).toBe(4);
  });
});
