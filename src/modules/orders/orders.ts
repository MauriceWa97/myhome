import type { SqlDatabase, SqlValue } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';
import type { Ledger, Transaction } from '../finance/ledger';
import { addDays } from '../finance/recurrence';

/** Bestellungen & Retouren (Modul 06). Buchungen nur über die Haushaltsbuch-API. */

export class OrderError extends Error {}

export type DeliveryStatus = 'bestellt' | 'versendet' | 'geliefert' | 'storniert';
export type ReturnStatus = 'keine' | 'angemeldet' | 'versendet' | 'erhalten' | 'erstattet' | 'abgelehnt';
export const DELIVERY_LABEL: Record<DeliveryStatus, string> = { bestellt: 'bestellt', versendet: 'unterwegs', geliefert: 'geliefert', storniert: 'storniert' };
export const RETURN_LABEL: Record<ReturnStatus, string> = { keine: '–', angemeldet: 'Rückgabe angemeldet', versendet: 'Retoure unterwegs', erhalten: 'Retoure beim Händler', erstattet: 'erstattet', abgelehnt: 'Rückgabe abgelehnt' };
export const LEGAL_WITHDRAWAL_DAYS = 14;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;
const de = (d: string) => d.split('-').reverse().join('.');
const WEEKDAY = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const weekday = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay();

export interface ReturnDeadline { date: string; days: number; source: 'gesetz' | 'haendler'; steps: string[] }

/**
 * Rückgabe-/Widerrufsfrist ab Erhalt der Ware. Gesetzlich 14 Tage bei Fernabsatz (§ 355 Abs. 2, § 356 Abs. 2 Nr. 1a BGB);
 * der Tag des Erhalts zählt nicht mit (§ 187 Abs. 1 BGB). Eine längere Rückgabefrist des Händlers gilt, wenn angegeben.
 * Fällt das Ende auf Samstag, Sonntag oder Feiertag, verlängert § 193 BGB auf den nächsten Werktag – MyHome nennt
 * vorsichtshalber das frühere Datum und weist darauf hin.
 */
export function returnDeadline(o: { receivedOn: string; isDistance: boolean; merchantDays?: number | null }): ReturnDeadline | null {
  if (!DATE.test(o.receivedOn)) return null;
  const legal = o.isDistance ? LEGAL_WITHDRAWAL_DAYS : 0;
  const merchant = o.merchantDays ?? 0;
  const days = Math.max(legal, merchant);
  if (days <= 0) return null;
  const source = merchant > legal ? 'haendler' : 'gesetz';
  const date = addDays(o.receivedOn, days);
  const steps = [
    `Ware erhalten am ${de(o.receivedOn)}; dieser Tag zählt nicht mit.`,
    source === 'gesetz'
      ? `Gesetzliches Widerrufsrecht bei Online-/Fernabsatzkauf: 14 Tage${merchant ? ` (Händlerfrist ${merchant} Tage ist kürzer)` : ''}.`
      : `Rückgabefrist laut Händler: ${merchant} Tage${legal ? ' (länger als die gesetzlichen 14 Tage)' : ''}; Beginn ab Erhalt angenommen – bitte Händlerbedingungen prüfen.`,
    `Fristende: ${WEEKDAY[weekday(date)]}, ${de(date)}. Rechtzeitiges Absenden des Widerrufs genügt.`,
  ];
  const wd = weekday(date);
  if (source === 'gesetz' && (wd === 0 || wd === 6)) steps.push('Das Ende fällt auf ein Wochenende; nach § 193 BGB verschiebt es sich auf den nächsten Werktag. MyHome erinnert vorsichtshalber zum früheren Datum.');
  return { date, days, source, steps };
}

