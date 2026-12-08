/**
 * Automatische Kategorisierung (Modul 02, ANFORDERUNGEN F-02).
 * Reine Funktionen ohne Datenbankzugriff, damit sie vollständig testbar sind.
 * Jede Zuordnung liefert eine verständliche Begründung („Warum?“).
 */

export type RuleField = 'gegenpartei' | 'zweck' | 'beide';
export type RuleOp = 'enthaelt' | 'beginnt' | 'gleich';
export type RuleDirection = 'alle' | 'ausgabe' | 'einnahme';

export interface CategoryRuleDef {
  field: RuleField;
  op: RuleOp;
  value: string;
  direction: RuleDirection;
  categoryId: string;
  /** Kleinere Zahl = höhere Priorität. */
  priority: number;
}

export interface CategoryRule extends CategoryRuleDef {
  id: string;
  enabled: boolean;
}

export interface TxInput {
  counterparty: string | null;
  purpose: string | null;
  amountMinor: number;
}

export interface CategoryMatch {
  categoryId: string;
  ruleId: string;
  reason: string;
}

export const FIELD_LABEL: Record<RuleField, string> = { gegenpartei: 'Empfänger/Auftraggeber', zweck: 'Verwendungszweck', beide: 'Empfänger oder Zweck' };
export const OP_LABEL: Record<RuleOp, string> = { enthaelt: 'enthält', beginnt: 'beginnt mit', gleich: 'ist gleich' };
export const DIRECTION_LABEL: Record<RuleDirection, string> = { alle: 'alle Buchungen', ausgabe: 'nur Ausgaben', einnahme: 'nur Einnahmen' };

/** Vergleichsform: klein, ohne Akzente, Mehrfach-Leerzeichen zusammengefasst; ß → ss. */
export function normalize(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchText(text: string, op: RuleOp, value: string): boolean {
  if (!value) return false;
  switch (op) {
    case 'enthaelt': return text.includes(value);
    case 'beginnt': return text.startsWith(value);
    case 'gleich': return text === value;
  }
}

export function ruleMatches(rule: CategoryRuleDef, tx: TxInput): boolean {
  if (rule.direction === 'ausgabe' && tx.amountMinor >= 0) return false;
  if (rule.direction === 'einnahme' && tx.amountMinor <= 0) return false;
  const value = normalize(rule.value);
  const cp = normalize(tx.counterparty);
  const pu = normalize(tx.purpose);
  if (rule.field === 'gegenpartei') return matchText(cp, rule.op, value);
  if (rule.field === 'zweck') return matchText(pu, rule.op, value);
  return matchText(cp, rule.op, value) || matchText(pu, rule.op, value);
}

export function describeRule(rule: CategoryRuleDef, categoryName?: string): string {
  const dir = rule.direction === 'alle' ? '' : ` (${DIRECTION_LABEL[rule.direction]})`;
  return `${FIELD_LABEL[rule.field]} ${OP_LABEL[rule.op]} „${rule.value}“${dir}${categoryName ? ` → ${categoryName}` : ''}`;
}

/**
 * Wählt die passende Regel: aktive Regeln nach Priorität, bei Gleichstand die
 * spezifischere (mit Richtung vor „alle“, dann längerer Suchtext), dann „gleich“ vor „beginnt“ vor „enthält“.
 */
export function categorize(tx: TxInput, rules: readonly CategoryRule[], categoryNames: ReadonlyMap<string, string>): CategoryMatch | null {
  const opRank: Record<RuleOp, number> = { gleich: 0, beginnt: 1, enthaelt: 2 };
  const candidates = rules
    .filter((r) => r.enabled && categoryNames.has(r.categoryId) && ruleMatches(r, tx))
    .sort((a, b) => a.priority - b.priority || Number(a.direction === 'alle') - Number(b.direction === 'alle') || normalize(b.value).length - normalize(a.value).length || opRank[a.op] - opRank[b.op] || a.id.localeCompare(b.id));
  const best = candidates[0];
  if (!best) return null;
  const name = categoryNames.get(best.categoryId)!;
  const others = candidates.length - 1;
  return {
    categoryId: best.categoryId,
    ruleId: best.id,
    reason: `Regel: ${describeRule(best, name)}${others > 0 ? `. ${others} weitere Regel${others > 1 ? 'n' : ''} passte${others > 1 ? 'n' : ''}, diese hat Vorrang.` : ''}`,
  };
}

/** Prüft eine Regel vor dem Speichern. */
export function validateRule(def: CategoryRuleDef): string | null {
  if (!normalize(def.value)) return 'Suchtext fehlt';
  if (normalize(def.value).length < 2) return 'Suchtext ist zu kurz (mindestens 2 Zeichen)';
  if (!(def.field in FIELD_LABEL) || !(def.op in OP_LABEL) || !(def.direction in DIRECTION_LABEL)) return 'Ungültige Regel';
  if (!def.categoryId) return 'Kategorie fehlt';
  if (!Number.isInteger(def.priority)) return 'Priorität muss eine ganze Zahl sein';
  return null;
}

/** Standardkategorien für einen neuen Datenraum (änderbar, löschbar). */
export const DEFAULT_CATEGORIES: { name: string; kind: 'ausgabe' | 'einnahme'; tax?: boolean }[] = [
  { name: 'Lebensmittel', kind: 'ausgabe' },
  { name: 'Drogerie & Haushalt', kind: 'ausgabe' },
  { name: 'Miete & Nebenkosten', kind: 'ausgabe' },
  { name: 'Strom & Energie', kind: 'ausgabe' },
  { name: 'Internet & Telefon', kind: 'ausgabe' },
  { name: 'Versicherungen', kind: 'ausgabe' },
  { name: 'Mobilität', kind: 'ausgabe' },
  { name: 'Restaurant & Lieferdienst', kind: 'ausgabe' },
  { name: 'Freizeit & Hobby', kind: 'ausgabe' },
  { name: 'Abos & Streaming', kind: 'ausgabe' },
  { name: 'Kleidung', kind: 'ausgabe' },
  { name: 'Gesundheit', kind: 'ausgabe' },
  { name: 'Wohnung & Einrichtung', kind: 'ausgabe' },
  { name: 'Geschenke & Spenden', kind: 'ausgabe', tax: false },
  { name: 'Arbeitsmittel', kind: 'ausgabe', tax: true },
  { name: 'Gebühren & Zinsen', kind: 'ausgabe' },
  { name: 'Sonstige Ausgaben', kind: 'ausgabe' },
  { name: 'Gehalt', kind: 'einnahme' },
  { name: 'Erstattungen', kind: 'einnahme' },
  { name: 'Zinsen & Dividenden', kind: 'einnahme', tax: true },
  { name: 'Sonstige Einnahmen', kind: 'einnahme' },
];
