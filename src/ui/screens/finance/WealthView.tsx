import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, negate, parseEuroInput, subtract, type Money } from '../../../core/money';
import { ASSET_KIND_LABEL, type Asset, type AssetKind, type AssetValue } from '../../../modules/planning/planning';
import { Amount, moneyInput } from './forms';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

function parsePositive(s: string): Money | null {
  try { const m = parseEuroInput(s); return m.minor < 0n ? null : m; } catch { return null; }
}

function pct(v: bigint, max: bigint) {
  const a = v < 0n ? -v : v;
  return max === 0n ? 0 : Number((a * 1000n) / max) / 10;
}

/** Vermögen: Nettovermögen, Verlauf, manuell gepflegte Werte und Schulden. */
export function WealthView({ onBack }: { onBack: () => void }) {
  const { app, tick } = useApp();
  const today = localToday();
  const nw = useAsync(() => app.planning.netWorth(today), [tick]);
  const history = useAsync(() => app.planning.netWorthHistory(today, 12), [tick]);
  const assets = useAsync(() => app.planning.assets(today, { includeArchived: true }), [tick]);
  const [sheet, setSheet] = useState<{ asset?: Asset } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const list = assets.data ?? [];
  const detail = detailId ? list.find((a) => a.id === detailId) : undefined;
  if (detailId && detail) return <AssetDetail asset={detail} onBack={() => setDetailId(null)} />;

  const h = (history.data ?? []).filter((x, i, arr) => x.net.minor !== 0n || arr.slice(0, i).some((y) => y.net.minor !== 0n));
  const max = h.reduce((m, x) => { const a = x.net.minor < 0n ? -x.net.minor : x.net.minor; return a > m ? a : m; }, 0n);
  const row = (a: Asset) => {
    const delta = a.value && a.previous ? subtract(a.value, a.previous) : null;
    return (
      <Row key={a.id} icon={a.isLiability ? 'alert' : 'finanzen'} color={a.isLiability ? 'var(--crit)' : 'var(--c-finanzen)'} title={<>{a.name}{a.is_archived ? <span className="badge" style={{ marginLeft: 6 }}>archiviert</span> : null}</>}
        sub={`${ASSET_KIND_LABEL[a.kind]}${a.value_date ? ` · Stand ${fmtDate(a.value_date)}` : ' · noch kein Wert'}${delta && delta.minor !== 0n ? ` · ${delta.minor > 0n ? '+' : ''}${formatMoney(delta)} seit letztem Wert` : ''}`}
        right={a.value ? <span className="num" style={{ color: a.isLiability ? 'var(--crit)' : undefined }}>{a.isLiability ? '−' : ''}{formatMoney(a.value)}</span> : null}
        onClick={() => setDetailId(a.id)} />
    );
  };

  return (
    <>
      <TopBar title="Vermögen" large={false} onBack={onBack} backLabel="Planung" right={<button className="iconbtn" onClick={() => setSheet({})}>+ Wert</button>} />
      <div className="tile breit" style={{ minHeight: 0 }}>
        <span className="small muted">Nettovermögen heute</span>
        <b style={{ fontSize: 28, fontVariantNumeric: 'tabular-nums' }} aria-label="Nettovermögen">{nw.data ? formatMoney(nw.data.net) : ''}</b>
        {nw.data && <span className="small muted">Konten {formatMoney(nw.data.accounts)} · Werte {formatMoney(nw.data.assets)} · Schulden {formatMoney(nw.data.liabilities)}</span>}
      </div>
      {list.filter((a) => !a.is_archived && !a.isLiability).length > 0 && <Section title="Vermögenswerte">{list.filter((a) => !a.is_archived && !a.isLiability).map(row)}</Section>}
      {list.filter((a) => !a.is_archived && a.isLiability).length > 0 && <Section title="Schulden">{list.filter((a) => !a.is_archived && a.isLiability).map(row)}</Section>}
      {assets.data && list.length === 0 && <p className="muted">Trage hier Werte ein, die nicht im Haushaltsbuch stehen, z. B. Depot, Altersvorsorge oder einen Kredit. Die Werte pflegst du von Hand, z. B. einmal im Monat.</p>}
      {h.length > 1 && (
        <Section title="Verlauf (Monatsende)" footer="Kontostände aus dem Haushaltsbuch zum Monatsende plus der jeweils letzte erfasste Wert. Werte, die du nicht aktualisierst, bleiben gleich.">
          {h.map((x) => (
            <div className="row month-row" key={x.date}>
              <span className="month-label" style={{ color: 'var(--text-2)' }}>{MONTHS_SHORT[Number(x.date.slice(5, 7)) - 1]}</span>
              <span className="grow"><div className="bar" aria-hidden="true"><span style={{ width: `${pct(x.net.minor, max)}%`, background: x.net.minor < 0n ? 'var(--crit)' : 'var(--c-finanzen)' }} /></div></span>
              <span className="num small" style={{ minWidth: 104, textAlign: 'right' }}>{formatMoney(x.net)}</span>
            </div>
          ))}
        </Section>
      )}
      {list.some((a) => a.is_archived) && <Section title="Archiv">{list.filter((a) => a.is_archived).map(row)}</Section>}
      <p className="footnote">Depotkonten im Haushaltsbuch zählen bereits als Konto. Erfasse ein Depot nur an einer Stelle, sonst zählt es doppelt.</p>
      {sheet && <AssetSheet asset={sheet.asset} onClose={() => setSheet(null)} />}
    </>
  );
}

