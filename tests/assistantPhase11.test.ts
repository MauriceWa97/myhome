import { describe, expect, it } from 'vitest';
import { memoryDb } from './helpers';
import { migrate } from '../src/core/db/migrations';
import { CORE_MIGRATIONS } from '../src/core/db/coreSchema';
import { money } from '../src/core/money';
import type { Transaction } from '../src/modules/finance/ledger';
import { frequentSmall } from '../src/modules/finance/insights';
import { suggestAutomations } from '../src/modules/automations/notices';
import type { Device } from '../src/modules/devices/devices';
import type { Rule } from '../src/modules/automations/automations';
import { groupInfo, quietCandidates, type NoticeRow } from '../src/core/notices';

const tx = (date: string, cents: number, payee: string): Transaction => ({
  id: `${date}:${cents}:${payee}:${Math.random()}`, account_id: 'a', booking_date: date, value_date: null, amount_minor: cents, counterparty: payee, purpose: null,
  category_id: 'c', category_name: 'Essen', status: 'tatsaechlich', transfer_group_id: null, recurrence_id: null, is_tax_relevant: 0, notes: null,
  category_source: null, category_reason: null, amount: money(cents),
} as Transaction);
const dev = (id: string, kind: Device['kind'], room: string | null, name = id): Device => ({ id, name, kind, room_id: room, item_id: null, adapter: 'simulator', external_id: null, capabilities: [], state: {}, available: 1, last_seen: null, notes: null, version: 1, roomName: room, meter_id: null, record_climate: 0 });

describe('Assistent 11.10', () => {
  it('Sparpotenzial: häufige kleine Ausgaben mit Jahreshochrechnung', () => {
    const list = [
      ...Array.from({ length: 10 }, (_, i) => tx(`2026-12-${String(i + 1).padStart(2, '0')}`, -350, 'Bäckerei Korn')),
      tx('2026-12-02', -9000, 'Bäckerei Korn'), // zu groß, zählt nicht
      ...Array.from({ length: 3 }, (_, i) => tx(`2026-12-0${i + 1}`, -500, 'Kiosk')),
      tx('2026-10-01', -350, 'Bäckerei Korn'), // außerhalb 30 Tage
    ];
    const r = frequentSmall(list, '2026-12-10', { days: 30, minCount: 8, maxMinor: 3000n });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ payee: 'Bäckerei Korn', count: 10, totalMinor: 3500n, yearlyMinor: 42583n });
  });

  it('Automatisierungs-Vorschläge nur, wenn passende Geräte da sind und keine Regel existiert', () => {
    const devices = [dev('w', 'fenster', 'Bad'), dev('t', 'thermostat', 'Bad'), dev('l', 'licht', 'Küche'), dev('g', 'geschirrspueler', 'Küche')];
    let s = suggestAutomations(devices, [], { presenceUsed: true });
    expect(s.map((x) => x.key)).toEqual(['fenster:w', 'verlassen-licht', 'fertig:g']);
    const rules = [
      { trigger: { type: 'zustand', deviceId: 'w', key: 'open', op: '=', value: true } },
      { trigger: { type: 'anwesenheit', status: 'abwesend' } },
    ] as unknown as Rule[];
    s = suggestAutomations(devices, rules, { presenceUsed: true });
    expect(s.map((x) => x.key)).toEqual(['fertig:g']);
    expect(suggestAutomations(devices, [], { presenceUsed: false }).some((x) => x.key === 'verlassen-licht')).toBe(false);
  });

  it('Ermüdungsschutz: oft ausgeblendete Info-Regeln, gebündelte Anzeige', async () => {
    const db = await memoryDb();
    await migrate(db, [CORE_MIGRATIONS]);
    const now = new Date('2026-12-10T12:00:00Z');
    for (let i = 0; i < 4; i++) await db.run(`INSERT INTO notice (id, created_at, updated_at, rule_id, severity, title, explanation, status, dedupe_key) VALUES (?, 'x', ?, 'r.info', 'info', ?, 'w', 'ignoriert', ?)`, [`n${i}`, `2026-12-0${i + 1}T00:00:00Z`, `Titel ${i}`, `k${i}`]);
    await db.run(`INSERT INTO notice (id, created_at, updated_at, rule_id, severity, title, explanation, status, dedupe_key) VALUES ('w1', 'x', '2026-12-01T00:00:00Z', 'r.warn', 'warnung', 'W', 'w', 'ignoriert', 'w1')`);
    expect(await quietCandidates(db, now)).toEqual([{ ruleId: 'r.info', count: 4, lastTitle: 'Titel 3' }]);
    const n = (id: string, rule: string, sev: NoticeRow['severity'] = 'info') => ({ id, rule_id: rule, severity: sev } as NoticeRow);
    const g = groupInfo([n('a', 'x'), n('b', 'x'), n('c', 'x'), n('d', 'x', 'warnung'), n('e', 'y')]);
    expect(g.shown.map((x) => x.id)).toEqual(['a', 'b', 'd', 'e']);
    expect(g.folded.get('x')!.map((x) => x.id)).toEqual(['c']);
  });
});
