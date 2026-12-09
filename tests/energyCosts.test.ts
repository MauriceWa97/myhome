import { describe, expect, it } from 'vitest';
import { migratedDb, registry } from './helpers';
import { EntityStore } from '../src/core/repo/entityStore';
import { Meters } from '../src/core/meters';
import { EnergyCosts, TariffError, parseUnitPrice } from '../src/core/energyCosts';
import { parseEuroInput as eur } from '../src/core/money';
import { evaluateNotices, openNotices } from '../src/core/notices';

async function setup() {
  const db = await migratedDb();
  const store = new EntityStore(db, 'produktiv');
  const meters = new Meters(db, store);
  return { db, meters, ec: new EnergyCosts(db, store, meters) };
}
async function strom(meters: Meters) {
  const id = await meters.createMeter({ kind: 'strom' });
  await meters.addReading(id, { date: '2026-01-01', value: '1000' });
  await meters.addReading(id, { date: '2026-02-01', value: '1300' });
  await meters.addReading(id, { date: '2026-03-01', value: '1580' });
  return id;
}

describe('Tarife und Kosten', () => {
  it('Arbeitspreis-Eingabe', () => {
    expect(parseUnitPrice('0,3241')).toBe('0.3241');
    expect(parseUnitPrice('2,50 €')).toBe('2.5');
    expect(parseUnitPrice('3')).toBe('3');
    expect(() => parseUnitPrice('0')).toThrow(TariffError);
    expect(() => parseUnitPrice('32 ct')).toThrow(TariffError);
  });

  it('Kosten: Arbeitspreis plus anteiliger Grundpreis, Tarifwechsel, Überschneidung', async () => {
    const { meters, ec } = await setup();
    const id = await strom(meters);
    const a = await ec.createTariff({ kind: 'strom', provider: 'Stadtwerke Beispiel', validFrom: '2026-01-01', validTo: '2026-01-31', unitPrice: '0,30', baseYear: eur('120'), advance: eur('80') });
    let c = await ec.cost(id, '2026-01-01', '2026-02-01');
    expect([c.quantity, c.energy.minor, c.base.minor, c.total.minor, c.noTariffDays]).toEqual(['300', 9000n, 1019n, 10019n, 0]);
    await expect(ec.createTariff({ kind: 'strom', validFrom: '2026-01-15', unitPrice: '0,4' })).rejects.toThrow('überschneidet');
    await ec.createTariff({ kind: 'strom', validFrom: '2026-02-01', unitPrice: '0,40', baseYear: eur('120'), advance: eur('80') });
    c = await ec.cost(id, '2026-01-01', '2026-03-01');
    expect([c.quantity, c.energy.minor, c.base.minor, c.total.minor]).toEqual(['580', 20200n, 1940n, 22140n]);
    expect(c.estimated).toBe(false);
    expect((await ec.tariffFor(id, '2026-02-10'))!.unit_price).toBe('0.4');
    // ohne Tarif / ohne Ablesungen
    c = await ec.cost(id, '2025-12-01', '2026-01-01');
    expect([c.quantity, c.noTariffDays, c.uncoveredDays, c.total.minor]).toEqual([null, 31, 31, 0n]);
    await expect(ec.updateTariff(a, { kind: 'strom', validFrom: '2026-01-01', validTo: '2025-12-01', unitPrice: '1' })).rejects.toThrow('nach');
  });

  it('Gas mit Umrechnung in kWh', async () => {
    const { meters, ec } = await setup();
    const g = await meters.createMeter({ kind: 'gas', conversion: '10' });
    await meters.addReading(g, { date: '2026-01-01', value: '500' });
    await meters.addReading(g, { date: '2026-02-01', value: '600' });
    await ec.createTariff({ kind: 'gas', validFrom: '2026-01-01', unitPrice: '0,10' });
    expect((await ec.cost(g, '2026-01-01', '2026-02-01')).energy.minor).toBe(10000n);
  });

  it('Jahresprognose mit Abschlag (Rechenwert, kein Messwert)', async () => {
    const { db, meters, ec } = await setup();
    const id = await strom(meters);
    await ec.createTariff({ kind: 'strom', validFrom: '2026-01-01', unitPrice: '0,30', baseYear: eur('120'), advance: eur('80') });
    const f = (await ec.forecast(id, '2026-03-05'))!;
    expect(f).toMatchObject({ from: '2026-01-01', to: '2026-12-31', knownUntil: '2026-03-01', known: '580', perDay: '9.831', projected: '3588.286' });
    expect(f.projectedCost.minor).toBe(119649n);
    expect(f.advances!.minor).toBe(96000n);
    expect(f.balance!.minor).toBe(23649n);
    expect(f.basis).toContain('Ø 9,831 kWh');
    expect((await db.query('SELECT * FROM meter_reading')).length).toBe(3); // nichts gespeichert
    // Abrechnungsjahr ab Jahrestag
    const g = (await ec.forecast(id, '2027-02-01'))!;
    expect([g.from, g.to]).toEqual(['2027-01-01', '2027-12-31']);
    expect(await ec.forecast(await meters.createMeter({ kind: 'wasser_kalt' }), '2026-03-05')).toBeNull();
  });

  it('Auffälligkeiten und Hinweise', async () => {
    const { db, meters, ec } = await setup();
    const id = await meters.createMeter({ kind: 'strom' });
    let v = 1000;
    for (let y = 2025; y <= 2026; y++) for (let mo = 1; mo <= 12; mo++) {
      const d = `${y}-${String(mo).padStart(2, '0')}-01`;
      if (d > '2026-12-01') break;
      await meters.addReading(id, { date: d, value: String(v), confirm: true });
      v += d === '2026-11-01' ? 300 : 100;
    }
    const an = await ec.anomalies(id, '2026-11', 3);
    expect(an).toEqual([{ month: '2026-11', quantity: '300', compare: '100', percent: 200, against: 'vorjahr' }]);
    await ec.createTariff({ kind: 'strom', validFrom: '2026-01-01', unitPrice: '0,30', advance: eur('10') });
    await evaluateNotices(db, registry, {}, new Date('2026-12-09T10:00:00'));
    const titles = (await openNotices(db, new Set(registry.enabledIds()))).map((n) => n.title);
    expect(titles).toContain('Strom: Verbrauch im November deutlich höher');
    expect(titles.some((t) => t.startsWith('Strom: voraussichtlich'))).toBe(true);
  });
});
