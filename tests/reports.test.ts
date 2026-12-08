import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger } from '../src/modules/finance/ledger';
import { money, parseEuroInput } from '../src/core/money';
import { csvAmount, csvField, exportFileName, transactionsCsv } from '../src/modules/finance/export';
import { parseCsv } from '../src/modules/finance/csvImport';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  const giro = await ledger.createAccount({ name: 'Girokonto Test', kind: 'giro', openingDate: '2026-01-01' });
  const spar = await ledger.createAccount({ name: 'Tagesgeld Test', kind: 'spar', openingDate: '2026-01-01' });
  const handwerk = await ledger.createCategory({ name: 'Handwerker Test', kind: 'ausgabe', isTaxRelevant: true });
  const essen = await ledger.createCategory({ name: 'Essen Test', kind: 'ausgabe' });
  await ledger.addTransaction({ accountId: giro, date: '2026-01-31', amount: parseEuroInput('2.000,00'), counterparty: 'Arbeitgeber Muster', purpose: 'Gehalt Januar' });
  await ledger.addTransaction({ accountId: giro, date: '2026-02-03', amount: parseEuroInput('-12,34'), counterparty: 'Bäckerei Beispiel', categoryId: essen });
  await ledger.addTransaction({ accountId: giro, date: '2026-02-10', amount: parseEuroInput('-250,00'), counterparty: 'Malerbetrieb Muster', purpose: 'Rechnung 50%_A', categoryId: handwerk });
  await ledger.addTransaction({ accountId: giro, date: '2026-02-12', amount: parseEuroInput('-40,00'), counterparty: '=HYPERLINK("x")', purpose: 'Spende', isTaxRelevant: true });
  await ledger.addTransaction({ accountId: giro, date: '2026-02-20', amount: parseEuroInput('-99,00'), counterparty: 'Geplant GmbH', status: 'geplant' });
  await ledger.addTransfer({ fromAccountId: giro, toAccountId: spar, date: '2026-02-15', amount: parseEuroInput('500') });
  return { ledger, giro, spar, handwerk, essen };
}

describe('Suche und Filter', () => {
  it('Freitext findet Gegenpartei/Zweck ohne Groß-/Kleinschreibung; % und _ sind keine Platzhalter', async () => {
    const { ledger } = await setup();
    expect((await ledger.transactions({ text: 'BÄCKEREI' })).map((t) => t.counterparty)).toEqual(['Bäckerei Beispiel']);
    expect((await ledger.transactions({ text: 'gehalt' })).length).toBe(1);
    expect((await ledger.transactions({ text: '50%_a' })).length).toBe(1);
    expect((await ledger.transactions({ text: '%' })).length).toBe(1);
    expect((await ledger.transactions({ text: '_' })).length).toBe(1);
  });

  it('Kategorie, ohne Kategorie, Art, Status, Steuer, Betragsspanne, Zeitraum', async () => {
    const { ledger, essen } = await setup();
    expect((await ledger.transactions({ categoryId: essen })).length).toBe(1);
    // ohne Kategorie: Gehalt (keine Regel), Spende, Geplant – Umbuchungen nie
    const ohne = await ledger.transactions({ categoryId: 'ohne' });
    expect(ohne.every((t) => !t.category_id && !t.transfer_group_id)).toBe(true);
    expect((await ledger.transactions({ kind: 'umbuchung' })).length).toBe(2);
    expect((await ledger.transactions({ kind: 'einnahme' })).length).toBe(1);
    expect((await ledger.transactions({ kind: 'ausgabe', status: 'tatsaechlich' })).length).toBe(3);
    expect((await ledger.transactions({ status: 'geplant' })).length).toBe(1);
    const tax = await ledger.transactions({ taxOnly: true });
    expect(tax.map((t) => t.counterparty).sort()).toEqual(['=HYPERLINK("x")', 'Malerbetrieb Muster']);
    const range = await ledger.transactions({ minAbs: money(4000), maxAbs: money(25000), kind: 'ausgabe' });
    expect(range.map((t) => t.amount.minor).sort((a, b) => (a < b ? -1 : 1))).toEqual([-25000n, -9900n, -4000n]);
    expect((await ledger.transactions({ from: '2026-02-01', to: '2026-02-11' })).length).toBe(2);
    const t = (await ledger.transactions({ text: 'Maler' }))[0]!;
    expect(t.account_name).toBe('Girokonto Test');
    expect(t.category_tax).toBe(1);
  });
});

describe('Berichte', () => {
  it('Monatssummen: 12 Monate, nur gebucht, ohne Umbuchungen', async () => {
    const { ledger } = await setup();
    const m = await ledger.monthlyTotals(2026);
    expect(m).toHaveLength(12);
    expect(m[0]).toMatchObject({ month: '2026-01' });
    expect(m[0]!.income.minor).toBe(200000n);
    expect(m[1]!.expense.minor).toBe(-(1234n + 25000n + 4000n));
    expect(m[1]!.net.minor).toBe(-30234n);
    expect(m[11]!.net.minor).toBe(0n);
  });

  it('steuerlich relevante Summen (Buchung oder Kategorie markiert)', async () => {
    const { ledger } = await setup();
    const t = await ledger.taxRelevantTotals('2026-01-01', '2026-12-31');
    expect(t.count).toBe(2);
    expect(t.expense.minor).toBe(-29000n);
    expect(t.income.minor).toBe(0n);
  });
});

describe('CSV-Export', () => {
  it('schützt vor Formel-Injektion und maskiert Sonderzeichen', () => {
    expect(csvField('=SUMME(A1)')).toBe("'=SUMME(A1)");
    expect(csvField('+49 30')).toBe("'+49 30");
    expect(csvField('-x')).toBe("'-x");
    expect(csvField('@cmd')).toBe("'@cmd");
    expect(csvField('a;b')).toBe('"a;b"');
    expect(csvField('Er sagte "hi"')).toBe('"Er sagte ""hi"""');
    expect(csvField(null)).toBe('');
  });

  it('Beträge mit Dezimalkomma, ohne Tausenderpunkt, exakt', () => {
    expect(csvAmount(-123456n)).toBe('-1234,56');
    expect(csvAmount(5n)).toBe('0,05');
    expect(csvAmount(0n)).toBe('0,00');
    expect(csvAmount(-1n)).toBe('-0,01');
  });

  it('erzeugt eine wieder einlesbare Datei (BOM, Semikolon, CRLF)', async () => {
    const { ledger } = await setup();
    const txs = await ledger.transactions({ from: '2026-02-01', to: '2026-02-28' });
    const csv = transactionsCsv(txs);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('\r\n');
    const rows = parseCsv(csv.slice(1), ';');
    expect(rows[0]![0]).toBe('Datum');
    expect(rows.length - 1).toBe(txs.length);
    const maler = rows.find((r) => r[3] === 'Malerbetrieb Muster')!;
    expect(maler).toEqual(['10.02.2026', '', 'Girokonto Test', 'Malerbetrieb Muster', 'Rechnung 50%_A', 'Handwerker Test', '-250,00', 'gebucht', 'nein', 'ja', '']);
    expect(rows.find((r) => r[3]?.includes('HYPERLINK'))![3]).toBe('\'=HYPERLINK("x")');
    expect(rows.filter((r) => r[8] === 'ja')).toHaveLength(2);
    expect(rows.find((r) => r[3] === 'Geplant GmbH')![7]).toBe('geplant');
    expect(exportFileName('Buchungen', '2026-02-01', '2026-02-28')).toBe('MyHome-Buchungen_2026-02-01_bis_2026-02-28.csv');
  });
});
