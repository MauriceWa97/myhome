import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Section, TopBar, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { parseEuroInput, sum, type Money } from '../../../core/money';
import type { Transaction, TxFilter, TxStatus } from '../../../modules/finance/ledger';
import { exportFileName, transactionsCsv } from '../../../modules/finance/export';
import { saveFile } from '../../../platform/files';
import { Amount, TransactionSheet, TransferSheet, TxRow } from './forms';

export interface TxViewFilter {
  from?: string;
  to?: string;
  categoryId?: string;
  taxOnly?: boolean;
  accountId?: string;
}

const SHOW = 300;

function parseAbs(s: string): Money | undefined {
  if (!s.trim()) return undefined;
  try {
    const m = parseEuroInput(s);
    return m.minor < 0n ? { ...m, minor: -m.minor } : m;
  } catch { return undefined; }
}

/** Alle Buchungen mit Suche und Filtern; CSV-Export der gefilterten Liste. */
export function TransactionsView({ onBack, initial, backLabel = 'Zurück' }: { onBack: () => void; initial?: TxViewFilter; backLabel?: string }) {
  const { app, tick, toast } = useApp();
  const [text, setText] = useState('');
  const [accountId, setAccountId] = useState(initial?.accountId ?? '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [kind, setKind] = useState<'' | 'ausgabe' | 'einnahme' | 'umbuchung'>('');
  const [status, setStatus] = useState<'' | TxStatus>('');
  const [from, setFrom] = useState(initial?.from ?? '');
  const [to, setTo] = useState(initial?.to ?? '');
  const [taxOnly, setTaxOnly] = useState(!!initial?.taxOnly);
  const [minAbs, setMinAbs] = useState('');
  const [maxAbs, setMaxAbs] = useState('');
  const [showFilters, setShowFilters] = useState(!!initial);
  const [sheet, setSheet] = useState<Transaction | null>(null);

  const accounts = useAsync(() => app.ledger.accounts({ includeArchived: true }), [tick]);
  const categories = useAsync(() => app.ledger.categories(), [tick]);
  const filter: TxFilter = {
    text: text || undefined, accountId: accountId || undefined, categoryId: categoryId || undefined, kind: kind || undefined,
    status: status || undefined, from: from || undefined, to: to || undefined, taxOnly: taxOnly || undefined,
    minAbs: parseAbs(minAbs), maxAbs: parseAbs(maxAbs),
  };
  const key = JSON.stringify(filter, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  const txs = useAsync(() => app.ledger.transactions(filter), [tick, key]);
  const list = txs.data ?? [];
  const nonTransfer = list.filter((t) => !t.transfer_group_id);
  const income = sum(nonTransfer.filter((t) => t.amount.minor > 0n).map((t) => t.amount));
  const expense = sum(nonTransfer.filter((t) => t.amount.minor < 0n).map((t) => t.amount));
  const active = [accountId, categoryId, kind, status, from, to, minAbs, maxAbs].filter(Boolean).length + (taxOnly ? 1 : 0);

  function reset() {
    setAccountId(''); setCategoryId(''); setKind(''); setStatus(''); setFrom(''); setTo(''); setTaxOnly(false); setMinAbs(''); setMaxAbs('');
  }

  async function exportCsv() {
    if (list.length === 0) return;
    const csv = transactionsCsv(list);
    const res = await saveFile(new TextEncoder().encode(csv), exportFileName('Buchungen', from || undefined, to || undefined), 'text/csv');
    if (res !== 'abgebrochen') toast(`${list.length} Buchung${list.length === 1 ? '' : 'en'} exportiert`);
  }

  return (
    <>
      <TopBar title="Buchungen" large={false} onBack={onBack} backLabel={backLabel}
        right={<button className="iconbtn" onClick={() => void exportCsv()} disabled={list.length === 0} aria-label="Als CSV exportieren">CSV</button>} />
      <div className="field" style={{ marginTop: 0 }}>
        <label htmlFor="flt-ts" className="sr-only">Suche</label>
        <input id="flt-ts" className="input" type="search" placeholder="Suchen in Empfänger, Zweck, Notiz" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <button className="chip" onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters}>
        Filter{active ? ` (${active})` : ''}
      </button>
      {active > 0 && <button className="chip" style={{ marginLeft: 8 }} onClick={reset}>Zurücksetzen</button>}
      {showFilters && (
        <div className="filters">
          <div className="field"><label htmlFor="flt-fa">Konto</label>
            <select id="flt-fa" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Alle Konten</option>
              {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}{a.is_archived ? ' (archiviert)' : ''}</option>)}
            </select></div>
          <div className="field"><label htmlFor="flt-fk">Kategorie</label>
            <select id="flt-fk" className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Alle Kategorien</option>
              <option value="ohne">Ohne Kategorie</option>
              {(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.kind === 'ausgabe' ? 'Ausgabe' : 'Einnahme'})</option>)}
            </select></div>
          <div className="field"><label htmlFor="flt-ft">Art</label>
            <select id="flt-ft" className="input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="">Alle</option><option value="ausgabe">Ausgaben</option><option value="einnahme">Einnahmen</option><option value="umbuchung">Umbuchungen</option>
            </select></div>
          <div className="field"><label htmlFor="flt-fs">Status</label>
            <select id="flt-fs" className="input" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="">Gebucht und geplant</option><option value="tatsaechlich">Nur gebucht</option><option value="geplant">Nur geplant</option>
            </select></div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="flt-ff">Von</label><input id="flt-ff" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="flt-fb">Bis</label><input id="flt-fb" className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="flt-fmin">Betrag ab €</label><input id="flt-fmin" className="input" inputMode="decimal" placeholder="0,00" value={minAbs} onChange={(e) => setMinAbs(e.target.value)} /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="flt-fmax">Betrag bis €</label><input id="flt-fmax" className="input" inputMode="decimal" placeholder="0,00" value={maxAbs} onChange={(e) => setMaxAbs(e.target.value)} /></div>
          </div>
          <label className="row" style={{ padding: '4px 0' }}>
            <input type="checkbox" className="toggle" checked={taxOnly} onChange={(e) => setTaxOnly(e.target.checked)} />
            <span className="grow">Nur steuerlich relevante</span>
          </label>
        </div>
      )}
      <Section title={txs.data ? `${list.length} Buchung${list.length === 1 ? '' : 'en'}` : 'Buchungen'}
        footer={list.length > SHOW ? `Angezeigt werden die neuesten ${SHOW}. Der CSV-Export enthält alle ${list.length}.` : 'Summen ohne Umbuchungen zwischen eigenen Konten, inklusive geplanter Buchungen, sofern nicht gefiltert.'}>
        {txs.data && list.length > 0 && (
          <div className="row" aria-label="Summen">
            <span className="grow small muted">Einnahmen <Amount value={income} /> · Ausgaben <Amount value={expense} /></span>
            <b><Amount value={sum([income, expense])} /></b>
          </div>
        )}
        {txs.data && list.length === 0 && <div className="row muted">Keine Buchungen gefunden.</div>}
        {list.slice(0, SHOW).map((t) => <TxRow key={t.id} tx={t} accounts={accounts.data ?? []} showAccount onOpen={() => setSheet(t)} />)}
      </Section>
      {list.length > 0 && <button className="btn secondary" onClick={() => void exportCsv()}><Icon name="backup" size={18} /> Als CSV exportieren</button>}
      <p className="footnote">Die CSV-Datei (Semikolon, Dezimalkomma) lässt sich in Numbers oder Excel öffnen. Sie ist unverschlüsselt: Speichere sie nur an einem Ort, dem du vertraust.</p>
      {sheet && (sheet.transfer_group_id
        ? <TransferSheet tx={sheet} onClose={() => setSheet(null)} />
        : <TransactionSheet tx={sheet} onClose={() => setSheet(null)} />)}
    </>
  );
}
