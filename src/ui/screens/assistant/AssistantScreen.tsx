import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, TopBar, fmtDateTime, useAsync } from '../../components/common';
import { dismissNotice, groupInfo, openNotices, pastNotices, quietCandidates, restoreNotice, snoozeNotice, type NoticeRow } from '../../../core/notices';

type View = 'offen' | 'woche' | 'regeln' | 'frueher';
const SEV: Record<NoticeRow['severity'], string> = { kritisch: 'crit', warnung: 'warn', info: '' };
const SEV_LABEL: Record<NoticeRow['severity'], string> = { kritisch: 'kritisch', warnung: 'Warnung', info: 'Info' };

/** Öffnet das Ziel eines Hinweises (Modul oder Einstellungsseite). */
export function useOpenTarget() {
  const { app, push } = useApp();
  return (target: string | null) => {
    if (!target) return;
    if (target.startsWith('settings:')) return push({ kind: 'settings', page: target.slice(9) });
    if (target === 'core') return push({ kind: 'settings' });
    if (app.registry.isEnabled(target)) push({ kind: 'module', id: target });
  };
}
const targetLabel = (app: ReturnType<typeof useApp>['app'], t: string | null) =>
  !t ? null : t.startsWith('settings:') || t === 'core' ? 'Einstellungen öffnen' : app.registry.isEnabled(t) ? `${app.registry.all().find((m) => m.id === t)?.name ?? 'Modul'} öffnen` : null;

