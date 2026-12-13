import { describe, expect, it } from 'vitest';
import { measureGap } from '../src/platform/viewportFix';

describe('Lücke unten in der Home-Bildschirm-App', () => {
  it('erkennt die fehlende Statusleisten-Höhe (iPhone 14 Plus: 926 − 879 = 47)', () => {
    expect(measureGap({ standalone: true, innerHeight: 879, innerWidth: 428, screenW: 428, screenH: 926 })).toBe(47);
  });
  it('keine Korrektur bei vollem Fenster, im Browser, bei Tastatur oder im Querformat ohne Lücke', () => {
    expect(measureGap({ standalone: true, innerHeight: 926, innerWidth: 428, screenW: 428, screenH: 926 })).toBe(0);
    expect(measureGap({ standalone: false, innerHeight: 879, innerWidth: 428, screenW: 428, screenH: 926 })).toBe(0);
    expect(measureGap({ standalone: true, innerHeight: 560, innerWidth: 428, screenW: 428, screenH: 926 })).toBe(0);
    expect(measureGap({ standalone: true, innerHeight: 428, innerWidth: 926, screenW: 428, screenH: 926 })).toBe(0);
  });
});
