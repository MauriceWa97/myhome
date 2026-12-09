import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { Ledger } from '../finance/ledger';
import { formatMoney } from '../../core/money';
import { Orders, type Order } from './orders';

/** Hinweisregeln Bestellungen & Retouren. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Orders(db, null as unknown as EntityStore, Ledger.reader(db));
const de = (d: string) => d.split('-').reverse().join('.');
const name = (o: Order) => `${o.description} (${o.merchant})`;

function rule(id: string, description: string, attention: Order['attention'], build: (o: Order) => { severity: 'info' | 'warnung'; title: string; explanation: string; key: string }): NoticeRule {
  return {
    id,
    description,
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).list(today)).filter((o) => o.attention === attention).map((o) => {
        const b = build(o);
        return { dedupeKey: `${o.id}:${b.key}`, severity: b.severity, title: b.title, explanation: b.explanation, sourceId: o.id };
      });
    },
  };
}

export const ORDER_NOTICE_RULES: NoticeRule[] = [
  rule('orders.rueckgabe-bald', 'Erinnert, wenn die Rückgabefrist einer gelieferten Bestellung in 7 Tagen oder früher endet.', 'rueckgabe-bald', (o) => ({
    severity: 'warnung', key: o.returnBy!,
    title: `Rückgabe bis ${de(o.returnBy!)}: ${o.description}`,
    explanation: `${name(o)} wurde am ${de(o.received_on!)} geliefert. ${o.manual_return_deadline ? `Frist manuell eingetragen (${o.manual_note ?? ''}).` : (o.computed?.steps ?? []).join(' ')} Wenn du die Ware behalten willst, kannst du den Hinweis ignorieren.`,
  })),
  rule('orders.lieferung-ueberfaellig', 'Meldet Bestellungen, deren erwarteter Liefertermin verstrichen ist.', 'lieferung-ueberfaellig', (o) => ({
    severity: 'info', key: o.expected_on!,
    title: `Lieferung überfällig: ${o.description}`,
    explanation: `${name(o)} sollte bis ${de(o.expected_on!)} ankommen${o.tracking_no ? ` (Sendung ${o.tracking_no}${o.carrier ? `, ${o.carrier}` : ''})` : ''}. Trag die Lieferung ein oder frag beim Händler nach.`,
  })),
  rule('orders.erstattung-ueberfaellig', 'Meldet Retouren, deren Erstattung länger als 14 Tage nach dem Widerruf aussteht.', 'erstattung-ueberfaellig', (o) => ({
    severity: 'warnung', key: o.refundDue!,
    title: `Erstattung überfällig: ${o.description}`,
    explanation: `Rückgabe erklärt am ${de(o.return_started_on!)}, offen sind noch ${formatMoney(o.refundOpen)}. Nach § 357 Abs. 1 BGB muss der Händler binnen 14 Tagen erstatten (fällig ${de(o.refundDue!)}); er darf aber warten, bis die Ware zurück ist oder du den Versand nachweist.`,
  })),
  rule('orders.retoure-absenden', 'Erinnert, eine angemeldete Rückgabe auch abzuschicken (10 Tage nach Anmeldung).', 'retoure-absenden', (o) => ({
    severity: 'info', key: o.return_started_on!,
    title: `Retoure noch nicht abgeschickt: ${o.description}`,
    explanation: `Rückgabe angemeldet am ${de(o.return_started_on!)}. Beim Widerruf muss die Ware innerhalb von 14 Tagen zurückgeschickt werden (§ 357 Abs. 1 BGB). Trag den Versand mit Sendungsnummer ein, sobald sie unterwegs ist.`,
  })),
];
