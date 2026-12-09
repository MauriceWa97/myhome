import type { SqlDatabase } from './db/types';
import type { ModuleRegistry } from './modules/registry';
import type { NoticeParam } from './modules/types';
import { uuidv7, nowIso } from './ids';

export interface NoticeRow {
  id: string;
  rule_id: string;
  severity: 'info' | 'warnung' | 'kritisch';
  title: string;
  explanation: string;
  status: string;
  source_module: string | null;
  facts: { label: string; value: string }[];
  next_step: string | null;
  action_module: string | null;
  snoozed_until: string | null;
  updated_at: string;
}

/** Einstellungen des Assistenten: abgeschaltete Regeln und eigene Schwellen. */
export interface NoticePrefs { disabled: string[]; params: Record<string, Record<string, number>> }
export const NO_PREFS: NoticePrefs = { disabled: [], params: {} };

/** Schwellen einer Regel: Standard, überschrieben durch gültige Nutzerwerte. */
export function resolveParams(defs: NoticeParam[] | undefined, own: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of defs ?? []) {
    const v = own?.[p.key];
    out[p.key] = typeof v === 'number' && Number.isInteger(v) && v >= p.min && v <= p.max ? v : p.default;
  }
  return out;
}

/**
 * Hinweis-Engine: wertet die Regeln aller aktiven Module aus (abgeschaltete Regeln nicht), legt neue Hinweise an
 * (dedupliziert) und markiert nicht mehr zutreffende als erledigt.
 */
export async function evaluateNotices(db: SqlDatabase, registry: ModuleRegistry, facts: Record<string, unknown>, now = new Date(), prefs: NoticePrefs = NO_PREFS) {
  const seen = new Set<string>();
  const disabled = new Set(prefs.disabled);
  for (const rule of registry.activeNoticeRules()) {
    if (disabled.has(rule.id)) continue;
    let drafts;
    try {
      drafts = await rule.evaluate({ db, now, facts, params: resolveParams(rule.params, prefs.params[rule.id]) });
    } catch (err) {
      console.warn('Hinweisregel fehlgeschlagen', rule.id, err);
      continue;
    }
    for (const d of drafts) {
      const key = `${rule.id}:${d.dedupeKey}`;
      seen.add(key);
      await db.run(
        `INSERT INTO notice (id, created_at, updated_at, rule_id, severity, title, explanation, source_module, source_id, status, dedupe_key, facts, next_step, action_module)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'neu', ?, ?, ?, ?)
         ON CONFLICT(dedupe_key) DO UPDATE SET severity = excluded.severity, title = excluded.title,
           explanation = excluded.explanation, facts = excluded.facts, next_step = excluded.next_step, action_module = excluded.action_module,
           updated_at = excluded.updated_at,
           status = CASE WHEN notice.status = 'erledigt' THEN 'neu' ELSE notice.status END`,
        [uuidv7(), nowIso(), nowIso(), rule.id, d.severity, d.title, d.explanation, rule.moduleId, d.sourceId ?? null, key,
          d.facts?.length ? JSON.stringify(d.facts) : null, d.nextStep ?? null, d.actionModule ?? rule.moduleId],
      );
    }
  }
  const open = await db.query<{ id: string; dedupe_key: string }>("SELECT id, dedupe_key FROM notice WHERE status IN ('neu', 'gesehen') AND deleted_at IS NULL");
  for (const n of open) {
    if (!seen.has(n.dedupe_key)) await db.run("UPDATE notice SET status = 'erledigt', updated_at = ? WHERE id = ?", [nowIso(), n.id]);
  }
}

type RawNotice = Omit<NoticeRow, 'facts'> & { facts: string | null };
const COLS = 'id, rule_id, severity, title, explanation, status, source_module, facts, next_step, action_module, snoozed_until, updated_at';
const parse = (r: RawNotice): NoticeRow => ({ ...r, facts: r.facts ? JSON.parse(r.facts) : [] });

/** Offene Hinweise (ohne zurückgestellte), wichtigste zuerst. */
export async function openNotices(db: SqlDatabase, activeModules: Set<string>, now = new Date()): Promise<NoticeRow[]> {
  const rows = await db.query<RawNotice>(
    `SELECT ${COLS} FROM notice WHERE status IN ('neu', 'gesehen') AND deleted_at IS NULL AND (snoozed_until IS NULL OR snoozed_until <= ?)
     ORDER BY CASE severity WHEN 'kritisch' THEN 0 WHEN 'warnung' THEN 1 ELSE 2 END, created_at`,
    [now.toISOString()],
  );
  return rows.map(parse).filter((r) => !r.source_module || activeModules.has(r.source_module));
}

/** Zurückgestellte, ausgeblendete und erledigte Hinweise (neueste zuerst). */
export async function pastNotices(db: SqlDatabase, activeModules: Set<string>, now = new Date(), limit = 50): Promise<NoticeRow[]> {
  const rows = await db.query<RawNotice>(
    `SELECT ${COLS} FROM notice WHERE deleted_at IS NULL AND (status IN ('erledigt', 'ignoriert') OR (status IN ('neu', 'gesehen') AND snoozed_until > ?))
     ORDER BY updated_at DESC LIMIT ?`,
    [now.toISOString(), limit],
  );
  return rows.map(parse).filter((r) => !r.source_module || activeModules.has(r.source_module));
}

export async function dismissNotice(db: SqlDatabase, id: string) {
  await db.run("UPDATE notice SET status = 'ignoriert', updated_at = ? WHERE id = ?", [nowIso(), id]);
}
/** Hinweis bis zu einem Zeitpunkt zurückstellen; null holt ihn sofort zurück. */
export async function snoozeNotice(db: SqlDatabase, id: string, until: Date | null) {
  await db.run('UPDATE notice SET snoozed_until = ?, status = ?, updated_at = ? WHERE id = ?', [until ? until.toISOString() : null, 'gesehen', nowIso(), id]);
}
/** Ausgeblendeten Hinweis wieder anzeigen. */
export async function restoreNotice(db: SqlDatabase, id: string) {
  await db.run("UPDATE notice SET status = 'gesehen', snoozed_until = NULL, updated_at = ? WHERE id = ? AND status = 'ignoriert'", [nowIso(), id]);
}
