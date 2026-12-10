import { describe, expect, it } from 'vitest';
import { buildQuickLink, parseQuickLink, QuickLinkError } from '../src/core/quickLink';

const T = '2026-12-09';
describe('Schnellerfassung per Link', () => {
  it('liest die Typen und prüft Werte', () => {
    expect(parseQuickLink('#/', T)).toBeNull();
    expect(parseQuickLink('', T)).toBeNull();
    expect(parseQuickLink('#/neu?typ=ausgabe&betrag=3,50&text=B%C3%A4ckerei', T)).toEqual({ typ: 'ausgabe', betrag: '3,50', text: 'Bäckerei', zweck: null });
    expect(parseQuickLink('#/neu?typ=ausgabe', T)).toEqual({ typ: 'ausgabe', betrag: null, text: null, zweck: null });
    expect(parseQuickLink('#/neu?typ=ausgabe&betrag=-12', T)).toMatchObject({ betrag: '12' });
    expect(parseQuickLink('#/neu?typ=aufgabe&titel=M%C3%BCll&faellig=morgen', T)).toEqual({ typ: 'aufgabe', titel: 'Müll', faellig: '2026-12-10' });
    expect(parseQuickLink('#/neu?typ=aufgabe&titel=X&faellig=2026-12-24', T)).toMatchObject({ faellig: '2026-12-24' });
    expect(parseQuickLink('#/neu?typ=einkauf&artikel=Milch&menge=1,5', T)).toEqual({ typ: 'einkauf', artikel: 'Milch', menge: '1.5' });
    expect(parseQuickLink('#/neu?typ=vorrat&produkt=Eier&menge=2', T)).toEqual({ typ: 'vorrat', produkt: 'Eier', menge: '2' });
    expect(parseQuickLink('#/neu?typ=zaehler&zaehler=Strom&stand=1234,5', T)).toEqual({ typ: 'zaehler', zaehler: 'Strom', stand: '1234.5' });
    expect(parseQuickLink('#/neu?typ=test', T)).toEqual({ typ: 'test' });
  });

  it('lehnt Ungültiges ab und säubert Text', () => {
    const bad = ['#/neu?typ=loeschen', '#/neu', '#/neu?typ=aufgabe', '#/neu?typ=aufgabe&titel=x&faellig=bald', '#/neu?typ=ausgabe&betrag=abc',
      '#/neu?typ=ausgabe&betrag=0', '#/neu?typ=ausgabe&betrag=200000', '#/neu?typ=einkauf&artikel=x&menge=1e5', `#/neu?typ=test&x=${'a'.repeat(1001)}`];
    for (const h of bad) expect(() => parseQuickLink(h, T), h).toThrow(QuickLinkError);
    const t = parseQuickLink(`#/neu?typ=aufgabe&titel=${encodeURIComponent('A‮b\n  c<script>')}${'x'.repeat(200)}`, T);
    expect(t?.typ === 'aufgabe' && t.titel.startsWith('A b c<script>')).toBe(true);
    expect(t?.typ === 'aufgabe' && t.titel.length).toBe(120);
  });

  it('baut Links, die wieder gelesen werden', () => {
    const url = buildQuickLink('https://example.org/myhome/#alt', { typ: 'ausgabe', betrag: '3,50', text: 'Bäckerei & Café', zweck: '' });
    expect(url).toBe('https://example.org/myhome/#/neu?typ=ausgabe&betrag=3%2C50&text=B%C3%A4ckerei+%26+Caf%C3%A9');
    expect(parseQuickLink(url.slice(url.indexOf('#')), T)).toEqual({ typ: 'ausgabe', betrag: '3,50', text: 'Bäckerei & Café', zweck: null });
  });
});

import { badgeCount } from '../src/core/assistant';
describe('App-Kennzeichen', () => {
  it('zählt je Einstellung', () => {
    const open = [{ severity: 'info' }, { severity: 'warnung' }, { severity: 'kritisch' }];
    expect(badgeCount(open, 'aus')).toBe(0);
    expect(badgeCount(open, 'wichtig')).toBe(2);
    expect(badgeCount(open, 'alle')).toBe(3);
  });
});

import { makeTemplate, templateIntent, validTemplates } from '../src/core/quickLink';
describe('Schnellvorlagen', () => {
  it('prüft Name, Werte und Anzahl', () => {
    const t = makeTemplate(' Bäcker ', { typ: 'ausgabe', betrag: '3,50', text: 'Bäckerei', zweck: ' ' }, [], T, 'id1');
    expect(t).toEqual({ id: 'id1', name: 'Bäcker', query: 'typ=ausgabe&betrag=3%2C50&text=B%C3%A4ckerei' });
    expect(templateIntent(t, T)).toEqual({ typ: 'ausgabe', betrag: '3,50', text: 'Bäckerei', zweck: null });
    expect(() => makeTemplate('bäcker', { typ: 'einkauf', artikel: 'Brot' }, [t], T, 'x')).toThrow('Name schon vergeben');
    expect(() => makeTemplate('X', { typ: 'ausgabe', betrag: 'viel' }, [], T, 'x')).toThrow('Betrag ungültig');
    expect(() => makeTemplate('X', { typ: 'test' }, [], T, 'x')).toThrow(QuickLinkError);
    expect(() => makeTemplate('', { typ: 'einkauf', artikel: 'Brot' }, [], T, 'x')).toThrow('Name fehlt');
    const many = Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: `V${i}`, query: 'typ=einkauf&artikel=A' }));
    expect(() => makeTemplate('neu', { typ: 'einkauf', artikel: 'Brot' }, many, T, 'x')).toThrow('Höchstens 12');
  });
  it('verwirft kaputte gespeicherte Vorlagen', () => {
    expect(validTemplates('x', T)).toEqual([]);
    expect(validTemplates([{ id: 'a', name: 'ok', query: 'typ=einkauf&artikel=Milch' }, { id: 'b', name: 'kaputt', query: 'typ=loeschen' }, { id: 1 }], T).map((t) => t.id)).toEqual(['a']);
  });
});
