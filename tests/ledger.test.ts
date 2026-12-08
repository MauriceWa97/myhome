import { describe, expect, it } from 'vitest';
import { migratedDb } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Ledger, LedgerError } from '../src/modules/finance/ledger';
import { money, parseEuroInput, formatMoney } from '../src/core/money';
import { schemaVersions } from '../src/core/db/migrations';
import { search } from '../src/core/search';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const ledger = new Ledger(db, store);
  const giro = await ledger.createAccount({ name: 'Girokonto Test', kind: 'giro', openingBalance: parseEuroInput('1.000,00'), openingDate: '2026-12-01' });
  const spar = await ledger.createAccount({ name: 'Tagesgeld Test', kind: 'spar', openingDate: '2026-12-01' });
  return { db, store, ledger, giro, spar };
}
const bal = async (l: Ledger, id: string) => (await l.accounts()).find((a) => a.id === id)!;

describe('Haushaltsbuch', () => {
  it('Migration finance.ledger v1 ist angelegt', async () => {
    const { db } = await setup();
    expect((await schemaVersions(db))['finance.ledger']).toBe(1);
  });

  it('Kontostand = Anfangssaldo + gebuchte Beträge, exakt in Cent', async () => {
    const { ledger, giro } = await setup();
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: parseEuroInput('-0,10'), counterparty: 'Bäckerei' });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: parseEuroInput('-0,20'), counterparty: 'Bäckerei' });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-03', amount: parseEuroInput('2.500,00'), counterparty: 'Arbeitgeber' });
    expect(formatMoney((await bal(ledger, giro)).balance)).toBe('3.499,70 €');
  });

  it('Buchungen vor dem Startdatum zählen nicht zum Kontostand', async () => {
    const { ledger, giro } = await setup();
    await ledger.addTransaction({ accountId: giro, date: '2026-11-30', amount: money(-5000) });
    expect((await bal(ledger, giro)).balance.minor).toBe(100000n);
  });

  it('geplant vs. tatsächlich', async () => {
    const { ledger, giro } = await setup();
    const id = await ledger.addTransaction({ accountId: giro, date: '2026-12-15', amount: money(-80000), counterparty: 'Vermieter', status: 'geplant' });
    let a = await bal(ledger, giro);
    expect(a.balance.minor).toBe(100000n);
    expect(a.plannedBalance.minor).toBe(20000n);
    await ledger.markActual(id);
    a = await bal(ledger, giro);
    expect(a.balance.minor).toBe(20000n);
  });

  it('Umbuchung: zwei Seiten, Summe 0, keine Einnahme/Ausgabe', async () => {
    const { ledger, giro, spar } = await setup();
    await ledger.addTransfer({ fromAccountId: giro, toAccountId: spar, date: '2026-12-05', amount: parseEuroInput('300') });
    await ledger.addTransaction({ accountId: giro, date: '2026-12-05', amount: parseEuroInput('-45,99'), counterparty: 'Supermarkt' });
    expect((await bal(ledger, giro)).balance.minor).toBe(100000n - 30000n - 4599n);
    expect((await bal(ledger, spar)).balance.minor).toBe(30000n);
    const t = await ledger.totals('2026-12-01', '2026-12-31');
    expect(t.income.minor).toBe(0n);
    expect(t.expense.minor).toBe(-4599n);
    const txs = await ledger.transactions({ accountId: spar });
    expect(txs[0]!.counter_account_id).toBe(giro);
  });

  it('Umbuchung ändern ändert beide Seiten; Löschen und Wiederherstellen gemeinsam', async () => {
    const { ledger, store, giro, spar } = await setup();
    const g = await ledger.addTransfer({ fromAccountId: giro, toAccountId: spar, date: '2026-12-05', amount: money(10000) });
    await ledger.updateTransfer(g, { amount: money(25000) });
    expect((await bal(ledger, spar)).balance.minor).toBe(25000n);
    expect((await bal(ledger, giro)).balance.minor).toBe(75000n);
    const leg = (await ledger.transactions({ accountId: giro }))[0]!;
    await expect(ledger.updateTransaction(leg.id, { amount: money(-1) })).rejects.toThrow(LedgerError);
    await ledger.deleteTransaction(leg.id);
    expect((await bal(ledger, spar)).balance.minor).toBe(0n);
    expect((await store.trash()).filter((t) => t.table === 'fin_transaction')).toHaveLength(2);
    await store.restore('fin_transaction', leg.id);
    expect((await bal(ledger, spar)).balance.minor).toBe(25000n);
    expect((await bal(ledger, giro)).balance.minor).toBe(75000n);
  });

  it('lehnt ungültige Eingaben ab', async () => {
    const { ledger, giro } = await setup();
    await expect(ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: money(0) })).rejects.toThrow('nicht 0');
    await expect(ledger.addTransaction({ accountId: giro, date: '02.12.2026', amount: money(1) })).rejects.toThrow('Datum');
    await expect(ledger.addTransaction({ accountId: 'gibt-es-nicht', date: '2026-12-02', amount: money(1) })).rejects.toThrow('Konto');
    await expect(ledger.addTransfer({ fromAccountId: giro, toAccountId: giro, date: '2026-12-02', amount: money(1) })).rejects.toThrow();
    await expect(ledger.createAccount({ name: 'X', kind: 'giro', openingDate: '2026-12-01', ibanLast4: 'DE12' })).rejects.toThrow('IBAN');
  });

  it('Buchungen sind durchsuchbar, Konten archivierbar', async () => {
    const { db, ledger, giro } = await setup();
    await ledger.addTransaction({ accountId: giro, date: '2026-12-02', amount: money(-1299), counterparty: 'Streamingdienst', purpose: 'Monatsabo Dezember' });
    const hits = await search(db, 'monatsabo', new Set(['finance.ledger']));
    expect(hits.some((h) => h.entity_type === 'fin_transaction')).toBe(true);
    await ledger.updateAccount(giro, { archived: true });
    expect((await ledger.accounts()).map((a) => a.id)).not.toContain(giro);
    expect((await ledger.accounts({ includeArchived: true })).map((a) => a.id)).toContain(giro);
  });

  it('Simulationsraum schreibt is_simulated = 1', async () => {
    const db = await migratedDb();
    const ledger = new Ledger(db, new EntityStore(db, 'simulation'));
    await ledger.createAccount({ name: 'Sim', kind: 'giro', openingDate: '2026-12-01' });
    expect(await db.query('SELECT is_simulated FROM fin_account')).toEqual([{ is_simulated: 1 }]);
  });
});
