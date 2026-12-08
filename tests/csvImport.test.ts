import { describe, expect, it } from 'vitest';
import { analyzeFile, classifyRows, decodeText, mapRows, parseAmountCents, parseCsv, parseDateDe } from '../src/modules/finance/csvImport';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { money } from '../src/core/money';

const utf8 = (s: string) => new TextEncoder().encode(s);
/** Windows-1252 für die Testdaten (nur Latin-1-Zeichen). */
const cp1252 = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

// Synthetische Beispieldateien im Stil der Bankexporte (keine echten Daten).
const SPARKASSE = `"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Sammlerreferenz";"Lastschrift Ursprungsbetrag";"Auslagenersatz Ruecklastschrift";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"
"DE00123456780000000000";"03.12.26";"03.12.26";"KARTENZAHLUNG";"Einkauf Filiale 12";"";"";"";"";"";"";"Supermarkt Beispiel GmbH";"DE00999999990000000000";"TESTDEFFXXX";"-45,99";"EUR";"Umsatz gebucht"
"DE00123456780000000000";"01.12.26";"01.12.26";"GUTSCHR. UEBERWEISUNG";"Gehalt Dezember";"";"";"";"";"";"";"Arbeitgeber Muster AG";"DE00888888880000000000";"TESTDEFFXXX";"2.500,00";"EUR";"Umsatz gebucht"
`;
const ING = `Umsatzanzeige;Datei erstellt am: 08.12.2026 10:00
;Letztes Update: aktuell

IBAN;DE00 1234 5678 0000 0000 00
Kontoname;Girokonto
Bank;ING
Kunde;Max Muster
Zeitraum;01.12.2026 - 08.12.2026
Saldo;1.234,56;EUR

Sortierung;Datum absteigend

Buchung;Valuta;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung
05.12.2026;05.12.2026;Bäckerei Groß;Lastschrift;Brötchen;1.234,56;EUR;-3,20;EUR
04.12.2026;04.12.2026;Stadtwerke Beispiel;Lastschrift;Abschlag Strom;1.237,76;EUR;-62,00;EUR
`;
const DKB = `﻿"Girokonto";"DE00123456780000000000"
""
"Kontostand vom 08.12.2026:";"1.000,00 €"
""
"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"
"08.12.26";"08.12.26";"Vorgemerkt";"Max Muster";"Online-Shop Beispiel";"Bestellung 4711";"Ausgang";"DE00";"-19,99 €";"";"";""
"06.12.26";"06.12.26";"Gebucht";"Erika Beispiel";"Max Muster";"Rückzahlung Kino";"Eingang";"DE00";"12,50 €";"";"";""
"05.12.26";"05.12.26";"Gebucht";"Max Muster";"Streamingdienst";"Abo Dezember";"Ausgang";"DE00";"-12,99 €";"";"";""
`;
const GENERIC_SOLL_HABEN = `Datum,Empfänger,Verwendungszweck,Soll,Haben
2026-12-02,Kiosk,Zeitung,"2,50",
2026-12-02,Freundin,Auslage,,"10,00"
`;

describe('CSV: Grundlagen', () => {
  it('Beträge in allen üblichen Schreibweisen', () => {
    expect(parseAmountCents('1.234,56')).toBe(123456n);
    expect(parseAmountCents('-1.234,56 €')).toBe(-123456n);
    expect(parseAmountCents('1234.56')).toBe(123456n);
    expect(parseAmountCents('1,234.56')).toBe(123456n);
    expect(parseAmountCents('12,34-')).toBe(-1234n);
    expect(parseAmountCents('+0,10')).toBe(10n);
    expect(parseAmountCents('1.000')).toBe(100000n);
    expect(parseAmountCents('(5,00)')).toBe(-500n);
    expect(parseAmountCents('12,345')).toBeNull();
    expect(parseAmountCents('abc')).toBeNull();
  });
  it('Datumsangaben', () => {
    expect(parseDateDe('03.12.26')).toBe('2026-12-03');
    expect(parseDateDe('3.2.2026')).toBe('2026-02-03');
    expect(parseDateDe('2026-12-02')).toBe('2026-12-02');
    expect(parseDateDe('31.02.2026')).toBeNull();
  });
  it('CSV mit Anführungszeichen und Zeilenumbruch im Feld', () => {
    expect(parseCsv('a;"b;c";"d ""x"""\n"zeile\nzwei";2', ';')).toEqual([['a', 'b;c', 'd "x"'], ['zeile\nzwei', '2']]);
  });
  it('Zeichensatz: UTF-8 mit BOM und Windows-1252', () => {
    expect(decodeText(utf8('﻿Ärger'))).toBe('Ärger');
    expect(decodeText(cp1252('Bäckerei Groß'))).toBe('Bäckerei Groß');
  });
});

