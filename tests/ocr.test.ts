import { describe, expect, it } from 'vitest';
import { cleanOcrText } from '../src/platform/ocr';

describe('Texterkennung: Nachbearbeitung', () => {
  it('entfernt Leerzeilen, Einzelzeichen und doppelte Leerzeichen, begrenzt die Länge', () => {
    expect(cleanOcrText('Kaffeehaus   Beispiel\n\n|\n  Summe 12,50 EUR  \n')).toBe('Kaffeehaus Beispiel\nSumme 12,50 EUR');
    expect(cleanOcrText('x'.repeat(10), 5)).toBe('xxxxx');
  });
});
