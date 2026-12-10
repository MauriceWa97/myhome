import { describe, expect, it } from 'vitest';
import { parseSpoken, takeAmount, takeDate, takeQty, takeTime } from '../src/core/spoken';
import { buildCommand, parseCommand, parseQuickLink, QuickLinkError } from '../src/core/quickLink';

const T = '2026-12-10'; // Donnerstag

describe('Freitext/Sprache – Bausteine', () => {
  it('Datum', () => {
    expect(takeDate('müll rausbringen morgen', T)).toEqual({ date: '2026-12-11', rest: 'müll rausbringen' });
    expect(takeDate('übermorgen putzen', T).date).toBe('2026-12-12');
    expect(takeDate('am 24.12. geschenke', T).date).toBe('2026-12-24');
    expect(takeDate('am 05.01. steuer', T).date).toBe('2027-01-05'); // ohne Jahr, schon vorbei → nächstes Jahr
    expect(takeDate('am freitag', T).date).toBe('2026-12-11');
    expect(takeDate('am donnerstag', T).date).toBe('2026-12-17'); // heute ist Donnerstag → nächste Woche
    expect(takeDate('am 31.02. x', T).date).toBeNull();
  });
  it('Uhrzeit', () => {
    expect(takeTime('zahnarzt um 15 uhr').time).toBe('15:00');
    expect(takeTime('um 9:30 friseur').time).toBe('09:30');
    expect(takeTime('kein termin').time).toBeNull();
  });
  it('Betrag', () => {
    expect(takeAmount('25 euro lebensmittel').amount).toBe('25');
    expect(takeAmount('12,50 € tanken').amount).toBe('12,50');
    expect(takeAmount('zwölf euro kino').amount).toBe('12');
    expect(takeAmount('3 euro 50 bäcker').amount).toBe('3,50');
    expect(takeAmount('null euro').amount).toBeNull();
    expect(takeAmount('ohne betrag').amount).toBeNull();
  });
  it('Menge', () => {
    expect(takeQty('2 liter milch')).toEqual({ qty: '2', unit: 'l', rest: 'milch' });
    expect(takeQty('drei äpfel')).toEqual({ qty: '3', unit: null, rest: 'äpfel' });
    expect(takeQty('milch').qty).toBeNull();
  });
});

describe('Freitext/Sprache – Sätze (Siri-Beispiele aus dem Auftrag)', () => {
  it('„Siri, füge Milch zur Einkaufsliste hinzu.“', () => {
    expect(parseSpoken('Siri, füge Milch zur Einkaufsliste hinzu.', T)?.intent).toEqual({ typ: 'einkauf', artikel: 'Milch', menge: null });
    expect(parseSpoken('2 Liter Milch auf die Einkaufsliste', T)?.intent).toEqual({ typ: 'einkauf', artikel: 'Milch', menge: '2', einheit: 'l' });
    expect(parseSpoken('kaufe Brot', T)?.intent).toMatchObject({ typ: 'einkauf', artikel: 'Brot' });
  });
  it('„Siri, erfasse eine Ausgabe von 25 Euro für Lebensmittel.“', () => {
    const r = parseSpoken('Siri, erfasse eine Ausgabe von 25 Euro für Lebensmittel.', T)!;
    expect(r.intent).toEqual({ typ: 'ausgabe', betrag: '25', text: null, zweck: 'Lebensmittel' });
    expect(r.confidence).toBeGreaterThanOrEqual(0.9);
    const n = parseSpoken('12,50 € Tanken', T)!;
    expect(n.intent).toMatchObject({ typ: 'ausgabe', betrag: '12,50', zweck: 'Tanken' });
    expect(n.alternatives[0]).toMatchObject({ typ: 'einnahme' }); // mehrdeutig → Rückfrage möglich
    expect(parseSpoken('Einnahme 100 Euro Rückerstattung Strom', T)?.intent).toMatchObject({ typ: 'einnahme', betrag: '100' });
    const missing = parseSpoken('Ausgabe für Kino', T)!;
    expect(missing.notes).toContain('Betrag fehlt');
    expect(missing.confidence).toBeLessThan(0.6);
  });
  it('„Siri, erstelle eine Aufgabe für morgen.“ und Erinnerungen', () => {
    expect(parseSpoken('erstelle eine Aufgabe für morgen: Müll rausbringen', T)?.intent).toEqual({ typ: 'aufgabe', titel: 'Müll rausbringen', faellig: '2026-12-11' });
    const r = parseSpoken('Siri, erstelle eine Aufgabe für morgen.', T)!;
    expect(r.intent).toMatchObject({ typ: 'aufgabe', faellig: '2026-12-11' });
    expect(r.notes).toContain('Was ist zu tun?');
    expect(parseSpoken('erinnere mich am Freitag an Blumen gießen', T)?.intent).toEqual({ typ: 'aufgabe', titel: 'Blumen gießen', faellig: '2026-12-11' });
  });
  it('Termin, Zählerstand, Vorrat', () => {
    expect(parseSpoken('Termin am 15.12. um 14:30 Zahnarzt', T)?.intent).toEqual({ typ: 'termin', titel: 'Zahnarzt', datum: '2026-12-15', zeit: '14:30' });
    expect(parseSpoken('Zählerstand Strom 12.345,6', T)?.intent).toEqual({ typ: 'zaehler', zaehler: 'Strom', stand: '12345.6' });
    expect(parseSpoken('Wasser 456,2 m3', T)?.intent).toMatchObject({ typ: 'zaehler', zaehler: 'Wasser', stand: '456.2' });
    expect(parseSpoken('die Milch ist alle', T)?.intent).toMatchObject({ typ: 'vorrat', produkt: 'Milch' });
  });
  it('„Siri, öffne meine Einkaufsliste.“, Backup, Abwesenheit, Licht', () => {
    expect(parseSpoken('Siri, öffne meine Einkaufsliste.', T)?.intent).toEqual({ typ: 'oeffnen', ziel: 'einkaufsliste' });
    expect(parseSpoken('zeige die Finanzübersicht', T)?.intent).toEqual({ typ: 'oeffnen', ziel: 'finanzen' });
    expect(parseSpoken('Siri, starte ein MyHome-Backup.', T)?.intent).toEqual({ typ: 'backup' });
    expect(parseSpoken('Siri, aktiviere den Abwesenheitsmodus.', T)?.intent).toEqual({ typ: 'anwesenheit', status: 'abwesend' });
    expect(parseSpoken('ich bin wieder zu Hause', T)?.intent).toEqual({ typ: 'anwesenheit', status: 'anwesend' });
    expect(parseSpoken('Siri, schalte das Wohnzimmerlicht aus.', T)?.intent).toEqual({ typ: 'geraet', name: 'Wohnzimmerlicht', aktion: 'aus' });
    expect(parseSpoken('aktiviere die Szene Filmabend', T)?.intent).toEqual({ typ: 'szene', name: 'Filmabend' });
  });
  it('kurzer Text ohne Signalwort: niedrige Sicherheit mit Alternative', () => {
    const r = parseSpoken('Druckerpatronen', T)!;
    expect(r.confidence).toBeLessThan(0.6);
    expect(r.alternatives[0]).toMatchObject({ typ: 'einkauf', artikel: 'Druckerpatronen' });
    expect(parseSpoken('', T)).toBeNull();
  });
});