describe('CSV: Bankformate', () => {
  it('Sparkasse CSV-CAMT V2', () => {
    const f = analyzeFile(utf8(SPARKASSE));
    expect(f.profile?.id).toBe('sparkasse-camt-v2');
    const rows = mapRows(f, f.mapping);
    expect(rows[0]).toMatchObject({ date: '2026-12-03', amountMinor: -4599n, counterparty: 'Supermarkt Beispiel GmbH', purpose: 'Einkauf Filiale 12' });
    expect(rows[1]!.amountMinor).toBe(250000n);
  });
  it('ING mit Vorspann in Windows-1252', () => {
    const f = analyzeFile(cp1252(ING));
    expect(f.profile?.id).toBe('ing');
    const rows = mapRows(f, f.mapping);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: '2026-12-05', amountMinor: -320n, counterparty: 'Bäckerei Groß', purpose: 'Brötchen' });
  });
  it('DKB ab 2023: Vorgemerkt, Gegenpartei je Richtung', () => {
    const f = analyzeFile(utf8(DKB));
    expect(f.profile?.id).toBe('dkb-2023');
    const rows = mapRows(f, f.mapping);
    expect(rows[0]!.pending).toBe(true);
    expect(rows[1]).toMatchObject({ amountMinor: 1250n, counterparty: 'Erika Beispiel' });
    expect(rows[2]).toMatchObject({ amountMinor: -1299n, counterparty: 'Streamingdienst' });
  });
  it('Unbekanntes Format mit Soll/Haben-Spalten', () => {
    const f = analyzeFile(utf8(GENERIC_SOLL_HABEN));
    expect(f.profile).toBeNull();
    const rows = mapRows(f, f.mapping);
    expect(rows.map((r) => r.amountMinor)).toEqual([-250n, 1000n]);
  });
  it('lehnt Dateien ohne erkennbare Kopfzeile ab', () => {
    expect(() => analyzeFile(utf8('foo;bar\n1;2\n'))).toThrow('Kopfzeile');
  });
});

describe('CSV: Dubletten und Import', () => {
  async function setup() {
    const db = await migratedDb();
    const ledger = new Ledger(db, new EntityStore(db, 'produktiv'));
    const acc = await ledger.createAccount({ name: 'Giro', kind: 'giro', openingDate: '2026-11-01' });
    return { db, ledger, acc };
  }
  const csv = `Datum;Empfänger;Verwendungszweck;Betrag
02.12.2026;Café;Kaffee;-3,50
02.12.2026;Café;Kaffee;-3,50
02.12.2026;Bäcker;Kaffee;-3,50
03.12.2026;Tankstelle;Tanken;-60,00
`;

  it('Import, erneuter Import erkennt alles als Dublette, gleiche Beträge mit anderer Gegenpartei sind keine Dublette', async () => {
    const { ledger, acc } = await setup();
    const f = analyzeFile(utf8(csv));
    let rows = await classifyRows(acc, mapRows(f, f.mapping), await ledger.existingForImport(acc));
    expect(rows.map((r) => r.state)).toEqual(['neu', 'neu', 'neu', 'neu']);
    expect((await ledger.importRows(acc, rows, { fileName: 'test.csv', profile: null })).imported).toBe(4);
    expect((await ledger.accounts())[0]!.balance.minor).toBe(-7050n);

    rows = await classifyRows(acc, mapRows(f, f.mapping), await ledger.existingForImport(acc));
    expect(rows.map((r) => r.state)).toEqual(['dublette', 'dublette', 'dublette', 'dublette']);
    expect((await ledger.importRows(acc, rows, { fileName: 'test.csv', profile: null })).imported).toBe(0);
  });

  it('manuell erfasste Buchung wird als mögliche Dublette erkannt', async () => {
    const { ledger, acc } = await setup();
    await ledger.addTransaction({ accountId: acc, date: '2026-12-04', amount: money(-6000), counterparty: 'Tanken' });
    const f = analyzeFile(utf8(csv));
    const rows = await classifyRows(acc, mapRows(f, f.mapping), await ledger.existingForImport(acc));
    expect(rows[3]!.state).toBe('moeglich');
    expect(rows[3]!.selected).toBe(false);
  });

  it('Import wird kategorisiert und lässt sich rückgängig machen', async () => {
    const { ledger, acc } = await setup();
    await ledger.ensureDefaultCategories();
    const mob = (await ledger.categories()).find((c) => c.name === 'Mobilität')!;
    await ledger.createRule({ field: 'gegenpartei', op: 'enthaelt', value: 'tankstelle', direction: 'ausgabe', categoryId: mob.id, priority: 100 });
    const f = analyzeFile(utf8(csv));
    const rows = await classifyRows(acc, mapRows(f, f.mapping), await ledger.existingForImport(acc));
    const { batchId } = await ledger.importRows(acc, rows, { fileName: 'test.csv', profile: null });
    expect((await ledger.transactions()).find((t) => t.counterparty === 'Tankstelle')?.category_name).toBe('Mobilität');
    expect((await ledger.imports())[0]).toMatchObject({ rows_total: 4, rows_imported: 4, file_name: 'test.csv' });
    expect(await ledger.undoImport(batchId)).toBe(4);
    expect(await ledger.transactions()).toHaveLength(0);
    // nach Rückgängig wieder importierbar
    const again = await classifyRows(acc, mapRows(f, f.mapping), await ledger.existingForImport(acc));
    expect(again.every((r) => r.state === 'neu')).toBe(true);
  });
});
