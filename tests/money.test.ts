import { describe, expect, it } from 'vitest';
import { add, allocate, formatMoney, money, multiply, parseEuroInput, sum, MoneyError } from '../src/core/money';

describe('Geld', () => {
  it('rechnet exakt: 0,10 + 0,20 = 0,30', () => {
    expect(add(money(10), money(20)).minor).toBe(30n);
  });
  it('summiert viele kleine Beträge ohne Rundungsfehler', () => {
    const items = Array.from({ length: 1000 }, () => money(1));
    expect(sum(items).minor).toBe(1000n);
  });
  it('verteilt 100,00 € auf 3 ohne Cent-Verlust', () => {
    expect(allocate(money(10000), 3).map((m) => m.minor)).toEqual([3334n, 3333n, 3333n]);
    expect(allocate(money(-10000), 3).map((m) => m.minor)).toEqual([-3334n, -3333n, -3333n]);
  });
  it('multipliziert mit Dezimalfaktor und rundet kaufmännisch', () => {
    // 123,4 kWh × 0,3241 €/kWh = 39,99394 € → 39,99 €
    expect(multiply(money(12340), '0.3241').minor).toBe(3999n);
    expect(multiply(money(5), '0.5').minor).toBe(3n); // 2,5 Cent → 3 Cent
    expect(multiply(money(-5), '0.5').minor).toBe(-3n);
  });
  it('liest deutsche Eingaben', () => {
    expect(parseEuroInput('1.234,56').minor).toBe(123456n);
    expect(parseEuroInput('12,5').minor).toBe(1250n);
    expect(parseEuroInput('-3').minor).toBe(-300n);
    expect(parseEuroInput('7 €').minor).toBe(700n);
    expect(parseEuroInput('2.000').minor).toBe(200000n);
    expect(parseEuroInput('1.250.000').minor).toBe(125000000n);
    expect(parseEuroInput('12.50').minor).toBe(1250n);
    expect(() => parseEuroInput('1,234')).toThrow(MoneyError);
    expect(() => parseEuroInput('abc')).toThrow(MoneyError);
  });
  it('formatiert deutsch', () => {
    expect(formatMoney(money(123456789))).toBe('1.234.567,89 €');
    expect(formatMoney(money(-5))).toBe('−0,05 €');
  });
  it('lehnt Gleitkommazahlen als Cent ab', () => {
    expect(() => money(0.1)).toThrow(MoneyError);
  });
});