export interface OrderRow {
  id: string; merchant: string; description: string; order_no: string | null; order_date: string; total_minor: number; payment_tx_id: string | null;
  delivery_status: DeliveryStatus; carrier: string | null; tracking_no: string | null; expected_on: string | null; received_on: string | null;
  is_distance: number; merchant_return_days: number | null; manual_return_deadline: string | null; manual_note: string | null;
  return_status: ReturnStatus; return_started_on: string | null; return_sent_on: string | null; return_tracking: string | null;
  refund_expected_minor: number | null; refund_received_minor: number; refund_on: string | null; refund_tx_id: string | null; notes: string | null; version: number;
}
export interface Order extends OrderRow {
  total: Money;
  refundExpected: Money | null;
  refundReceived: Money;
  refundOpen: Money;
  computed: ReturnDeadline | null;
  /** Gültige Rückgabefrist (manuelle Korrektur vor Berechnung), nur solange keine Rückgabe läuft. */
  returnBy: string | null;
  /** Spätestes Datum für die Erstattung (14 Tage nach Widerruf, § 357 Abs. 1 BGB). */
  refundDue: string | null;
  attention: 'rueckgabe-bald' | 'lieferung-ueberfaellig' | 'erstattung-ueberfaellig' | 'retoure-absenden' | null;
}
export interface OrderInput {
  merchant: string; description: string; orderNo?: string | null; orderDate: string; total: Money; isDistance?: boolean; merchantReturnDays?: number | null;
  carrier?: string | null; trackingNo?: string | null; expectedOn?: string | null; notes?: string | null;
}

export function enrichOrder(r: OrderRow, today: string): Order {
  const total = money(r.total_minor);
  const refundExpected = r.refund_expected_minor === null ? null : money(r.refund_expected_minor);
  const refundReceived = money(r.refund_received_minor);
  const open = refundExpected && ['angemeldet', 'versendet', 'erhalten'].includes(r.return_status) ? refundExpected.minor - refundReceived.minor : 0n;
  const computed = r.received_on ? returnDeadline({ receivedOn: r.received_on, isDistance: !!r.is_distance, merchantDays: r.merchant_return_days }) : null;
  const returnBy = r.delivery_status === 'geliefert' && r.return_status === 'keine' ? r.manual_return_deadline ?? computed?.date ?? null : null;
  const refundDue = r.return_started_on && open > 0n ? addDays(r.return_started_on, 14) : null;
  let attention: Order['attention'] = null;
  if (returnBy && returnBy >= today && returnBy <= addDays(today, 7)) attention = 'rueckgabe-bald';
  else if (['bestellt', 'versendet'].includes(r.delivery_status) && r.expected_on && r.expected_on < today) attention = 'lieferung-ueberfaellig';
  else if (refundDue && refundDue < today) attention = 'erstattung-ueberfaellig';
  else if (r.return_status === 'angemeldet' && r.return_started_on && addDays(r.return_started_on, 10) <= today) attention = 'retoure-absenden';
  return { ...r, total, refundExpected, refundReceived, refundOpen: money(open > 0n ? open : 0n), computed, returnBy, refundDue, attention };
}

