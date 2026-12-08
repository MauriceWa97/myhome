import { formatMoney } from '../../core/money';
import type { Transaction } from './ledger';

/**
 * CSV-Export (Excel-/Numbers-tauglich, deutsche Schreibweise): UTF-8 mit BOM, Semikolon,
 * Dezimalkomma. Schutz vor Formel-Injektion: Textfelder, die mit = + - @ beginnen, erhalten
 * ein vorangestelltes Apostroph.
 */
const FORMULA = /^[=+\-@\t\r]/;

export function csvField(v: string | null | undefined, text = true): string {
  let s = v ?? '';
  if (text && FORMULA.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Betrag ohne Tausenderpunkt und ohne Währungszeichen: -1234,56 */
export function csvAmount(minor: bigint): string {
  const neg = minor < 0n;
  const a = neg ? -minor : minor;
  return `${neg ? '-' : ''}${a / 100n},${(a % 100n).toString().padStart(2, '0')}`;
}

const deDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '');

export function transactionsCsv(txs: Transaction[]): string {
  const header = ['Datum', 'Wertstellung', 'Konto', 'Empfänger/Auftraggeber', 'Verwendungszweck', 'Kategorie', 'Betrag (EUR)', 'Status', 'Umbuchung', 'Steuerlich relevant', 'Notiz'];
  const lines = txs.map((t) => [
    deDate(t.booking_date), deDate(t.value_date), csvField(t.account_name), csvField(t.counterparty), csvField(t.purpose), csvField(t.category_name),
    csvAmount(t.amount.minor), t.status === 'geplant' ? 'geplant' : 'gebucht', t.transfer_group_id ? 'ja' : 'nein',
    t.is_tax_relevant || t.category_tax ? 'ja' : 'nein', csvField(t.notes),
  ].join(';'));
  return '﻿' + [header.join(';'), ...lines].join('\r\n') + '\r\n';
}

export function exportFileName(prefix: string, from?: string, to?: string): string {
  const range = from && to ? `_${from}_bis_${to}` : '';
  return `MyHome-${prefix}${range}.csv`;
}

/** Für Berichte: Betrag als Text. */
export const fmt = formatMoney;
