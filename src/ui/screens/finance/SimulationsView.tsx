import { useEffect, useState, type ChangeEvent } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, parseEuroInput, type Money } from '../../../core/money';
import { decodeMoney, encodeParams, simulateHousing, simulatePurchase } from '../../../modules/planning/simulate';
import type { Scenario, ScenarioKind } from '../../../modules/planning/planning';
import { moneyInput } from './forms';

const zero: Money = { minor: 0n, currency: 'EUR' };
function m(s: string): Money | null {
  if (!s.trim()) return zero;
  try { return parseEuroInput(s); } catch { return null; }
}

const PURCHASE_FIELDS = [
  ['price', 'Preis in €'], ['savings', 'Verfügbares Erspartes in €'], ['monthlySaving', 'Monatlich sparbar in €'],
  ['downPayment', 'Anzahlung in € (bei Finanzierung)'],
] as const;
const HOUSING_FIELDS = [
  ['coldRent', 'Kaltmiete'], ['utilities', 'Nebenkosten-Vorauszahlung'], ['heating', 'Heizkosten (falls separat)'], ['electricity', 'Strom'],
  ['internet', 'Internet und Telefon'], ['other', 'Sonstiges monatlich (z. B. Rundfunkbeitrag, Hausrat)'],
] as const;
const HOUSING_ONEOFF = [['deposit', 'Mietkaution'], ['moving', 'Umzug'], ['furnishing', 'Einrichtung'], ['overlapRent', 'Doppelte Miete (Übergang)']] as const;

type Values = Record<string, string>;