function AssetSheet({ asset, onClose, onDeleted }: { asset?: Asset; onClose: () => void; onDeleted?: () => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(asset?.name ?? '');
  const [kind, setKind] = useState<AssetKind>(asset?.kind ?? 'depot');
  const [institution, setInstitution] = useState(asset?.institution ?? '');
  const [value, setValue] = useState('');
  const [date, setDate] = useState(localToday());
  const [archived, setArchived] = useState(!!asset?.is_archived);
  const [err, setErr] = useState('');

  async function save() {
    try {
      if (asset) await app.planning.updateAsset(asset.id, { name, kind, institution, notes: asset.notes, archived }, asset.version);
      else {
        const v = value.trim() ? parsePositive(value) : null;
        if (value.trim() && !v) { setErr('Bitte den Betrag ohne Minus eingeben'); return; }
        await app.planning.createAsset({ name, kind, institution, value: v, valueDate: date });
      }
      refresh(); toast('Gespeichert'); onClose();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Sheet label={asset ? 'Wert bearbeiten' : 'Neuer Vermögenswert'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="vn">Name</label><input id="vn" className="input" placeholder="z. B. ETF-Depot, Autokredit" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="vk">Art</label>
          <select id="vk" className="input" value={kind} onChange={(e) => setKind(e.target.value as AssetKind)}>
            {Object.entries(ASSET_KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select></div>
        <div className="field"><label htmlFor="vi">Anbieter (optional)</label><input id="vi" className="input" value={institution} onChange={(e) => setInstitution(e.target.value)} /></div>
        {!asset && (
          <>
            <div className="field"><label htmlFor="vv">{kind === 'kredit' ? 'Aktuelle Restschuld in €' : 'Aktueller Wert in €'} (optional)</label><input id="vv" className="input" inputMode="decimal" placeholder="0,00" value={value} onChange={(e) => setValue(e.target.value)} /></div>
            <div className="field"><label htmlFor="vd">Stand vom</label><input id="vd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          </>
        )}
        {asset && (
          <label className="row" style={{ padding: '4px 0' }}>
            <input type="checkbox" className="toggle" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            <span className="grow">Archiviert (z. B. verkauft oder abbezahlt; trage vorher den Wert 0 ein)</span>
          </label>
        )}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim()}>Speichern</button>
      </form>
      {asset && <button className="btn danger" onClick={async () => { await app.planning.deleteAsset(asset.id); refresh(); toast('Gelöscht (Papierkorb)'); (onDeleted ?? onClose)(); }}><Icon name="trash" size={18} /> Löschen</button>}
    </Sheet>
  );
}

function AssetDetail({ asset, onBack }: { asset: Asset; onBack: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const values = useAsync(() => app.planning.assetValues(asset.id), [tick, asset.id]);
  const [edit, setEdit] = useState(false);
  const [add, setAdd] = useState(false);
  const [selected, setSelected] = useState<AssetValue | null>(null);
  const [value, setValue] = useState('');
  const [date, setDate] = useState(localToday());
  const [err, setErr] = useState('');

  async function save() {
    const v = parsePositive(value);
    if (!v) { setErr('Bitte den Betrag ohne Minus eingeben'); return; }
    try {
      await app.planning.addAssetValue(asset.id, date, v);
      refresh(); toast('Wert gespeichert'); setAdd(false); setValue(''); setErr('');
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <>
      <TopBar title={asset.name} large={false} onBack={onBack} backLabel="Vermögen" right={<button className="iconbtn" onClick={() => setEdit(true)}>Bearbeiten</button>} />
      <div className="tile breit" style={{ minHeight: 0 }}>
        <span className="small muted">{ASSET_KIND_LABEL[asset.kind]}{asset.institution ? ` · ${asset.institution}` : ''}</span>
        <b style={{ fontSize: 28, fontVariantNumeric: 'tabular-nums' }} aria-label="Aktueller Wert">{asset.value ? `${asset.isLiability ? '−' : ''}${formatMoney(asset.value)}` : 'kein Wert'}</b>
        {asset.value_date && <span className="small muted">Stand {fmtDate(asset.value_date)} · manuell erfasst</span>}
      </div>
      <button className="btn" onClick={() => setAdd(true)}><Icon name="plus" size={18} /> {asset.isLiability ? 'Restschuld aktualisieren' : 'Wert aktualisieren'}</button>
      <Section title="Verlauf">
        {values.data && values.data.length === 0 && <div className="row muted">Noch keine Werte.</div>}
        {(values.data ?? []).map((v, i, arr) => {
          const prev = arr[i + 1];
          const d = prev ? subtract(v.value, prev.value) : null;
          return <Row key={v.id} title={fmtDate(v.value_date)} sub={d && d.minor !== 0n ? <Amount value={asset.isLiability ? negate(d) : d} /> : 'manuell'} right={<span className="num">{formatMoney(v.value)}</span>} chevron={false}
            onClick={() => setSelected(v)} />;
        })}
      </Section>
      {selected && (
        <Sheet label="Wertstand" onClose={() => setSelected(null)}>
          <p>Stand vom {fmtDate(selected.value_date)}: {formatMoney(selected.value)}</p>
          <button className="btn danger" onClick={async () => { await app.planning.deleteAssetValue(selected.id); refresh(); toast('Wert gelöscht (Papierkorb)'); setSelected(null); }}><Icon name="trash" size={18} /> Wert löschen</button>
        </Sheet>
      )}
      {add && (
        <Sheet label={asset.isLiability ? 'Restschuld' : 'Neuer Wert'} onClose={() => setAdd(false)}>
          <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <div className="field"><label htmlFor="nv">{asset.isLiability ? 'Restschuld in €' : 'Wert in €'}</label><input id="nv" className="input" inputMode="decimal" autoFocus placeholder={asset.value ? moneyInput(asset.value) : '0,00'} value={value} onChange={(e) => setValue(e.target.value)} /></div>
            <div className="field"><label htmlFor="nd">Stand vom</label><input id="nd" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            {err && <div className="error" role="alert">{err}</div>}
            <button className="btn" disabled={!value.trim()}>Speichern</button>
          </form>
        </Sheet>
      )}
      {edit && <AssetSheet asset={asset} onClose={() => setEdit(false)} onDeleted={onBack} />}
    </>
  );
}
