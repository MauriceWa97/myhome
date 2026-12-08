import { useState } from 'react';
import { useApp } from '../../AppContext';
import { Row, Section, Sheet, TopBar, useAsync } from '../../components/common';
import { Icon } from '../../components/Icon';
import { DIRECTION_LABEL, FIELD_LABEL, OP_LABEL, type CategoryRule, type RuleDirection, type RuleField, type RuleOp } from '../../../modules/finance/categorize';
import type { CategoryRow } from '../../../modules/finance/ledger';

/** Kategorien und Buchungsregeln verwalten. */
export function CategoriesView({ onBack }: { onBack: () => void }) {
  const { app, tick, refresh, toast } = useApp();
  const cats = useAsync(() => app.ledger.categories(), [tick]);
  const rules = useAsync(() => app.ledger.rules(), [tick]);
  const [catSheet, setCatSheet] = useState<{ cat?: CategoryRow; kind: 'ausgabe' | 'einnahme' } | null>(null);
  const [ruleSheet, setRuleSheet] = useState<{ rule?: CategoryRule } | null>(null);
  const names = new Map((cats.data ?? []).map((c) => [c.id, c.name]));

  return (
    <>
      <TopBar title="Kategorien & Regeln" large={false} onBack={onBack} backLabel="Haushaltsbuch" />
      <Section title="Regeln" footer="Regeln ordnen neue Buchungen automatisch einer Kategorie zu. Manuell gewählte Kategorien werden nie überschrieben. Bei mehreren passenden Regeln gewinnt die kleinere Priorität, dann die spezifischere Regel.">
        {(rules.data ?? []).length === 0 && <div className="row muted">Noch keine Regeln. Tipp: beim Erfassen einer Buchung „Künftig automatisch so zuordnen“ wählen.</div>}
        {(rules.data ?? []).map((r) => (
          <Row key={r.id} title={`„${r.value}“ → ${names.get(r.categoryId) ?? 'gelöschte Kategorie'}`}
            sub={`${FIELD_LABEL[r.field]} ${OP_LABEL[r.op]} · ${DIRECTION_LABEL[r.direction]} · Priorität ${r.priority}${r.enabled ? '' : ' · ausgeschaltet'}`}
            onClick={() => setRuleSheet({ rule: r })} />
        ))}
        <Row icon="plus" color="var(--c-finanzen)" title="Regel hinzufügen" onClick={() => setRuleSheet({})} />
      </Section>
      <button className="btn secondary" onClick={async () => { const n = await app.ledger.applyRules(); refresh(); toast(n ? `${n} Buchung${n > 1 ? 'en' : ''} neu zugeordnet` : 'Keine Änderungen'); }}>
        Regeln auf vorhandene Buchungen anwenden
      </button>
      {(['ausgabe', 'einnahme'] as const).map((kind) => (
        <Section key={kind} title={kind === 'ausgabe' ? 'Ausgaben-Kategorien' : 'Einnahmen-Kategorien'}>
          {(cats.data ?? []).filter((c) => c.kind === kind).map((c) => (
            <Row key={c.id} title={c.name} right={c.is_tax_relevant ? <span className="badge">steuerlich</span> : undefined} onClick={() => setCatSheet({ cat: c, kind })} />
          ))}
          <Row icon="plus" color="var(--c-finanzen)" title="Kategorie hinzufügen" onClick={() => setCatSheet({ kind })} />
        </Section>
      ))}
      {catSheet && <CategorySheet {...catSheet} onClose={() => setCatSheet(null)} />}
      {ruleSheet && <RuleSheet rule={ruleSheet.rule} categories={cats.data ?? []} onClose={() => setRuleSheet(null)} />}
    </>
  );
}

