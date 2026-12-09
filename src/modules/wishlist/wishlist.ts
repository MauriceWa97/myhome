import type { SqlDatabase } from '../../core/db/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { money, toDb, type Money } from '../../core/money';
import type { Planning, Goal } from '../planning/planning';
import type { Orders } from '../orders/orders';

/** Wunschliste & Anschaffungsplanung (Modul 07). Sparziele nur über die Planungs-API, Bestellungen nur über die Bestell-API. */

export class WishError extends Error {}

export type Priority = 'hoch' | 'mittel' | 'niedrig';
export type WishStatus = 'offen' | 'gekauft' | 'verworfen';
export const PRIORITY_LABEL: Record<Priority, string> = { hoch: 'Hoch', mittel: 'Mittel', niedrig: 'Niedrig' };
const PRIO_ORDER: Record<Priority, number> = { hoch: 0, mittel: 1, niedrig: 2 };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s: string | null | undefined) => (s ?? '').trim() || null;

export interface WishRow {
  id: string; name: string; category: string | null; priority: Priority; target_price_minor: number | null; url: string | null; shop: string | null;
  wanted_by: string | null; status: WishStatus; goal_id: string | null; order_id: string | null; bought_on: string | null; bought_price_minor: number | null;
  closed_note: string | null; notes: string | null; version: number; created_at: string;
}
export interface PriceObs { id: string; item_id: string; observed_on: string; created_at: string; price: Money; shop: string | null; origin: string; note: string | null }
export interface Wish extends WishRow {
  target: Money | null;
  latest: PriceObs | null;
  lowest: PriceObs | null;
  /** Veränderung des letzten gegenüber dem ersten beobachteten Preis. */
  change: Money | null;
  /** Aktueller Preis liegt auf oder unter dem Zielpreis. */
  atTarget: boolean;
  /** Erwarteter Betrag: letzter Preis, sonst Zielpreis. */
  expected: Money | null;
  goal: Goal | null;
}
export interface WishInput {
  name: string; category?: string | null; priority?: Priority; targetPrice?: Money | null; url?: string | null; shop?: string | null; wantedBy?: string | null; notes?: string | null;
}