/** Simulationen: Anschaffung und Wohnkosten. Ergebnisse sind Rechenbeispiele, keine Buchungen. */
export function SimulationsView({ onBack }: { onBack: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const today = localToday();
  const [kind, setKind] = useState<ScenarioKind>('anschaffung');
  const base = useAsync(() => app.planning.baseline(today), [tick]);
  const saved = useAsync(() => app.planning.scenarios(), [tick]);
  const [v, setV] = useState<Values>({});
  const [months, setMonths] = useState('');
  const [percent, setPercent] = useState('');
  const [name, setName] = useState('');
  const [current, setCurrent] = useState<Scenario | null>(null);

  // Ausgangswerte aus dem Haushaltsbuch, sobald geladen (nur leere Felder)
  useEffect(() => {
    if (!base.data) return;
    const b = base.data;
    setV((x) => ({
      ...x,
      savings: x.savings ?? (b.available.minor > 0n ? moneyInput(b.available) : ''),
      monthlySaving: x.monthlySaving ?? (b.avgNet.minor > 0n ? moneyInput(b.avgNet) : ''),
    }));
  }, [base.data]);

  const set = (k: string) => (e: ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  const parsed = Object.fromEntries(Object.entries(v).map(([k, s]) => [k, m(s)]));
  const invalid = Object.entries(parsed).filter(([, x]) => x === null).map(([k]) => k);
  const get = (k: string) => parsed[k] ?? zero;

  let result: ReturnType<typeof simulatePurchase> | ReturnType<typeof simulateHousing> | null = null;
  let error = invalid.length ? 'Bitte gültige Beträge eingeben, z. B. 1.250,00' : '';
  if (!error) {
    try {
      if (kind === 'anschaffung' && get('price').minor > 0n) {
        result = simulatePurchase({ price: get('price')!, savings: get('savings')!, monthlySaving: get('monthlySaving')!, downPayment: get('downPayment'), months: months ? Number(months) : null, annualPercent: percent || '0' });
      } else if (kind === 'wohnkosten' && get('coldRent').minor > 0n && base.data) {
        const p = Object.fromEntries([...HOUSING_FIELDS, ...HOUSING_ONEOFF].map(([k]) => [k, get(k)!])) as unknown as Parameters<typeof simulateHousing>[0];
        result = simulateHousing(p, { avgIncome: base.data.avgIncome, avgNet: base.data.avgNet, currentHousing: base.data.currentHousing, savings: base.data.available });
      }
    } catch (e) { error = (e as Error).message; }
  }

  function load(s: Scenario) {
    setKind(s.kind);
    setCurrent(s);
    setName(s.name);
    const vals: Values = {};
    for (const [k, x] of Object.entries(s.params)) if (typeof x === 'string' && /^-?\d+$/.test(x)) vals[k] = moneyInput(decodeMoney(s.params, k));
    setV(vals);
    setMonths(typeof s.params.months === 'number' ? String(s.params.months) : '');
    setPercent(typeof s.params.percent === 'string' ? s.params.percent : '');
  }

  async function save() {
    const fields = kind === 'anschaffung' ? PURCHASE_FIELDS.map(([k]) => k) : [...HOUSING_FIELDS, ...HOUSING_ONEOFF].map(([k]) => k);
    const params = encodeParams({ ...Object.fromEntries(fields.map((k) => [k, get(k)])), ...(kind === 'anschaffung' ? { months: months ? Number(months) : null, percent: percent || null } : {}) });
    try {
      const id = await app.planning.saveScenario(kind, name, params, current?.kind === kind ? current.id : undefined, current?.kind === kind ? current.version : undefined);
      refresh(); toast('Simulation gespeichert');
      setCurrent({ id, kind, name, params: JSON.parse(params), updated_at: '', version: (current?.version ?? 0) + 1 });
    } catch (e) { toast((e as Error).message); }
  }

  const input = (k: string, label: string) => (
    <div className="field" key={k}><label htmlFor={`s-${k}`}>{label}</label><input id={`s-${k}`} className="input" inputMode="decimal" placeholder="0,00" value={v[k] ?? ''} onChange={set(k)} /></div>
  );

  return (
    <>
      <TopBar title="Simulationen" large={false} onBack={onBack} backLabel="Planung" />
      <div className="segmented" role="radiogroup" aria-label="Art">
        <button type="button" role="radio" aria-checked={kind === 'anschaffung'} className={kind === 'anschaffung' ? 'on' : ''} onClick={() => { setKind('anschaffung'); setCurrent(null); }}>Anschaffung</button>
        <button type="button" role="radio" aria-checked={kind === 'wohnkosten'} className={kind === 'wohnkosten' ? 'on' : ''} onClick={() => { setKind('wohnkosten'); setCurrent(null); }}>Wohnkosten</button>
      </div>
      {base.data && (
        <p className="footnote">Ausgangswerte aus dem Haushaltsbuch ({fmtDate(base.data.from)} – {fmtDate(base.data.to)}, Monatsdurchschnitt): Einnahmen {formatMoney(base.data.avgIncome)}, Überschuss {formatMoney(base.data.avgNet)}, Wohnkosten {formatMoney(base.data.currentHousing)}. Verfügbar heute {formatMoney(base.data.available)}.</p>
      )}

      {kind === 'anschaffung' ? (
        <>
          <section>
            <div className="section-title">Eingaben</div>
            <div>
              {PURCHASE_FIELDS.slice(0, 3).map(([k, l]) => input(k, l))}
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="field" style={{ flex: 1 }}><label htmlFor="s-months">Finanzierung: Monate</label><input id="s-months" className="input" inputMode="numeric" placeholder="keine" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ''))} /></div>
                <div className="field" style={{ flex: 1 }}><label htmlFor="s-percent">Zins p. a. in %</label><input id="s-percent" className="input" inputMode="decimal" placeholder="0" value={percent} onChange={(e) => setPercent(e.target.value)} /></div>
              </div>
              {months && input('downPayment', PURCHASE_FIELDS[3][1])}
            </div>
          </section>
          {result && 'monthsToSave' in result && (
            <Section title="Ergebnis (Simulation)">
              <Row title="Aus Erspartem bezahlbar" right={<b>{result.monthsToSave === 0 ? 'sofort' : result.monthsToSave === null ? 'nicht absehbar' : `in ${result.monthsToSave} Monat${result.monthsToSave === 1 ? '' : 'en'}`}</b>} chevron={false} />
              <Row title="Erspartes nach dem Kauf" right={<span className="num" style={{ color: result.afterPurchase.minor < 0n ? 'var(--crit)' : undefined }}>{formatMoney(result.afterPurchase)}</span>} chevron={false} />
              {result.loan && (
                <>
                  <Row title="Monatsrate" sub={result.loan.lastRate.minor !== result.loan.rate.minor ? `letzte Rate ${formatMoney(result.loan.lastRate)}` : undefined} right={<b className="num" aria-label="Monatsrate">{formatMoney(result.loan.rate)}</b>} chevron={false} />
                  <Row title="Zinsen gesamt" right={<span className="num">{formatMoney(result.loan.interest)}</span>} chevron={false} />
                  <Row title="Kosten gesamt (mit Anzahlung)" right={<span className="num">{formatMoney({ ...result.loan.total, minor: result.loan.total.minor + result.loan.downPayment.minor })}</span>} chevron={false} />
                  {result.loan.rateShare !== null && <Row title="Anteil an deiner Sparrate" right={<span className="num" style={{ color: result.loan.rateShare > 100 ? 'var(--crit)' : undefined }}>{result.loan.rateShare} %</span>} chevron={false} />}
                </>
              )}
            </Section>
          )}
        </>
      ) : (
        <>
          <section><div className="section-title">Monatlich</div>{HOUSING_FIELDS.map(([k, l]) => input(k, `${l} in €`))}</section>
          <section><div className="section-title">Einmalig</div>{HOUSING_ONEOFF.map(([k, l]) => input(k, `${l} in €`))}</section>
          {result && 'warmRent' in result && (
            <Section title="Ergebnis (Simulation)" footer="Faustregel [ANNAHME]: Wohnkosten bis etwa 30–40 % des Nettoeinkommens gelten als tragbar. Die Mietkaution darf höchstens drei Nettokaltmieten betragen (§ 551 BGB) und in drei Monatsraten gezahlt werden.">
              <Row title="Warmmiete" right={<span className="num">{formatMoney(result.warmRent)}</span>} chevron={false} />
              <Row title={<b>Wohnkosten gesamt pro Monat</b>} right={<b className="num" aria-label="Wohnkosten gesamt">{formatMoney(result.monthly)}</b>} chevron={false} />
              {result.share !== null && <Row title="Anteil am Einkommen" right={<span className="num" style={{ color: result.share > 40 ? 'var(--crit)' : result.share > 30 ? 'var(--warn)' : undefined }}>{result.share.toLocaleString('de-DE')} %</span>} chevron={false} />}
              <Row title="Unterschied zu heute" sub={`heute ${formatMoney(base.data?.currentHousing ?? zero)} pro Monat`} right={<span className="num">{result.diffToCurrent.minor > 0n ? '+' : ''}{formatMoney(result.diffToCurrent)}</span>} chevron={false} />
              <Row title="Monatlicher Überschuss danach" right={<span className="num" style={{ color: result.netAfter.minor < 0n ? 'var(--crit)' : undefined }}>{formatMoney(result.netAfter)}</span>} chevron={false} />
              <Row title="Einmalkosten" right={<span className="num">{formatMoney(result.oneOff)}</span>} chevron={false} />
              <Row title="Verfügbar nach Einmalkosten" right={<span className="num" style={{ color: result.savingsAfterOneOff.minor < 0n ? 'var(--crit)' : undefined }}>{formatMoney(result.savingsAfterOneOff)}</span>} chevron={false} />
              {result.depositTooHigh && <Row title={<span style={{ color: 'var(--warn)' }}>Kaution über drei Kaltmieten ({formatMoney(result.depositMax)})</span>} chevron={false} />}
            </Section>
          )}
        </>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      <section>
        <div className="section-title">Speichern</div>
        <div className="field"><label htmlFor="s-name">Name der Simulation</label><input id="s-name" className="input" placeholder={kind === 'anschaffung' ? 'z. B. Neues Fahrrad' : 'z. B. Wohnung Musterstraße'} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <button className="btn secondary" disabled={!name.trim() || !!error} onClick={() => void save()}>{current?.kind === kind ? 'Änderungen speichern' : 'Simulation speichern'}</button>
      </section>
      {(saved.data ?? []).filter((s) => s.kind === kind).length > 0 && (
        <Section title="Gespeichert">
          {(saved.data ?? []).filter((s) => s.kind === kind).map((s) => (
            <Row key={s.id} title={s.name} sub={kind === 'anschaffung' ? `Preis ${formatMoney(decodeMoney(s.params, 'price'))}` : `Kaltmiete ${formatMoney(decodeMoney(s.params, 'coldRent'))}`}
              right={<>
                <button className="iconbtn" onClick={() => load(s)} aria-label={`${s.name} öffnen`}>Öffnen</button>
                <button className="iconbtn" aria-label={`${s.name} löschen`} onClick={async () => { await app.planning.deleteScenario(s.id); if (current?.id === s.id) setCurrent(null); refresh(); toast('Gelöscht (Papierkorb)'); }}><Icon name="trash" size={18} /></button>
              </>}
              chevron={false} />
          ))}
        </Section>
      )}
      <p className="footnote">Simulationen verändern keine Buchungen und keine Planung. Alle Werte sind Rechenbeispiele, keine Finanzberatung.</p>
    </>
  );
}
