import { useEffect, useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, TopBar, fmtDate, fmtDateTime, useAsync } from '../../components/common';
import { money } from '../../../core/money';
import { pickFile } from '../../../platform/files';
import { FIELD_LABEL, analyzeFile, classifyRows, mapRows, type ImportField, type ImportRow, type Mapping, type ParsedFile } from '../../../modules/finance/csvImport';
import { Amount } from './forms';

const STATE_LABEL: Record<ImportRow['state'], { text: string; cls: string }> = {
  neu: { text: 'neu', cls: 'ok' },
  dublette: { text: 'Dublette', cls: '' },
  moeglich: { text: 'mögliche Dublette', cls: 'warn' },
  vorgemerkt: { text: 'vorgemerkt', cls: '' },
  fehler: { text: 'Fehler', cls: 'crit' },
};
const EDITABLE: ImportField[] = ['date', 'amount', 'debit', 'credit', 'counterparty', 'payer', 'purpose', 'valueDate', 'bookingText', 'status'];

/** CSV-Import mit Vorschau, Spaltenzuordnung und Dublettenerkennung. Die Datei verlässt das Gerät nicht und wird nicht gespeichert. */
export function ImportView({ onBack }: { onBack: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const history = useAsync(() => app.ledger.imports(), [tick]);
  const [accountId, setAccountId] = useState('');
  const [file, setFile] = useState<{ name: string; parsed: ParsedFile } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showMapping, setShowMapping] = useState(false);
  const acc = accountId || accounts.data?.[0]?.id || '';

  useEffect(() => {
    if (!file || !acc) { setRows(null); return; }
    let alive = true;
    (async () => {
      const drafts = mapRows(file.parsed, mapping);
      const classified = await classifyRows(acc, drafts, await app.ledger.existingForImport(acc));
      if (alive) setRows(classified);
    })().catch((e: Error) => setErr(e.message));
    return () => { alive = false; };
  }, [app, file, mapping, acc, tick]);

  async function choose() {
    setErr('');
    const f = await pickFile('.csv,text/csv,text/plain,text/comma-separated-values');
    if (!f) return;
    try {
      const parsed = analyzeFile(new Uint8Array(await f.arrayBuffer()));
      setFile({ name: f.name, parsed });
      setMapping(parsed.mapping);
    } catch (e) {
      setFile(null);
      setErr((e as Error).message);
    }
  }

  async function runImport() {
    if (!rows || !file) return;
    setBusy(true);
    try {
      const r = await app.ledger.importRows(acc, rows, { fileName: file.name, profile: file.parsed.profile?.id ?? null });
      toast(`${r.imported} Buchung${r.imported === 1 ? '' : 'en'} importiert`);
      setFile(null);
      setRows(null);
      refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const count = (s: ImportRow['state']) => rows?.filter((r) => r.state === s).length ?? 0;
  const selected = rows?.filter((r) => r.selected).length ?? 0;
  const toggle = (line: number) => setRows((rs) => rs && rs.map((r) => (r.line === line && (r.state === 'neu' || r.state === 'moeglich') ? { ...r, selected: !r.selected } : r)));

  return (
    <>
      <TopBar title="CSV-Import" large={false} onBack={onBack} backLabel="Haushaltsbuch" />
      {accounts.data && accounts.data.length === 0 ? <p className="muted">Lege zuerst ein Konto an.</p> : (
        <>
          <div className="field">
            <label htmlFor="ia">In Konto importieren</label>
            <select id="ia" className="input" value={acc} onChange={(e) => setAccountId(e.target.value)}>
              {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <button className="btn" onClick={choose}>{file ? 'Andere Datei wählen' : 'CSV-Datei wählen'}</button>
          <p className="footnote">Umsätze im Online-Banking als CSV exportieren und hier auswählen. Die Datei wird nur auf diesem Gerät gelesen und nicht gespeichert. Vorgemerkte Umsätze werden erst übernommen, wenn sie gebucht sind.</p>
        </>
      )}
      {err && <div className="error" role="alert">{err}</div>}

      {file && rows && (
        <>
          <Section title="Datei" footer={file.parsed.profile ? undefined : 'Format nicht als bekannte Bank erkannt. Die Spalten wurden anhand ihrer Namen zugeordnet – bitte in der Vorschau prüfen.'}>
            <Row title={file.name} sub={file.parsed.profile ? `Erkannt: ${file.parsed.profile.label}` : 'Unbekanntes Format'} chevron={false} />
            <Row title="Spalten zuordnen" sub={showMapping ? undefined : `Datum: ${file.parsed.header[mapping.date ?? -1] ?? '–'} · Betrag: ${file.parsed.header[mapping.amount ?? -1] ?? (mapping.debit !== undefined ? 'Soll/Haben' : '–')}`} onClick={() => setShowMapping(!showMapping)} />
          </Section>
          {showMapping && (
            <div className="group" style={{ padding: '4px 16px' }}>
              {EDITABLE.map((f) => (
                <div className="field" key={f}>
                  <label htmlFor={`m-${f}`}>{FIELD_LABEL[f]}</label>
                  <select id={`m-${f}`} className="input" value={mapping[f] ?? ''} onChange={(e) => setMapping({ ...mapping, [f]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                    <option value="">– nicht verwenden –</option>
                    {file.parsed.header.map((h, i) => <option key={i} value={i}>{h || `Spalte ${i + 1}`}</option>)}
                  </select>
                </div>
              ))}
            </div>
          )}
          <Section title="Vorschau" footer="Dubletten (bereits importiert) werden nie doppelt übernommen. Mögliche Dubletten ähneln einer von Hand erfassten Buchung und sind deshalb abgewählt – bei Bedarf antippen.">
            <Row title="Neu" right={<span className="badge ok">{count('neu')}</span>} chevron={false} />
            {count('dublette') > 0 && <Row title="Bereits importiert" right={<span className="badge">{count('dublette')}</span>} chevron={false} />}
            {count('moeglich') > 0 && <Row title="Mögliche Dubletten" right={<span className="badge warn">{count('moeglich')}</span>} chevron={false} />}
            {count('vorgemerkt') > 0 && <Row title="Vorgemerkt (später)" right={<span className="badge">{count('vorgemerkt')}</span>} chevron={false} />}
            {count('fehler') > 0 && <Row title="Nicht lesbar" right={<span className="badge crit">{count('fehler')}</span>} chevron={false} />}
          </Section>
          <button className="btn" disabled={busy || selected === 0} onClick={runImport}>{busy ? 'Importiere …' : `${selected} Buchung${selected === 1 ? '' : 'en'} importieren`}</button>
          <Section title="Zeilen">
            {rows.slice(0, 300).map((r) => {
              const st = STATE_LABEL[r.state];
              const selectable = r.state === 'neu' || r.state === 'moeglich';
              return (
                <label key={r.line} className="row" style={{ opacity: r.selected ? 1 : 0.6 }}>
                  <input type="checkbox" className="toggle" aria-label={`Zeile ${r.line} importieren`} checked={r.selected} disabled={!selectable} onChange={() => toggle(r.line)} />
                  <span className="grow">
                    <div className="title">{r.counterparty || '(ohne Namen)'} <span className={`badge ${st.cls}`}>{st.text}</span></div>
                    <div className="sub">{r.date ? fmtDate(r.date) : `Zeile ${r.line}`}{r.purpose ? ` · ${r.purpose}` : ''}{r.note ? ` · ${r.note}` : ''}</div>
                  </span>
                  {r.state !== 'fehler' && <Amount value={money(r.amountMinor)} />}
                </label>
              );
            })}
            {rows.length > 300 && <div className="row muted">… und {rows.length - 300} weitere Zeilen</div>}
          </Section>
        </>
      )}

      <Section title="Bisherige Importe" footer="„Rückgängig“ verschiebt alle Buchungen eines Imports in den Papierkorb.">
        {(history.data ?? []).length === 0 && <div className="row muted">Noch keine Importe.</div>}
        {(history.data ?? []).map((h) => (
          <Row key={h.id} title={h.file_name} sub={`${fmtDateTime(h.created_at)} · ${h.account_name} · ${h.rows_imported} übernommen, ${h.rows_duplicate} Dubletten`} chevron={false}
            right={<button className="iconbtn" onClick={async () => { const n = await app.ledger.undoImport(h.id); refresh(); toast(`${n} Buchungen in den Papierkorb verschoben`); }}>Rückgängig</button>} />
        ))}
      </Section>
    </>
  );
}
