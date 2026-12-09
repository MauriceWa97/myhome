import { describe, expect, it } from 'vitest';
import { addMonths, computeNotice, consumerAlternative, deadlineFor, earliestEnd, type ContractTerms } from '../src/modules/contracts/notice';

const T = (p: Partial<ContractTerms>): ContractTerms => ({ start: '2025-01-01', minTermMonths: 24, renewal: 'verlaengerung', renewalMonths: 12, noticeValue: 3, noticeUnit: 'monate', ...p });

describe('Datumsrechnung', () => {
  it('Monatsfristen mit Monatsende-Regel', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(deadlineFor('2026-12-31', 3, 'monate')).toBe('2026-09-30');
    expect(deadlineFor('2026-12-31', 14, 'tage')).toBe('2026-12-17');
    expect(earliestEnd('2026-12-09', 1, 'monate')).toBe('2027-01-09');
  });
});

/** 10 Referenzfälle (Abnahmekriterium Phase 3). Stichtag jeweils angegeben. */
describe('Kündigungsfristen – Referenzfälle', () => {
  it('1 Mobilfunk: 24 Monate, Verlängerung 12, 3 Monate zum Laufzeitende, vor erstem Termin', () => {
    const r = computeNotice(T({}), '2026-06-15');
    expect(r).toMatchObject({ status: 'kuendbar', endDate: '2026-12-31', deadline: '2026-09-30' });
  });

  it('2 Wie 1, erster Termin verpasst → nächste Verlängerung', () => {
    const r = computeNotice(T({}), '2026-10-01');
    expect(r).toMatchObject({ endDate: '2027-12-31', deadline: '2027-09-30' });
    expect(r.steps.join(' ')).toContain('Frühere Kündigungstermine sind verstrichen');
  });

  it('3 Letzter Tag der Frist zählt noch', () => {
    expect(computeNotice(T({}), '2026-09-30')).toMatchObject({ endDate: '2026-12-31', deadline: '2026-09-30' });
  });

  it('4 Beginn am 31.: Laufzeitende am Vortag des Monatstags, kurze Monate', () => {
    const r = computeNotice(T({ start: '2025-08-31', minTermMonths: 6, renewalMonths: 1, noticeValue: 1 }), '2025-09-15');
    // 31.08.2025 + 6 Monate = 28.02.2026 → Ende 27.02.2026; Frist 1 Monat: (28.02.) − 1 Monat = 28.01. − 1 Tag
    expect(r).toMatchObject({ endDate: '2026-02-27', deadline: '2026-01-27' });
  });

  it('5 Streaming: unbefristet, keine Mindestlaufzeit, 1 Monat Frist', () => {
    const r = computeNotice(T({ minTermMonths: 0, renewal: 'unbefristet', renewalMonths: null, noticeValue: 1 }), '2026-12-09');
    expect(r).toMatchObject({ endDate: '2027-01-09', deadline: '2026-12-09' });
  });

  it('6 Fitnessstudio: 12 Monate Mindestlaufzeit, danach monatlich kündbar (1 Monat), in Mindestlaufzeit', () => {
    const r = computeNotice(T({ start: '2026-04-01', minTermMonths: 12, renewal: 'unbefristet', renewalMonths: null, noticeValue: 1 }), '2026-12-09');
    expect(r).toMatchObject({ endDate: '2027-03-31', deadline: '2027-02-28' });
    expect(r.steps.join(' ')).toContain('frühestens zum Ende der Mindestlaufzeit');
  });

  it('7 Mietvertrag-ähnlich: unbefristet, 3 Monate zum Monatsende', () => {
    const r = computeNotice(T({ minTermMonths: 0, renewal: 'unbefristet', renewalMonths: null, noticeValue: 3, toMonthEnd: true }), '2026-12-09');
    // frühestes Ende 09.03.2027 → Monatsende 31.03.2027; Zugang spätestens 31.12.2026
    expect(r).toMatchObject({ endDate: '2027-03-31', deadline: '2026-12-31' });
  });

  it('8 Frist in Tagen: 14 Tage zum Laufzeitende, Laufzeit 1 Monat, Verlängerung 1 Monat', () => {
    const r = computeNotice(T({ start: '2026-11-15', minTermMonths: 1, renewalMonths: 1, noticeValue: 14, noticeUnit: 'tage' }), '2026-12-05');
    // Ende 14.12.2026, Zugang bis 30.11. verpasst → Ende 14.01.2027, Zugang bis 31.12.2026
    expect(r).toMatchObject({ endDate: '2027-01-14', deadline: '2026-12-31' });
  });

  it('9 Befristet ohne Verlängerung: endet von selbst / bereits beendet', () => {
    expect(computeNotice(T({ renewal: 'keine', renewalMonths: null, minTermMonths: 12 }), '2025-06-01')).toMatchObject({ status: 'endet-automatisch', endDate: '2025-12-31', deadline: null });
    expect(computeNotice(T({ renewal: 'keine', renewalMonths: null, minTermMonths: 12 }), '2026-01-05').status).toBe('beendet');
  });

  it('10 Faire Verbraucherverträge: Vertrag ab 03/2022 nach Erstlaufzeit monatlich kündbar (Hinweis)', () => {
    const t = T({ start: '2023-05-01', minTermMonths: 24, renewalMonths: 12, noticeValue: 3 });
    const contract = computeNotice(t, '2026-12-09');
    expect(contract).toMatchObject({ endDate: '2027-04-30', deadline: '2027-01-31' });
    const alt = consumerAlternative(t, '2026-12-09')!;
    expect(alt).toMatchObject({ endDate: '2027-01-09', deadline: '2026-12-09' });
    // Altvertrag vor 01.03.2022 oder kein Verbraucher: kein Hinweis
    expect(consumerAlternative({ ...t, start: '2021-05-01' }, '2026-12-09')).toBeNull();
    expect(consumerAlternative({ ...t, consumer: false }, '2026-12-09')).toBeNull();
    // Während der ersten Laufzeit (vor deren Kündigungstermin) kein Hinweis
    expect(consumerAlternative(t, '2024-06-01')).toBeNull();
  });

  it('lehnt unvollständige Angaben ab', () => {
    expect(() => computeNotice(T({ start: '' }), '2026-12-09')).toThrow('Vertragsbeginn');
    expect(() => computeNotice(T({ renewalMonths: 0 }), '2026-12-09')).toThrow('Verlängerung');
    expect(() => computeNotice(T({ minTermMonths: 0 }), '2026-12-09')).toThrow('Laufzeit');
  });
});