/** Ein Hinweis mit aufklappbarem „Warum?“. */
export function NoticeCard({ n, compact = false }: { n: NoticeRow; compact?: boolean }) {
  const { app, refresh, toast } = useApp();
  const open = useOpenTarget();
  const [why, setWhy] = useState(false);
  const later = async (days: number) => { await snoozeNotice(app.db, n.id, new Date(Date.now() + days * 86400_000)); refresh(); toast(days === 1 ? 'Bis morgen zurückgestellt' : `Für ${days} Tage zurückgestellt`); };
  const label = targetLabel(app, n.action_module);
  return (
    <div className="notice" data-testid="hinweis">
      <span className={`badge ${SEV[n.severity]}`}>{SEV_LABEL[n.severity]}</span>
      <div style={{ flex: 1 }}>
        <button className="back" style={{ color: 'var(--text)', padding: 0, minHeight: 0, textAlign: 'left' }} aria-expanded={why} onClick={() => setWhy(!why)}>{n.title}</button>
        {why && (
          <div className="small" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
            <div className="muted"><b>Warum?</b> {n.explanation}</div>
            {n.facts.length > 0 && (
              <dl className="facts" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 12px', margin: 0 }}>
                {n.facts.map((f) => [<dt key={`${f.label}-t`} className="muted">{f.label}</dt>, <dd key={`${f.label}-d`} style={{ margin: 0 }}>{f.value}</dd>])}
              </dl>
            )}
            {n.next_step && <div><b>Nächster Schritt:</b> {n.next_step}</div>}
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {label && <button type="button" className="chip" onClick={() => open(n.action_module)}>{label}</button>}
              <button type="button" className="chip" onClick={() => void later(1)}>Morgen</button>
              {!compact && <button type="button" className="chip" onClick={() => void later(7)}>In 7 Tagen</button>}
              <button type="button" className="chip" onClick={async () => { await dismissNotice(app.db, n.id); refresh(); }}>Ausblenden</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Assistent (Modul 29): offene Hinweise mit Begründung, Regelkatalog, frühere Hinweise. */
export function AssistantScreen() {
  const { pop } = useApp();
  const [view, setView] = useState<View>('offen');
  return (
    <>
      <TopBar title="Assistent" onBack={pop} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Ansicht">
        {([['offen', 'Hinweise'], ['woche', 'Woche'], ['regeln', 'Regeln'], ['frueher', 'Früher']] as [View, string][]).map(([k, l]) => (
          <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'offen' && <OpenList />}
      {view === 'woche' && <Week />}
      {view === 'regeln' && <Rules />}
      {view === 'frueher' && <Past />}
      <p className="footnote">Alle Hinweise entstehen aus festen Regeln auf deinem iPhone. Es werden keine Daten an einen Dienst oder eine KI gesendet.</p>
    </>
  );
}

function OpenList() {
  const { app, tick, refresh, toast } = useApp();
  const list = useAsync(() => openNotices(app.db, new Set(app.registry.enabledIds())), [tick]);
  const quiet = useAsync(async () => {
    const p = await app.assistant.prefs();
    const active = new Set(app.registry.activeNoticeRules().map((r) => r.id));
    return (await quietCandidates(app.db)).filter((q) => active.has(q.ruleId) && !p.disabled.includes(q.ruleId));
  }, [tick]);
  const [unfold, setUnfold] = useState<Set<string>>(new Set());
  const { shown, folded } = groupInfo(list.data ?? []);
  const groups: [string, NoticeRow[]][] = [['Wichtig', shown.filter((n) => n.severity !== 'info')], ['Zur Info', shown.filter((n) => n.severity === 'info')]];
  return (
    <>
      {list.data && list.data.length === 0 && <p className="muted">Alles im grünen Bereich.</p>}
      {groups.filter(([, l]) => l.length).map(([t, l]) => (
        <Section key={t} title={t}><div style={{ padding: '4px 16px' }}>
          {l.map((n) => <NoticeCard key={n.id} n={n} />)}
          {t === 'Zur Info' && [...folded].map(([rule, more]) => unfold.has(rule)
            ? more.map((n) => <NoticeCard key={n.id} n={n} />)
            : <button key={rule} type="button" className="chip" data-testid="weitere-hinweise" onClick={() => setUnfold(new Set([...unfold, rule]))}>{more.length} weitere ähnliche Hinweise</button>)}
        </div></Section>
      ))}
      {(quiet.data ?? []).map((q) => (
        <Section key={q.ruleId} title="Weniger Hinweise?">
          <div style={{ padding: '4px 16px' }} data-testid="leiser-vorschlag">
            <p className="small">Hinweise wie „{q.lastTitle}“ hast du in 90 Tagen {q.count}-mal ausgeblendet. Diese Regel abschalten? Unter „Regeln“ kannst du stattdessen die Schwelle ändern.</p>
            <button type="button" className="chip" onClick={async () => { await app.assistant.setEnabled(q.ruleId, false); refresh(); toast('Regel abgeschaltet'); }}>Regel abschalten</button>
          </div>
        </Section>
      ))}
    </>
  );
}

const dmy = (d: string) => d.split('-').reverse().join('.');

/** Wochenrückblick: letzte 7 Tage aus allen aktiven Modulen. */
function Week() {
  const { app, tick } = useApp();
  const open = useOpenTarget();
  const r = useAsync(() => app.weeklyReview(), [tick]);
  if (!r.data) return null;
  return (
    <div data-testid="wochenrueckblick">
      <p className="small muted">{dmy(r.data.from)} bis {dmy(r.data.to)}</p>
      {r.data.sections.map((s) => (
        <Section key={s.id} title={s.title}>
          <div style={{ padding: '4px 16px 8px' }}>
            {s.lines.length === 0 && <p className="small muted">{s.empty ?? 'Nichts Neues.'}</p>}
            {s.lines.length > 0 && (
              <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 12px', margin: 0 }}>
                {s.lines.map((l, i) => [
                  <dt key={`${i}-t`}>{l.label}{l.hint && <span className="small muted" style={{ display: 'block' }}>{l.hint}</span>}</dt>,
                  <dd key={`${i}-d`} style={{ margin: 0, textAlign: 'right' }}>{l.value}</dd>,
                ])}
              </dl>
            )}
            {s.module !== 'core.assistant' && app.registry.isEnabled(s.module) && (
              <button type="button" className="chip" style={{ marginTop: 8 }} onClick={() => open(s.module)}>{app.registry.all().find((m) => m.id === s.module)?.name ?? 'Öffnen'}</button>
            )}
          </div>
        </Section>
      ))}
    </div>
  );
}

function Rules() {
  const { app, tick, refresh, toast } = useApp();
  const cat = useAsync(() => app.assistant.catalog(), [tick]);
  const groups = [...new Set((cat.data ?? []).map((c) => c.category))];
  const [draft, setDraft] = useState<Record<string, string>>({});
  return (
    <>
      {groups.map((g) => (
        <Section key={g} title={g}>
          {(cat.data ?? []).filter((c) => c.category === g).map((c) => (
            <div key={c.id} style={{ padding: '8px 16px', borderBottom: '1px solid var(--sep, #333)' }}>
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                <span style={{ flex: 1 }}><span className="small muted" style={{ display: 'block' }}>{c.moduleName}</span>{c.description}</span>
                <button type="button" className={`chip ${c.enabled ? 'on' : ''}`} aria-pressed={c.enabled} aria-label={`Regel ${c.id} aktiv`}
                  onClick={async () => { await app.assistant.setEnabled(c.id, !c.enabled); await app.refreshNotices(); refresh(); }}>{c.enabled ? 'An' : 'Aus'}</button>
              </div>
              {c.enabled && c.params.map((p) => {
                const k = `${c.id}.${p.key}`;
                return (
                  <form key={k} className="row" style={{ gap: 8, alignItems: 'center', marginTop: 6 }} onSubmit={async (e) => {
                    e.preventDefault();
                    const raw = (draft[k] ?? String(p.value)).trim();
                    try { await app.assistant.setParam(c.id, p.key, raw === '' ? null : Number(raw)); await app.refreshNotices(); refresh(); toast('Schwelle gespeichert'); setDraft((d) => { const n = { ...d }; delete n[k]; return n; }); }
                    catch (x) { toast((x as Error).message); }
                  }}>
                    <label htmlFor={k} className="small">{p.label}</label>
                    <input id={k} className="input" style={{ width: 80 }} inputMode="numeric" value={draft[k] ?? String(p.value)} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
                    <span className="small muted">{p.unit} (Standard {p.default})</span>
                    {draft[k] !== undefined && <button className="chip">Speichern</button>}
                  </form>
                );
              })}
            </div>
          ))}
        </Section>
      ))}
    </>
  );
}

function Past() {
  const { app, tick, refresh } = useApp();
  const list = useAsync(() => pastNotices(app.db, new Set(app.registry.enabledIds())), [tick]);
  const now = new Date().toISOString();
  return (
    <Section title="Zurückgestellt, ausgeblendet, erledigt">
      {(list.data ?? []).map((n) => {
        const state = n.status === 'ignoriert' ? 'ausgeblendet' : n.status === 'erledigt' ? 'erledigt' : n.snoozed_until && n.snoozed_until > now ? `zurückgestellt bis ${fmtDateTime(n.snoozed_until)}` : n.status;
        return (
          <Row key={n.id} title={n.title} sub={`${state} · ${fmtDateTime(n.updated_at)}`} chevron={false}
            right={n.status === 'ignoriert' || state.startsWith('zurück') ? <button type="button" className="chip" onClick={async () => { if (n.status === 'ignoriert') await restoreNotice(app.db, n.id); else await snoozeNotice(app.db, n.id, null); refresh(); }}>Wieder anzeigen</button> : undefined} />
        );
      })}
      {list.data && list.data.length === 0 && <Row title={<span className="muted">Noch nichts</span>} chevron={false} />}
    </Section>
  );
}
