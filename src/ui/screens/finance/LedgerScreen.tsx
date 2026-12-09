import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, TopBar, fmtDate, useAsync, localToday } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, sum } from '../../../core/money';
import { ACCOUNT_KIND_LABEL, type Account, type Transaction } from '../../../modules/finance/ledger';
import { AccountSheet, Amount, TransactionSheet, TransferSheet, TxRow } from './forms';
import { CategoriesView } from './CategoriesView';
import { ImportView } from './ImportView';
import { RecurringView } from './RecurringView';
import { ReportsView, resetReportPeriod } from './ReportsView';
import { TransactionsView, type TxViewFilter } from './TransactionsView';

type SheetState =
  | { kind: 'tx'; tx?: Transaction; accountId?: string }
  | { kind: 'transfer'; tx?: Transaction; fromId?: string }
  | { kind: 'account'; account?: Account }
  | null;

function monthRange(today: string) {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

/** Haushaltsbuch: Kontenübersicht, Monatssummen, letzte Buchungen; Kontoansicht. */
export function LedgerScreen() {
  const { app, tick, pop, push } = useApp();
  const [accountId, setAccountId] = useState<string | null>(null);
  const [showCategories, setShowCategories] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showRecurring, setShowRecurring] = useState(false);
  const [showReports, setShowReports] = useState(false);
  const [txView, setTxView] = useState<TxViewFilter | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);
  const today = localToday();
  const month = monthRange(today);
  const accounts = useAsync(() => app.ledger.accounts({ includeArchived: true }), [tick]);
  const all = accounts.data ?? [];
  const active = all.filter((a) => !a.is_archived);
  const totals = useAsync(() => app.ledger.totals(month.from, month.to), [tick, month.from]);
  const byCat = useAsync(() => app.ledger.totalsByCategory(month.from, month.to), [tick, month.from]);
  const txs = useAsync(() => app.ledger.transactions({ accountId: accountId ?? undefined, limit: accountId ? 200 : 25 }), [tick, accountId]);
  const openTx = (tx: Transaction) => setSheet(tx.transfer_group_id ? { kind: 'transfer', tx } : { kind: 'tx', tx });

  const sheets = sheet && (
    sheet.kind === 'tx' ? <TransactionSheet tx={sheet.tx} defaultAccountId={sheet.accountId} onClose={() => setSheet(null)} />
      : sheet.kind === 'transfer' ? <TransferSheet tx={sheet.tx} defaultFromId={sheet.fromId} onClose={() => setSheet(null)} />
        : <AccountSheet account={sheet.account} onClose={() => setSheet(null)} />
  );

  if (txView) return <TransactionsView initial={Object.keys(txView).length ? txView : undefined} onBack={() => setTxView(null)} backLabel={showReports ? 'Berichte' : 'Haushaltsbuch'} />;
  if (showReports) return <ReportsView onBack={() => { setShowReports(false); resetReportPeriod(); }} onShowTransactions={(f) => setTxView(f)} />;
  if (showRecurring) return <RecurringView onBack={() => setShowRecurring(false)} />;
  if (showImport) return <ImportView onBack={() => setShowImport(false)} />;
  if (showCategories) return <CategoriesView onBack={() => setShowCategories(false)} />;

  const account = accountId ? all.find((a) => a.id === accountId) : undefined;
  if (accountId && account) {
    const planned = account.plannedBalance.minor !== account.balance.minor;
    return (
      <>
        <TopBar title={account.name} large={false} onBack={() => setAccountId(null)} backLabel="Konten"
          right={<button className="iconbtn" onClick={() => setSheet({ kind: 'account', account })}>Bearbeiten</button>} />
        <div className="tile breit" style={{ minHeight: 0 }}>
          <span className="small muted">{ACCOUNT_KIND_LABEL[account.kind]}{account.institution ? ` · ${account.institution}` : ''}{account.iban_last4 ? ` · …${account.iban_last4}` : ''}{account.is_archived ? ' · archiviert' : ''}</span>
          <b style={{ fontSize: 28, fontVariantNumeric: 'tabular-nums' }} aria-label="Kontostand">{formatMoney(account.balance)}</b>
          {planned && <span className="small muted">mit geplanten Buchungen: {formatMoney(account.plannedBalance)}</span>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" onClick={() => setSheet({ kind: 'tx', accountId: account.id })}><Icon name="plus" size={18} /> Buchung</button>
          <button className="btn secondary" onClick={() => setSheet({ kind: 'transfer', fromId: account.id })}>Umbuchung</button>
        </div>
        <Section title="Buchungen" footer={`Anfangssaldo ${formatMoney({ minor: BigInt(account.opening_balance_minor), currency: 'EUR' })} am ${fmtDate(account.opening_date)}. Buchungen davor zählen nicht zum Kontostand.`}>
          {(txs.data ?? []).length === 0 && <div className="row muted">Noch keine Buchungen.</div>}
          {(txs.data ?? []).map((t) => <TxRow key={t.id} tx={t} accounts={all} onOpen={() => openTx(t)} />)}
        </Section>
        {sheets}
      </>
    );
  }

  const total = sum(active.map((a) => a.balance));
  return (
    <>
      <TopBar title="Haushaltsbuch" large={false} onBack={pop} right={<button className="iconbtn" onClick={() => setSheet({ kind: 'account' })}>+ Konto</button>} />
      <Section title="Konten" footer={active.length ? 'Kontostand aus gebuchten Beträgen. Geplante Buchungen sind gesondert gekennzeichnet.' : 'Lege dein erstes Konto an, z. B. Girokonto oder Bargeld. Es wird keine Verbindung zur Bank hergestellt.'}>
        {accounts.data && active.length === 0 && <Row title="Konto anlegen" icon="plus" color="var(--c-finanzen)" onClick={() => setSheet({ kind: 'account' })} />}
        {active.map((a) => (
          <Row key={a.id} icon="finanzen" color="var(--c-finanzen)" title={a.name} sub={ACCOUNT_KIND_LABEL[a.kind]}
            right={<span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(a.balance)}</span>} onClick={() => setAccountId(a.id)} />
        ))}
        {active.length > 1 && <Row title={<b>Gesamt</b>} right={<b style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(total)}</b>} chevron={false} />}
      </Section>
      {all.some((a) => a.is_archived) && (
        <Section title="Archiviert">
          {all.filter((a) => a.is_archived).map((a) => <Row key={a.id} title={a.name} sub={ACCOUNT_KIND_LABEL[a.kind]} right={<span className="muted">{formatMoney(a.balance)}</span>} onClick={() => setAccountId(a.id)} />)}
        </Section>
      )}
      {active.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" onClick={() => setSheet({ kind: 'tx' })}><Icon name="plus" size={18} /> Buchung</button>
            <button className="btn secondary" onClick={() => setSheet({ kind: 'transfer' })}>Umbuchung</button>
          </div>
          <Section title={`Dieser Monat (${fmtDate(month.from)} – ${fmtDate(month.to)})`} footer="Nur gebuchte Beträge, ohne Umbuchungen zwischen eigenen Konten.">
            <Row title="Einnahmen" right={totals.data ? <Amount value={totals.data.income} /> : null} chevron={false} />
            <Row title="Ausgaben" right={totals.data ? <Amount value={totals.data.expense} /> : null} chevron={false} />
            <Row title={<b>Saldo</b>} right={totals.data ? <b><Amount value={totals.data.net} /></b> : null} chevron={false} />
          </Section>
          {(byCat.data ?? []).some((c) => c.kind === 'ausgabe') && (
            <Section title="Ausgaben nach Kategorie (dieser Monat)">
              {(byCat.data ?? []).filter((c) => c.kind === 'ausgabe').map((c) => (
                <Row key={c.categoryId ?? 'ohne'} title={c.name} sub={`${c.count} Buchung${c.count > 1 ? 'en' : ''}`} right={<Amount value={c.total} />} chevron={false} />
              ))}
            </Section>
          )}
          <Section>
            <Row icon="list" color="var(--c-finanzen)" title="Alle Buchungen & Suche" onClick={() => setTxView({})} />
            <Row icon="finanzen" color="var(--c-finanzen)" title="Berichte (Monat & Jahr)" onClick={() => setShowReports(true)} />
            {app.registry.isEnabled('finance.planning') && <Row icon="finanzen" color="var(--c-finanzen)" title="Budgets & Sparziele" onClick={() => push({ kind: 'module', id: 'finance.planning' })} />}
            {app.registry.isEnabled('contracts.contracts') && <Row icon="list" color="var(--c-finanzen)" title="Verträge & Abos" onClick={() => push({ kind: 'module', id: 'contracts.contracts' })} />}
            {app.registry.isEnabled('contracts.insurance') && <Row icon="shield" color="var(--c-finanzen)" title="Versicherungen" onClick={() => push({ kind: 'module', id: 'contracts.insurance' })} />}
          </Section>
          <Section>
            <Row icon="backup" color="var(--bg-3)" title="Kontoauszug importieren (CSV)" onClick={() => setShowImport(true)} />
            <Row icon="swap" color="var(--bg-3)" title="Wiederkehrend & Fixkosten" onClick={() => setShowRecurring(true)} />
            <Row icon="list" color="var(--bg-3)" title="Kategorien & Regeln" onClick={() => setShowCategories(true)} />
          </Section>
          <Section title="Letzte Buchungen">
            {(txs.data ?? []).length === 0 && <div className="row muted">Noch keine Buchungen.</div>}
            {(txs.data ?? []).map((t) => <TxRow key={t.id} tx={t} accounts={all} showAccount onOpen={() => openTx(t)} />)}
          </Section>
        </>
      )}
      {sheets}
    </>
  );
}