/** Nur http(s)-Adressen; nie abgerufen, nur zum Öffnen im Browser. */
export function safeUrl(u: string | null | undefined): string | null {
  const s = clean(u);
  if (!s) return null;
  try {
    const url = new URL(/^[a-z]+:/i.test(s) ? s : `https://${s}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch { return null; }
}

export function summarizePrices(prices: PriceObs[], target: Money | null) {
  const sorted = [...prices].sort((a, b) => a.observed_on.localeCompare(b.observed_on) || a.created_at.localeCompare(b.created_at));
  const latest = sorted.at(-1) ?? null;
  const first = sorted[0] ?? null;
  const lowest = sorted.reduce<PriceObs | null>((m, p) => (!m || p.price.minor < m.price.minor ? p : m), null);
  const change = latest && first && latest !== first ? money(latest.price.minor - first.price.minor) : null;
  const atTarget = !!(latest && target && latest.price.minor <= target.minor);
  return { latest, lowest, change, atTarget };
}

export class Wishlist {
  constructor(
    private readonly db: SqlDatabase,
    private readonly store: EntityStore,
    private readonly planning: Planning,
    private readonly orders: Orders | null,
  ) {}

  private check(i: WishInput) {
    if (!clean(i.name)) throw new WishError('Was wünschst du dir?');
    if (i.priority && !(i.priority in PRIORITY_LABEL)) throw new WishError('Priorität ungültig');
    if (i.targetPrice && i.targetPrice.minor < 0n) throw new WishError('Zielpreis darf nicht negativ sein');
    if (i.wantedBy && !DATE.test(i.wantedBy)) throw new WishError('Datum ungültig');
    if (clean(i.url) && !safeUrl(i.url)) throw new WishError('Bitte eine Web-Adresse (https://…) angeben');
  }

  private cols(i: WishInput) {
    return {
      name: clean(i.name), category: clean(i.category), priority: i.priority ?? 'mittel', target_price_minor: i.targetPrice ? toDb(i.targetPrice) : null,
      url: safeUrl(i.url), shop: clean(i.shop), wanted_by: i.wantedBy || null, notes: clean(i.notes),
    };
  }

  async create(i: WishInput, firstPrice?: { price: Money; date: string } | null): Promise<string> {
    this.check(i);
    const id = await this.store.create('wish_item', this.cols(i));
    if (firstPrice) await this.addPrice(id, firstPrice.date, firstPrice.price, clean(i.shop));
    return id;
  }

  async update(id: string, i: WishInput, version?: number) {
    this.check(i);
    await this.store.update('wish_item', id, this.cols(i), version);
  }

  async delete(id: string) {
    await this.store.softDelete('wish_item', id);
  }

  private async row(id: string): Promise<WishRow> {
    const [r] = await this.db.query<WishRow>('SELECT * FROM wish_item WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new WishError('Wunsch nicht gefunden');
    return r;
  }

  async prices(itemId?: string): Promise<PriceObs[]> {
    const rows = await this.db.query<Omit<PriceObs, 'price'> & { price_minor: number }>(
      `SELECT id, item_id, observed_on, created_at, price_minor, shop, origin, note FROM wish_price WHERE deleted_at IS NULL ${itemId ? 'AND item_id = ?' : ''} ORDER BY observed_on DESC, created_at DESC`, itemId ? [itemId] : []);
    return rows.map(({ price_minor, ...r }) => ({ ...r, price: money(price_minor) }));
  }

  /** Manuell beobachteter Preis (Herkunft immer „manuell“). */
  async addPrice(itemId: string, date: string, price: Money, shop?: string | null, note?: string | null): Promise<string> {
    if (!DATE.test(date)) throw new WishError('Datum ungültig');
    if (price.minor < 0n) throw new WishError('Preis darf nicht negativ sein');
    await this.row(itemId);
    return this.store.create('wish_price', { item_id: itemId, observed_on: date, price_minor: toDb(price), shop: clean(shop), origin: 'manuell', note: clean(note) });
  }

  async deletePrice(id: string) {
    await this.store.softDelete('wish_price', id);
  }

  async list(today: string, opts: { status?: WishStatus | 'alle' } = {}): Promise<Wish[]> {
    const status = opts.status ?? 'offen';
    const rows = await this.db.query<WishRow>(`SELECT * FROM wish_item WHERE deleted_at IS NULL ${status === 'alle' ? '' : 'AND status = ?'}`, status === 'alle' ? [] : [status]);
    const prices = await this.prices();
    const goals = rows.some((r) => r.goal_id) ? await this.planning.goals(today, { includeArchived: true }) : [];
    return rows.map((r) => {
      const target = r.target_price_minor === null ? null : money(r.target_price_minor);
      const s = summarizePrices(prices.filter((p) => p.item_id === r.id), target);
      return { ...r, target, ...s, expected: s.latest?.price ?? target, goal: goals.find((g) => g.id === r.goal_id) ?? null };
    }).sort((a, b) => PRIO_ORDER[a.priority] - PRIO_ORDER[b.priority] || (a.wanted_by ?? '9999').localeCompare(b.wanted_by ?? '9999') || a.created_at.localeCompare(b.created_at));
  }

  async get(id: string, today: string): Promise<Wish> {
    const w = (await this.list(today, { status: 'alle' })).find((x) => x.id === id);
    if (!w) throw new WishError('Wunsch nicht gefunden');
    return w;
  }

  /** Summe offener Wünsche nach Priorität (letzter Preis, sonst Zielpreis); Wünsche ohne Preis werden gezählt. */
  async totals(today: string) {
    const list = await this.list(today);
    const by: Record<Priority, bigint> = { hoch: 0n, mittel: 0n, niedrig: 0n };
    let unpriced = 0;
    for (const w of list) {
      if (w.expected) by[w.priority] += w.expected.minor;
      else unpriced++;
    }
    return { hoch: money(by.hoch), mittel: money(by.mittel), niedrig: money(by.niedrig), total: money(by.hoch + by.mittel + by.niedrig), unpriced, count: list.length };
  }

  /** Legt über die Planungs-API ein Sparziel an und verknüpft es. */
  async createGoal(id: string, opts: { target?: Money | null; monthly?: Money | null; targetDate?: string | null; accountId?: string | null }, today: string): Promise<string> {
    const w = await this.get(id, today);
    if (w.goal_id && w.goal) throw new WishError('Es gibt schon ein Sparziel');
    const target = opts.target ?? w.expected;
    if (!target || target.minor <= 0n) throw new WishError('Bitte einen Zielbetrag angeben');
    const goalId = await this.planning.createGoal({ name: `Wunsch: ${w.name}`, kind: 'sparziel', target, monthly: opts.monthly ?? null, targetDate: opts.targetDate ?? w.wanted_by, accountId: opts.accountId ?? null, notes: 'Angelegt aus der Wunschliste' });
    await this.store.update('wish_item', id, { goal_id: goalId });
    return goalId;
  }

  async unlinkGoal(id: string) {
    await this.store.update('wish_item', id, { goal_id: null });
  }

  /**
   * Gekauft. Optional wird über die Bestell-API eine Bestellung angelegt (mit Rückgabefrist und Zahlung),
   * sonst nur festgehalten. Ein verknüpftes Sparziel wird archiviert, sein Guthaben bleibt erhalten.
   */
  async markBought(id: string, input: { price: Money; date: string; shop?: string | null; asOrder?: boolean; isDistance?: boolean; payFromAccountId?: string | null; note?: string | null }, today: string) {
    if (!DATE.test(input.date)) throw new WishError('Datum ungültig');
    if (input.price.minor < 0n) throw new WishError('Preis darf nicht negativ sein');
    const w = await this.get(id, today);
    if (w.status !== 'offen') throw new WishError('Wunsch ist schon abgeschlossen');
    let orderId: string | null = null;
    if (input.asOrder) {
      if (!this.orders) throw new WishError('Modul „Bestellungen“ ist ausgeschaltet');
      orderId = await this.orders.create({ merchant: clean(input.shop) ?? w.shop ?? 'Händler', description: w.name, orderDate: input.date, total: input.price, isDistance: input.isDistance ?? true, notes: 'Aus der Wunschliste' }, input.payFromAccountId ?? null);
    }
    await this.store.update('wish_item', id, { status: 'gekauft', bought_on: input.date, bought_price_minor: toDb(input.price), order_id: orderId, closed_note: clean(input.note), shop: clean(input.shop) ?? w.shop });
    if (w.goal) await this.planning.updateGoal(w.goal.id, { name: w.goal.name, kind: w.goal.kind, target: w.goal.target, targetDate: w.goal.target_date, monthly: w.goal.monthly, accountId: w.goal.account_id, notes: w.goal.notes, archived: true }, w.goal.version);
    return orderId;
  }

  async dismiss(id: string, note?: string | null) {
    const w = await this.row(id);
    if (w.status !== 'offen') throw new WishError('Wunsch ist schon abgeschlossen');
    await this.store.update('wish_item', id, { status: 'verworfen', closed_note: clean(note) });
  }

  async reopen(id: string) {
    await this.store.update('wish_item', id, { status: 'offen', bought_on: null, bought_price_minor: null, order_id: null, closed_note: null });
  }
}
