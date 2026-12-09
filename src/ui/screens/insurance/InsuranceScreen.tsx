import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, fmtDate, localToday, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { formatMoney, parseEuroInput, type Money } from '../../../core/money';
import { CLAIM_STATUS_LABEL, Insurance, POLICY_KIND_LABEL, type Claim, type ClaimStatus, type Policy } from '../../../modules/insurance/insurance';
import { INTERVAL_LABEL, type Interval } from '../../../modules/finance/recurrence';
import type { NoticeUnit } from '../../../modules/contracts/notice';
import { moneyInput } from '../finance/forms';
import { Attachments } from '../documents/parts';
import { RelatedTasks } from '../Tasks';
import { openContractNext } from '../contracts/ContractsScreen';

function parseOpt(s: string): Money | null | 'fehler' {
  if (!s.trim()) return null;
  try { const m = parseEuroInput(s); return m.minor < 0n ? 'fehler' : m; } catch { return 'fehler'; }
}

/** Versicherungen (Modul 05): Policen und Schadensfälle. */
export function InsuranceScreen() {
  const { app, tick, pop } = useApp();
  const today = localToday();
  const list = useAsync(() => app.insurance.policies(today), [tick]);
  const claims = useAsync(() => app.insurance.claims(), [tick]);
  const total = useAsync(() => app.insurance.yearlyTotal(today), [tick]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  const all = list.data ?? [];
  const open = all.find((p) => p.id === openId);
  if (openId && open) return <PolicyView p={open} onBack={() => setOpenId(null)} />;
  const openClaims = (claims.data ?? []).filter((c) => !['reguliert', 'abgelehnt', 'zurueckgezogen'].includes(c.status));
  const kinds = new Set(all.filter((p) => p.contract.status !== 'beendet').map((p) => p.kind));

  return (
    <>
      <TopBar title="Versicherungen" onBack={pop} />
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span>Beiträge pro Jahr</span>
        <strong className="num" style={{ fontSize: 22 }}>{total.data ? formatMoney(total.data) : '…'}</strong>
      </div>
      <button className="btn" onClick={() => setCreate(true)}><Icon name="plus" size={18} /> Versicherung anlegen</button>
      {list.data && all.length === 0 && <p className="muted">Trage deine Policen ein: Beitrag, Versicherungssumme, Selbstbeteiligung, Leistungen und Notfallnummer. Kündigungsfristen und Beiträge laufen automatisch über „Verträge & Abos“.</p>}
      {openClaims.length > 0 && (
        <Section title="Offene Schadensfälle">
          {openClaims.map((c) => {
            const f = Insurance.followUp(c, today);
            return <Row key={c.id} icon="alert" title={<>{c.title}{f && <span className={`badge ${f === 'melden' ? 'crit' : 'warn'}`} style={{ marginLeft: 6 }}>{f === 'melden' ? 'melden' : 'nachfragen'}</span>}</>}
              sub={`${POLICY_KIND_LABEL[c.policy_kind]} · ${fmtDate(c.occurred_on)} · ${CLAIM_STATUS_LABEL[c.status]}`} onClick={() => setOpenId(c.policy_id)} />;
          })}
        </Section>
      )}
      {all.length > 0 && (
        <Section title="Policen">
          {all.map((p) => (
            <Row key={p.id} icon="shield" title={<>{p.contract.name}{p.contract.status !== 'aktiv' && <span className="badge" style={{ marginLeft: 6 }}>{p.contract.status === 'gekuendigt' ? 'gekündigt' : 'beendet'}</span>}</>}
              sub={[POLICY_KIND_LABEL[p.kind], p.contract.provider, p.openClaims ? `${p.openClaims} offene${p.openClaims === 1 ? 'r' : ''} Schaden` : null].filter(Boolean).join(' · ')}
              right={<span className="num">{formatMoney(p.yearly)}/J</span>} onClick={() => setOpenId(p.id)} />
          ))}
        </Section>
      )}
      {all.length > 0 && <p className="footnote">Erfasst: {[...kinds].map((k) => POLICY_KIND_LABEL[k]).join(', ') || '–'}. Beiträge auf das Jahr umgerechnet.</p>}
      {create && <PolicySheet onClose={() => setCreate(false)} onCreated={setOpenId} />}
    </>
  );
}

function PolicyView({ p, onBack }: { p: Policy; onBack: () => void }) {
  const { app, tick, push, refresh, toast } = useApp();
  const claims = useAsync(() => app.insurance.claims({ policyId: p.id }), [tick, p.id]);
  const [sheet, setSheet] = useState<'edit' | 'claim' | 'delete' | null>(null);
  const [claimId, setClaimId] = useState<string | null>(null);
  const claim = (claims.data ?? []).find((c) => c.id === claimId);
  if (claimId && claim) return <ClaimView c={claim} p={p} onBack={() => setClaimId(null)} />;
  const c = p.contract;

  return (
    <>
      <TopBar title={c.name} large={false} onBack={onBack} backLabel="Versicherungen"
        right={<button className="iconbtn" onClick={() => setSheet('edit')} aria-label="Police bearbeiten"><Icon name="edit" size={20} /></button>} />
      {p.hotline && <a className="btn" href={`tel:${p.hotline.replace(/[^\d+]/g, '')}`}>Schaden-Hotline {p.hotline}</a>}
      <Section title="Police">
        <Row title="Art" right={POLICY_KIND_LABEL[p.kind]} chevron={false} />
        {c.provider && <Row title="Versicherer" right={c.provider} chevron={false} />}
        {p.policy_no && <Row title="Versicherungsnummer" right={p.policy_no} chevron={false} />}
        <Row title="Beitrag" right={<span className="num">{formatMoney(c.cost)} {INTERVAL_LABEL[c.cost_interval]}</span>} chevron={false} />
        {p.insuredSum && <Row title="Versicherungssumme" right={<span className="num">{formatMoney(p.insuredSum)}</span>} chevron={false} />}
        {p.deductible && <Row title="Selbstbeteiligung" right={<span className="num">{formatMoney(p.deductible)}</span>} chevron={false} />}
        {p.coverage && <Row title="Leistungen" sub={p.coverage} chevron={false} />}
        {p.claim_contact && <Row title="Schadenmeldung" sub={p.claim_contact} chevron={false} />}
        {p.notes && <Row title="Notizen" sub={p.notes} chevron={false} />}
      </Section>
      <Section title="Laufzeit und Kündigung">
        <Row title={c.status === 'aktiv' && c.deadline ? `Kündigen bis ${fmtDate(c.deadline)}` : c.status === 'aktiv' ? 'Keine Frist offen' : `${c.status === 'gekuendigt' ? 'Gekündigt' : 'Beendet'} · Ende ${fmtDate(c.endDate)}`}
          sub="Fristen, Beitragsänderung und Kündigung unter „Verträge & Abos“" onClick={() => { openContractNext(c.id); push({ kind: 'module', id: 'contracts.contracts' }); }} />
      </Section>
      <Section title={`Schadensfälle${claims.data?.length ? ` (${claims.data.length})` : ''}`}>
        {(claims.data ?? []).map((x) => (
          <Row key={x.id} icon="alert" title={x.title} sub={`${fmtDate(x.occurred_on)} · ${CLAIM_STATUS_LABEL[x.status]}${x.paid ? ` · erstattet ${formatMoney(x.paid)}` : ''}`} onClick={() => setClaimId(x.id)} />
        ))}
        <div className="row"><button type="button" className="chip" onClick={() => setSheet('claim')}>Schaden erfassen</button></div>
      </Section>
      <RelatedTasks entityType="ins_policy" entityId={p.id} />
      <Attachments entityType="ins_policy" entityId={p.id} relation="vertrag" title="Police & Bedingungen" defaultCategory="versicherung" />
      <button className="btn danger" onClick={() => setSheet('delete')}><Icon name="trash" size={18} /> Löschen</button>
      {sheet === 'edit' && <PolicySheet p={p} onClose={() => setSheet(null)} />}
      {sheet === 'claim' && <ClaimSheet policyId={p.id} onClose={() => setSheet(null)} onCreated={setClaimId} />}
      {sheet === 'delete' && (
        <Sheet label="Versicherung löschen?" onClose={() => setSheet(null)}>
          <p className="small">Police, Schadensfälle und der zugehörige Vertrag kommen in den Papierkorb. Kündigen musst du beim Versicherer selbst.</p>
          <button className="btn danger" onClick={async () => { await app.insurance.deletePolicy(p.id, localToday()); refresh(); toast('Gelöscht (Papierkorb)'); onBack(); }}>In den Papierkorb</button>
        </Sheet>
      )}
    </>
  );
}

function PolicySheet({ p, onClose, onCreated }: { p?: Policy; onClose: () => void; onCreated?: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const [kind, setKind] = useState(p?.kind ?? 'haftpflicht');
  const [name, setName] = useState(p?.contract.name ?? '');
  const [provider, setProvider] = useState(p?.contract.provider ?? '');
  const [policyNo, setPolicyNo] = useState(p?.policy_no ?? '');
  const [cost, setCost] = useState('');
  const [interval, setInterval] = useState<Interval>('jaehrlich');
  const [start, setStart] = useState(today);
  const [term, setTerm] = useState('12');
  const [notice, setNotice] = useState('3');
  const [unit, setUnit] = useState<NoticeUnit>('monate');
  const [accountId, setAccountId] = useState('');
  const [sumIns, setSumIns] = useState(p?.insuredSum ? moneyInput(p.insuredSum) : '');
  const [deduct, setDeduct] = useState(p?.deductible ? moneyInput(p.deductible) : '');
  const [coverage, setCoverage] = useState(p?.coverage ?? '');
  const [hotline, setHotline] = useState(p?.hotline ?? '');
  const [contact, setContact] = useState(p?.claim_contact ?? '');
  const [notes, setNotes] = useState(p?.notes ?? '');
  const [err, setErr] = useState('');

  async function save() {
    const s = parseOpt(sumIns), d = parseOpt(deduct);
    if (s === 'fehler' || d === 'fehler') { setErr('Beträge bitte als Euro-Betrag eingeben'); return; }
    const fields = { kind, policyNo, insuredSum: s, deductible: d, coverage, hotline, claimContact: contact, notes };
    try {
      if (p) {
        await app.insurance.updatePolicy(p.id, fields, p.version);
        refresh(); toast('Gespeichert'); onClose();
      } else {
        const c = parseOpt(cost);
        if (c === 'fehler' || c === null) { setErr('Bitte den Beitrag eingeben'); return; }
        const int = (x: string) => (/^\d+$/.test(x.trim()) ? Number(x.trim()) : NaN);
        const id = await app.insurance.createPolicy({
          name: name.trim() || POLICY_KIND_LABEL[kind]!, provider, startDate: start, minTermMonths: int(term), renewal: 'verlaengerung', renewalMonths: 12,
          noticeValue: int(notice), noticeUnit: unit, cost: c, costInterval: interval, accountId: accountId || null,
        }, fields, today);
        refresh(); toast('Versicherung angelegt'); onClose(); onCreated?.(id);
      }
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Sheet label={p ? 'Police bearbeiten' : 'Neue Versicherung'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="ia">Art</label>
          <select id="ia" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(POLICY_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        {!p && (
          <>
            <div className="field"><label htmlFor="in">Bezeichnung (optional)</label><input id="in" className="input" placeholder={POLICY_KIND_LABEL[kind]} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><label htmlFor="iv">Versicherer</label><input id="iv" className="input" value={provider} onChange={(e) => setProvider(e.target.value)} /></div>
          </>
        )}
        <div className="field"><label htmlFor="ip">Versicherungsnummer</label><input id="ip" className="input" value={policyNo} onChange={(e) => setPolicyNo(e.target.value)} /></div>
        {!p && (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              <div className="field" style={{ flex: 1 }}><label htmlFor="ib">Beitrag in €</label><input id="ib" className="input" inputMode="decimal" placeholder="0,00" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor="ir">Zahlweise</label>
                <select id="ir" className="input" value={interval} onChange={(e) => setInterval(e.target.value as Interval)}>
                  {Object.entries(INTERVAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select></div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div className="field" style={{ flex: 1 }}><label htmlFor="is">Versicherungsbeginn</label><input id="is" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor="il">Erste Laufzeit (Monate)</label><input id="il" className="input" inputMode="numeric" value={term} onChange={(e) => setTerm(e.target.value)} /></div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div className="field" style={{ flex: 1 }}><label htmlFor="ik">Kündigungsfrist</label><input id="ik" className="input" inputMode="numeric" value={notice} onChange={(e) => setNotice(e.target.value)} /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor="iu">Einheit</label>
                <select id="iu" className="input" value={unit} onChange={(e) => setUnit(e.target.value as NoticeUnit)}>
                  <option value="tage">Tage</option><option value="wochen">Wochen</option><option value="monate">Monate</option>
                </select></div>
            </div>
            <p className="small muted">Verlängert sich jährlich. Abweichende Regeln später unter „Verträge & Abos“ anpassen.</p>
            {(accounts.data?.length ?? 0) > 0 && (
              <div className="field"><label htmlFor="ikt">Beitrag im Haushaltsbuch einplanen</label>
                <select id="ikt" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  <option value="">Nicht einplanen</option>
                  {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>von {a.name}</option>)}
                </select></div>
            )}
          </>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="isum">Versicherungssumme in €</label><input id="isum" className="input" inputMode="decimal" value={sumIns} onChange={(e) => setSumIns(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="isb">Selbstbeteiligung in €</label><input id="isb" className="input" inputMode="decimal" value={deduct} onChange={(e) => setDeduct(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="ile">Wichtige Leistungen</label><textarea id="ile" className="input" rows={3} placeholder="z. B. Schlüsselverlust, Mietsachschäden, Fahrraddiebstahl bis 1.000 €" value={coverage} onChange={(e) => setCoverage(e.target.value)} /></div>
        <div className="field"><label htmlFor="iho">Schaden-Hotline</label><input id="iho" className="input" inputMode="tel" value={hotline} onChange={(e) => setHotline(e.target.value)} /></div>
        <div className="field"><label htmlFor="ico">Schadenmeldung (E-Mail, Portal)</label><input id="ico" className="input" value={contact} onChange={(e) => setContact(e.target.value)} /></div>
        <div className="field"><label htmlFor="ino">Notizen</label><textarea id="ino" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn">Speichern</button>
      </form>
    </Sheet>
  );
}

function ClaimSheet({ policyId, c, onClose, onCreated }: { policyId: string; c?: Claim; onClose: () => void; onCreated?: (id: string) => void }) {
  const { app, refresh, toast } = useApp();
  const [title, setTitle] = useState(c?.title ?? '');
  const [occurred, setOccurred] = useState(c?.occurred_on ?? localToday());
  const [reported, setReported] = useState(c?.reported_on ?? '');
  const [claimNo, setClaimNo] = useState(c?.claim_no ?? '');
  const [damage, setDamage] = useState(c?.damage ? moneyInput(c.damage) : '');
  const [desc, setDesc] = useState(c?.description ?? '');
  const [err, setErr] = useState('');
  async function save() {
    const d = parseOpt(damage);
    if (d === 'fehler') { setErr('Schadenshöhe bitte als Euro-Betrag eingeben'); return; }
    const input = { title, description: desc, occurredOn: occurred, reportedOn: reported || null, claimNo, damage: d };
    try {
      if (c) { await app.insurance.updateClaim(c.id, input, c.version); refresh(); toast('Gespeichert'); onClose(); }
      else { const id = await app.insurance.createClaim(policyId, input); refresh(); toast('Schaden erfasst'); onClose(); onCreated?.(id); }
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={c ? 'Schaden bearbeiten' : 'Schaden erfassen'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="ct">Was ist passiert?</label><input id="ct" className="input" placeholder="z. B. Wasserschaden Küche" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="co">Schadensdatum</label><input id="co" className="input" type="date" value={occurred} onChange={(e) => setOccurred(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cr">Gemeldet am</label><input id="cr" className="input" type="date" value={reported} onChange={(e) => setReported(e.target.value)} /></div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cn">Schadennummer</label><input id="cn" className="input" value={claimNo} onChange={(e) => setClaimNo(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label htmlFor="cd">Schadenshöhe in €</label><input id="cd" className="input" inputMode="decimal" value={damage} onChange={(e) => setDamage(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="cb">Hergang (für die Meldung)</label><textarea id="cb" className="input" rows={4} placeholder="Wann, wo, wie, wer war beteiligt, was ist beschädigt?" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!title.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}

const NEXT: Partial<Record<ClaimStatus, { status: ClaimStatus; label: string }[]>> = {
  offen: [{ status: 'gemeldet', label: 'Gemeldet' }, { status: 'zurueckgezogen', label: 'Doch nicht melden' }],
  gemeldet: [{ status: 'in_bearbeitung', label: 'Rückmeldung erhalten' }, { status: 'abgelehnt', label: 'Abgelehnt' }, { status: 'zurueckgezogen', label: 'Zurückgezogen' }],
  in_bearbeitung: [{ status: 'in_bearbeitung', label: 'Neue Rückmeldung' }, { status: 'abgelehnt', label: 'Abgelehnt' }, { status: 'zurueckgezogen', label: 'Zurückgezogen' }],
  abgelehnt: [{ status: 'in_bearbeitung', label: 'Wieder aufnehmen (Widerspruch)' }],
  reguliert: [{ status: 'in_bearbeitung', label: 'Wieder aufnehmen' }],
  zurueckgezogen: [{ status: 'offen', label: 'Wieder öffnen' }],
};

function ClaimView({ c, p, onBack }: { c: Claim; p: Policy; onBack: () => void }) {
  const { app, refresh, toast } = useApp();
  const today = localToday();
  const [sheet, setSheet] = useState<'edit' | 'pay' | 'delete' | null>(null);
  const [date, setDate] = useState(today);
  const follow = Insurance.followUp(c, today);
  const report = [
    `Schadenmeldung${c.claim_no ? ` (Schadennummer ${c.claim_no})` : ''}`,
    `Versicherung: ${p.contract.name}${p.contract.provider ? `, ${p.contract.provider}` : ''}${p.policy_no ? `, Versicherungsnummer ${p.policy_no}` : ''}`,
    `Schadensdatum: ${fmtDate(c.occurred_on)}`,
    `Was ist passiert: ${c.title}`,
    c.description ? `Hergang: ${c.description}` : '',
    c.damage ? `Geschätzte Schadenshöhe: ${formatMoney(c.damage)}` : '',
  ].filter(Boolean).join('\n');
  return (
    <>
      <TopBar title={c.title} large={false} onBack={onBack} backLabel={p.contract.name}
        right={<button className="iconbtn" onClick={() => setSheet('edit')} aria-label="Schaden bearbeiten"><Icon name="edit" size={20} /></button>} />
      <div className="card">
        <div className="small muted">Status</div>
        <div style={{ fontSize: 20, fontWeight: 600 }} data-testid="schadenstatus">{CLAIM_STATUS_LABEL[c.status]}</div>
        {follow === 'melden' && <p className="small" style={{ color: 'var(--crit)' }}>Bitte unverzüglich melden. Eine späte Meldung kann die Leistung gefährden (§ 30 VVG).</p>}
        {follow === 'nachfragen' && <p className="small" style={{ color: 'var(--warn)' }}>Seit über 30 Tagen keine Rückmeldung eingetragen – nachfragen?</p>}
        {c.specialTermination && c.specialTermination.until >= today && <p className="small">Kündigung nach dem Schadensfall möglich bis {fmtDate(c.specialTermination.until)} ({c.specialTermination.basis}; gilt auch für den Versicherer). Details in den Bedingungen.</p>}
      </div>
      {NEXT[c.status] && (
        <Section title="Neuer Stand">
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input className="input" type="date" aria-label="Datum des neuen Stands" value={date} onChange={(e) => setDate(e.target.value)} style={{ flex: '1 1 100%' }} />
            {NEXT[c.status]!.map((n) => <button key={n.label} type="button" className="chip" onClick={async () => { try { await app.insurance.setClaimStatus(c.id, n.status, date); refresh(); toast('Stand eingetragen'); } catch (e) { toast((e as Error).message); } }}>{n.label}</button>)}
            {c.status !== 'zurueckgezogen' && <button type="button" className="chip" onClick={() => setSheet('pay')}>Erstattung erhalten</button>}
          </div>
        </Section>
      )}
      <Section title="Angaben">
        <Row title="Schadensdatum" right={fmtDate(c.occurred_on)} chevron={false} />
        {c.reported_on && <Row title="Gemeldet am" right={fmtDate(c.reported_on)} chevron={false} />}
        {c.claim_no && <Row title="Schadennummer" right={c.claim_no} chevron={false} />}
        {c.damage && <Row title="Schadenshöhe" right={<span className="num">{formatMoney(c.damage)}</span>} chevron={false} />}
        {p.deductible && <Row title="Selbstbeteiligung" right={<span className="num">{formatMoney(p.deductible)}</span>} chevron={false} />}
        {c.paid && <Row title="Erstattet" sub={c.paid_on ? `am ${fmtDate(c.paid_on)}${c.transaction_id ? ' · im Haushaltsbuch gebucht' : ''}` : undefined} right={<span className="num">{formatMoney(c.paid)}</span>} chevron={false} />}
        {c.description && <Row title="Hergang" sub={c.description} chevron={false} />}
      </Section>
      {!['reguliert', 'abgelehnt', 'zurueckgezogen'].includes(c.status) && <RelatedTasks entityType="ins_claim" entityId={c.id} />}
      <Attachments entityType="ins_claim" entityId={c.id} title="Fotos & Belege" defaultCategory="versicherung" />
      <button className="btn secondary" onClick={() => navigator.clipboard?.writeText(report).then(() => toast('Meldetext kopiert'), () => toast('Kopieren nicht möglich'))}>Meldetext kopieren</button>
      <button className="btn danger" onClick={() => setSheet('delete')}><Icon name="trash" size={18} /> Löschen</button>
      {sheet === 'edit' && <ClaimSheet policyId={p.id} c={c} onClose={() => setSheet(null)} />}
      {sheet === 'pay' && <PayoutSheet c={c} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && (
        <Sheet label="Schadensfall löschen?" onClose={() => setSheet(null)}>
          <p className="small">„{c.title}“ kommt in den Papierkorb. {c.transaction_id ? 'Die gebuchte Erstattung bleibt im Haushaltsbuch.' : ''}</p>
          <button className="btn danger" onClick={async () => { await app.insurance.deleteClaim(c.id); refresh(); toast('Gelöscht (Papierkorb)'); onBack(); }}>In den Papierkorb</button>
        </Sheet>
      )}
    </>
  );
}

function PayoutSheet({ c, onClose }: { c: Claim; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), []);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(localToday());
  const [accountId, setAccountId] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    const m = parseOpt(amount);
    if (m === 'fehler' || m === null) { setErr('Bitte einen Betrag eingeben'); return; }
    try { await app.insurance.recordPayout(c.id, m, date, accountId || null); refresh(); toast('Erstattung eingetragen'); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label="Erstattung erhalten" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="ea">Betrag in €</label><input id="ea" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="ed2">Datum</label><input id="ed2" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="ek2">Im Haushaltsbuch buchen</label>
          <select id="ek2" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Nicht buchen (z. B. kommt per Import)</option>
            {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>Eingang auf {a.name}</option>)}
          </select></div>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!amount.trim()}>Speichern</button>
      </form>
    </Sheet>
  );
}