function CategorySheet({ cat, kind, onClose }: { cat?: CategoryRow; kind: 'ausgabe' | 'einnahme'; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [name, setName] = useState(cat?.name ?? '');
  const [tax, setTax] = useState(!!cat?.is_tax_relevant);
  const [err, setErr] = useState('');
  async function save() {
    try {
      if (cat) await app.ledger.updateCategory(cat.id, { name, isTaxRelevant: tax }, cat.version);
      else await app.ledger.createCategory({ name, kind, isTaxRelevant: tax });
      refresh();
      onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={cat ? 'Kategorie bearbeiten' : 'Neue Kategorie'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="cn">Name</label><input id="cn" className="input" autoFocus={!cat} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <label className="row" style={{ padding: '8px 0' }}>
          <input type="checkbox" className="toggle" checked={tax} onChange={(e) => setTax(e.target.checked)} />
          <span className="grow">Steuerlich relevant</span>
        </label>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!name.trim()}>Speichern</button>
      </form>
      {cat && <button className="btn danger" onClick={async () => { await app.ledger.deleteCategory(cat.id); refresh(); toast('Kategorie in den Papierkorb verschoben'); onClose(); }}><Icon name="trash" size={18} /> Löschen</button>}
    </Sheet>
  );
}

function RuleSheet({ rule, categories, onClose }: { rule?: CategoryRule; categories: CategoryRow[]; onClose: () => void }) {
  const { app, refresh, toast } = useApp();
  const [field, setField] = useState<RuleField>(rule?.field ?? 'gegenpartei');
  const [op, setOp] = useState<RuleOp>(rule?.op ?? 'enthaelt');
  const [value, setValue] = useState(rule?.value ?? '');
  const [direction, setDirection] = useState<RuleDirection>(rule?.direction ?? 'ausgabe');
  const [categoryId, setCategoryId] = useState(rule?.categoryId ?? '');
  const [priority, setPriority] = useState(String(rule?.priority ?? 100));
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [err, setErr] = useState('');
  const visible = categories.filter((c) => direction === 'alle' || c.kind === direction);
  const cat = categoryId || visible[0]?.id || '';

  async function save() {
    const def = { field, op, value: value.trim(), direction, categoryId: cat, priority: Number.parseInt(priority, 10) };
    try {
      if (rule) await app.ledger.updateRule(rule.id, def, enabled);
      else await app.ledger.createRule(def);
      refresh();
      toast('Regel gespeichert. Gilt für neue Buchungen; vorhandene über „Regeln anwenden“.');
      onClose();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Sheet label={rule ? 'Regel bearbeiten' : 'Neue Regel'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="rf">Feld</label>
          <select id="rf" className="input" value={field} onChange={(e) => setField(e.target.value as RuleField)}>{Object.entries(FIELD_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field"><label htmlFor="ro">Bedingung</label>
          <select id="ro" className="input" value={op} onChange={(e) => setOp(e.target.value as RuleOp)}>{Object.entries(OP_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field"><label htmlFor="rv">Suchtext</label><input id="rv" className="input" value={value} onChange={(e) => setValue(e.target.value)} placeholder="z. B. REWE" /></div>
        <div className="field"><label htmlFor="rd">Gilt für</label>
          <select id="rd" className="input" value={direction} onChange={(e) => { setDirection(e.target.value as RuleDirection); setCategoryId(''); }}>{Object.entries(DIRECTION_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field"><label htmlFor="rc">Kategorie</label>
          <select id="rc" className="input" value={cat} onChange={(e) => setCategoryId(e.target.value)}>{visible.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div className="field"><label htmlFor="rp">Priorität (kleiner = wichtiger)</label><input id="rp" className="input" inputMode="numeric" value={priority} onChange={(e) => setPriority(e.target.value)} /></div>
        {rule && (
          <label className="row" style={{ padding: '8px 0' }}>
            <input type="checkbox" className="toggle" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span className="grow">Regel aktiv</span>
          </label>
        )}
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn" disabled={!value.trim() || !cat}>Speichern</button>
      </form>
      {rule && <button className="btn danger" onClick={async () => { await app.ledger.deleteRule(rule.id); refresh(); onClose(); }}><Icon name="trash" size={18} /> Löschen</button>}
    </Sheet>
  );
}