export class Orders {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
    private readonly ledger: Ledger,
  ) {}

  private check(i: OrderInput) {
    if (!clean(i.merchant)) throw new OrderError('Händler fehlt');
    if (!clean(i.description)) throw new OrderError('Was wurde bestellt?');
    if (!DATE.test(i.orderDate)) throw new OrderError('Bestelldatum fehlt');
    if (i.expectedOn && !DATE.test(i.expectedOn)) throw new OrderError('Lieferdatum ungültig');
    if (i.total.minor < 0n) throw new OrderError('Betrag darf nicht negativ sein');
    if (i.merchantReturnDays != null && (!Number.isInteger(i.merchantReturnDays) || i.merchantReturnDays < 0 || i.merchantReturnDays > 730)) throw new OrderError('Rückgabefrist 0 bis 730 Tage');
  }

  private cols(i: OrderInput) {
    return {
      merchant: clean(i.merchant), description: clean(i.description), order_no: clean(i.orderNo), order_date: i.orderDate, total_minor: toDb(i.total),
      is_distance: i.isDistance === false ? 0 : 1, merchant_return_days: i.merchantReturnDays ?? null, carrier: clean(i.carrier), tracking_no: clean(i.trackingNo),
      expected_on: i.expectedOn || null, notes: clean(i.notes),
    };
  }

  /** Neue Bestellung; optional Zahlung direkt im Haushaltsbuch buchen. */
  async create(i: OrderInput, payFromAccountId?: string | null): Promise<string> {
    this.check(i);
    let txId: string | null = null;
    if (payFromAccountId && i.total.minor > 0n) {
      txId = await this.ledger.addTransaction({ accountId: payFromAccountId, date: i.orderDate, amount: money(-i.total.minor), counterparty: clean(i.merchant), purpose: `Bestellung ${clean(i.description)}${i.orderNo ? ` (${clean(i.orderNo)})` : ''}` });
    }
    const id = await this.store.create('ord_order', { ...this.cols(i), payment_tx_id: txId });
    await this.syncDeadline(id);
    return id;
  }

  async update(id: string, i: OrderInput, version?: number) {
    this.check(i);
    await this.store.update('ord_order', id, this.cols(i), version);
    await this.syncDeadline(id);
  }

  async delete(id: string) {
    await this.store.softDelete('ord_order', id);
    await this.syncDeadline(id);
  }

  private async row(id: string): Promise<OrderRow> {
    const [r] = await this.db.query<OrderRow>('SELECT * FROM ord_order WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new OrderError('Bestellung nicht gefunden');
    return r;
  }

  async list(today: string, opts: { includeDone?: boolean } = {}): Promise<Order[]> {
    const rows = await this.db.query<OrderRow>('SELECT * FROM ord_order WHERE deleted_at IS NULL ORDER BY order_date DESC, created_at DESC');
    const all = rows.map((r) => enrichOrder(r, today));
    return opts.includeDone ? all : all.filter((o) => !isDone(o, today));
  }

  async get(id: string, today: string): Promise<Order> {
    return enrichOrder(await this.row(id), today);
  }

  async setDelivery(id: string, status: DeliveryStatus, date?: string | null) {
    if (date && !DATE.test(date)) throw new OrderError('Datum ungültig');
    const patch: Record<string, SqlValue> = { delivery_status: status };
    if (status === 'geliefert') {
      if (!date) throw new OrderError('Wann kam die Ware an?');
      patch.received_on = date;
    } else patch.received_on = null;
    await this.store.update('ord_order', id, patch);
    await this.syncDeadline(id);
  }

  async setManualDeadline(id: string, date: string | null, note: string | null) {
    if (date && !DATE.test(date)) throw new OrderError('Datum ungültig');
    if (date && !clean(note)) throw new OrderError('Bitte kurz begründen, woher das Datum stammt');
    await this.store.update('ord_order', id, { manual_return_deadline: date || null, manual_note: date ? clean(note) : null });
    await this.syncDeadline(id);
  }

  /** Rückgabe/Widerruf erklärt. Erwartete Erstattung: Standard ist der volle Betrag. */
  async startReturn(id: string, date: string, expectedRefund?: Money | null) {
    if (!DATE.test(date)) throw new OrderError('Datum ungültig');
    const r = await this.row(id);
    if (r.delivery_status === 'storniert') throw new OrderError('Bestellung ist storniert');
    const refund = expectedRefund ?? money(r.total_minor);
    if (refund.minor < 0n) throw new OrderError('Erstattung darf nicht negativ sein');
    await this.store.update('ord_order', id, { return_status: 'angemeldet', return_started_on: date, refund_expected_minor: toDb(refund) });
    await this.syncDeadline(id);
  }

  async setReturnStatus(id: string, status: Exclude<ReturnStatus, 'erstattet'>, date: string, tracking?: string | null) {
    if (!DATE.test(date)) throw new OrderError('Datum ungültig');
    const r = await this.row(id);
    const patch: Record<string, SqlValue> = { return_status: status };
    if (status === 'keine') Object.assign(patch, { return_started_on: null, return_sent_on: null, return_tracking: null, refund_expected_minor: null });
    if (status === 'versendet') Object.assign(patch, { return_sent_on: date, return_tracking: clean(tracking) ?? r.return_tracking, return_started_on: r.return_started_on ?? date });
    if (status !== 'keine' && !r.return_started_on && status !== 'versendet') patch.return_started_on = date;
    await this.store.update('ord_order', id, patch);
    await this.syncDeadline(id);
  }

  /** Erstattung eingegangen; optional als Einnahme buchen oder eine vorhandene Buchung zuordnen. */
  async recordRefund(id: string, amount: Money, date: string, opts: { accountId?: string | null; transactionId?: string | null } = {}) {
    if (amount.minor <= 0n) throw new OrderError('Erstattung muss größer als 0 sein');
    if (!DATE.test(date)) throw new OrderError('Datum ungültig');
    const r = await this.row(id);
    let txId = opts.transactionId ?? null;
    if (!txId && opts.accountId) txId = await this.ledger.addTransaction({ accountId: opts.accountId, date, amount, counterparty: r.merchant, purpose: `Erstattung ${r.description}` });
    const received = BigInt(r.refund_received_minor) + amount.minor;
    const expected = r.refund_expected_minor === null ? received : BigInt(r.refund_expected_minor);
    await this.store.update('ord_order', id, {
      refund_received_minor: toDb(money(received)), refund_on: date, refund_tx_id: txId ?? r.refund_tx_id,
      return_status: received >= expected ? 'erstattet' : r.return_status === 'keine' ? 'angemeldet' : r.return_status,
      refund_expected_minor: toDb(money(expected)), return_started_on: r.return_started_on ?? date,
    });
    await this.syncDeadline(id);
  }

  /** Buchung zur Zahlung zuordnen (z. B. aus dem CSV-Import). */
  async linkPayment(id: string, transactionId: string | null) {
    await this.store.update('ord_order', id, { payment_tx_id: transactionId });
  }

  /** Passende Buchungen im Haushaltsbuch: gleicher Betrag, ±10 Tage um das Bezugsdatum. */
  async matchCandidates(id: string, kind: 'zahlung' | 'erstattung', amount?: Money): Promise<Transaction[]> {
    const r = await this.row(id);
    const ref = kind === 'zahlung' ? r.order_date : r.return_started_on ?? r.order_date;
    const want = kind === 'zahlung' ? -BigInt(r.total_minor) : (amount?.minor ?? BigInt(r.refund_expected_minor ?? r.total_minor) - BigInt(r.refund_received_minor));
    if (want === 0n) return [];
    const list = await this.ledger.transactions({ from: addDays(ref, kind === 'zahlung' ? -3 : 0), to: addDays(ref, kind === 'zahlung' ? 10 : 45), kind: kind === 'zahlung' ? 'ausgabe' : 'einnahme', limit: 200 });
    return list.filter((t) => t.amount.minor === want && t.id !== r.payment_tx_id && t.id !== r.refund_tx_id);
  }

  /** Kern-Frist „Rückgabe“ mit Herleitung, solange zurückgegeben werden kann. */
  async syncDeadline(id: string) {
    const [r] = await this.db.query<OrderRow & { deleted_at: string | null }>('SELECT * FROM ord_order WHERE id = ?', [id]);
    const existing = await this.db.query<{ id: string; date: string; basis: string; is_manual_override: number }>(
      "SELECT id, date, basis, is_manual_override FROM deadline WHERE source_module = 'org.orders' AND source_id = ? AND kind = 'rueckgabe' AND deleted_at IS NULL", [id]);
    const o = r && !r.deleted_at ? enrichOrder(r, '0000-01-01') : null;
    if (!o || !o.returnBy) {
      for (const e of existing) await this.store.softDelete('deadline', e.id);
      return;
    }
    const basis = [...(o.computed?.steps ?? []), ...(o.manual_return_deadline ? [`Manuell korrigiert auf ${de(o.manual_return_deadline)} – ${o.manual_note ?? ''}`] : [])].join('\n');
    const fields = { kind: 'rueckgabe', date: o.returnBy, basis, is_manual_override: o.manual_return_deadline ? 1 : 0, reminder_offsets: JSON.stringify([3, 1]), source_module: 'org.orders', source_id: id };
    if (existing[0]) {
      if (existing[0].date !== fields.date || existing[0].basis !== basis || existing[0].is_manual_override !== fields.is_manual_override) await this.store.update('deadline', existing[0].id, fields);
      for (const e of existing.slice(1)) await this.store.softDelete('deadline', e.id);
    } else await this.store.create('deadline', fields);
  }

  /** Offene Erstattungen gesamt (Retouren unterwegs). */
  async openRefunds(today: string): Promise<Money> {
    return money((await this.list(today)).reduce((s, o) => s + o.refundOpen.minor, 0n));
  }
}

/** Abgeschlossen: storniert, oder geliefert ohne offene Rückgabe und Frist vorbei, oder Retoure erledigt. */
export function isDone(o: Order, today: string): boolean {
  if (o.delivery_status === 'storniert') return o.return_status === 'keine' || ['erstattet', 'abgelehnt'].includes(o.return_status);
  if (['erstattet', 'abgelehnt'].includes(o.return_status)) return true;
  if (o.delivery_status === 'geliefert' && o.return_status === 'keine') return !o.returnBy || o.returnBy < today;
  return false;
}