describe('Befehle über die Zwischenablage (11.3)', () => {
  it('myhome:-Befehl und Link werden erkannt, fremder Text nicht', () => {
    expect(parseCommand('myhome:typ=einkauf&artikel=Milch&menge=2&einheit=l', T)).toEqual({ typ: 'einkauf', artikel: 'Milch', menge: '2', einheit: 'l' });
    expect(parseCommand('MYHOME://typ=ausgabe&betrag=4,20&zweck=Bäcker', T)).toMatchObject({ typ: 'ausgabe', betrag: '4,20' });
    expect(parseCommand('https://mauricewa97.github.io/myhome/#/neu?typ=aufgabe&titel=Test&faellig=morgen', T)).toEqual({ typ: 'aufgabe', titel: 'Test', faellig: '2026-12-11' });
    expect(parseCommand('Hallo, das ist meine IBAN', T)).toBeNull();
    expect(parseCommand('javascript:alert(1)#/neu?typ=test', T)).toBeNull();
    expect(() => parseCommand('myhome:typ=unbekannt', T)).toThrow(QuickLinkError);
    expect(() => parseCommand(`myhome:typ=text&text=${'x'.repeat(2000)}`, T)).toThrow('zu lang');
  });
  it('neue Typen werden streng geprüft', () => {
    expect(parseQuickLink('#/neu?typ=termin&titel=Zahnarzt&datum=morgen&zeit=09:15', T)).toEqual({ typ: 'termin', titel: 'Zahnarzt', datum: '2026-12-11', zeit: '09:15' });
    expect(() => parseQuickLink('#/neu?typ=termin&titel=X&zeit=25:00', T)).toThrow('Uhrzeit');
    expect(parseQuickLink('#/neu?typ=oeffnen&ziel=Einkaufsliste', T)).toEqual({ typ: 'oeffnen', ziel: 'einkaufsliste' });
    expect(() => parseQuickLink('#/neu?typ=oeffnen&ziel=../../etc', T)).toThrow('Ziel');
    expect(parseQuickLink('#/neu?typ=anwesenheit&status=abwesend', T)).toEqual({ typ: 'anwesenheit', status: 'abwesend' });
    expect(() => parseQuickLink('#/neu?typ=anwesenheit&status=vielleicht', T)).toThrow();
    expect(parseQuickLink('#/neu?typ=geraet&name=Stehlampe&aktion=aus', T)).toEqual({ typ: 'geraet', name: 'Stehlampe', aktion: 'aus' });
    expect(() => parseQuickLink('#/neu?typ=tag&id=AB<script>', T)).toThrow('Tag');
    expect(parseQuickLink('#/neu?typ=tag&id=k3j9x2ab', T)).toEqual({ typ: 'tag', id: 'k3j9x2ab' });
    expect(parseQuickLink('#/neu?typ=bestellung&beschreibung=Laufschuhe&betrag=89,90', T)).toMatchObject({ typ: 'bestellung', beschreibung: 'Laufschuhe', betrag: '89,90' });
    expect(() => parseQuickLink('#/neu?typ=einnahme&betrag=-5x', T)).toThrow('Betrag');
  });
  it('buildCommand ist das Gegenstück', () => {
    const c = buildCommand({ typ: 'einkauf', artikel: 'Kaffee', menge: '' });
    expect(c).toBe('myhome:typ=einkauf&artikel=Kaffee');
    expect(parseCommand(c, T)).toMatchObject({ typ: 'einkauf', artikel: 'Kaffee' });
  });
});
