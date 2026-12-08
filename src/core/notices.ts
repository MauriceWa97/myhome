import type { SqlDatabase } from './db/types';
import type { ModuleRegistry } from './modules/registry';
import { uuidv7, nowIso } from './ids';

export interface NoticeRow {
  id: string;
  rule_id: string;
  severity: 'info' | 'warnung' | 'kritisch';
  title: string;
  explanation: string;
  status: string;
  source_module: string | null;
}

/**
 * Hinweis-Engine: wertet die Regeln aller aktiven Module aus, legt neue Hinweise an
 * (dedupliziert) und markiert nicht mehr zutreffende als erledigt.
 */
export async function evaluateNotices(db: SqlDatabase, registry: ModuleRegistry, facts: Record<string, unknown>, now = new Date()) {
  const seen = new Set<string>();
  for (const rule of registry.activeNoticeRules()) {
    let drafts;
    try {
      drafts = await rule.evaluate({ db, now, facts });
    } catch (err) {
      console.warn('Hinweisregel fehlgeschlagen', rule.id, err);
      continue;
    }
    for (const d of drafts) {
      const key = `${rule.id}:${d.dedupeKey}`;
      seen.add(key);
      await db.run(
        `INSERT INTO notice (id, created_at, updated_at, rule_id, severity, title, explanation, source_module, source_id, status, dedupe_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'neu', ?)
         ON CONFLICT(dedupe_key) DO UPDATE SET severity = excluded.severity, title = excluded.title,
           explanation = excluded.explanation, updated_at = excluded.updated_at,
           status = CASE WHEN notice.status = 'erledigt' THEN 'neu' ELSE notice.status END`,
        [uuidv7(), nowIso(), nowIso(), rule.id, d.severity, d.title, d.explanation, rule.moduleId, d.sourceId ?? null, key],
      );
    }
  }
  const open = await db.query<{ id: string; dedupe_key: string }>("SELECT id, dedupe_key FROM notice WHERE status IN ('neu', 'gesehen') AND deleted_at IS NULL");
  for (const n of open) {
    if (!seen.has(n.dedupe_key)) await db.run("UPDATE notice SET status = 'erledigt', updated_at = ? WHERE id = ?", [nowIso(), n.id]);
  }
}

export async function openNotices(db: SqlDatabase, activeModules: Set<string>): Promise<NoticeRow[]> {
  const rows = await db.query<NoticeRow>(
    "SELECT id, rule_id, severity, title, explanation, status, source_module FROM notice WHERE status IN ('neu', 'gesehen') AND deleted_at IS NULL ORDER BY CASE severity WHEN 'kritisch' THEN 0 WHEN 'warnung' THEN 1 ELSE 2 END, created_at",
  );
  return rows.filter((r) => !r.source_module || activeModules.has(r.source_module));
}

export async function dismissNotice(db: SqlDatabase, id: string) {
  await db.run("UPDATE notice SET status = 'ignoriert', updated_at = ? WHERE id = ?", [nowIso(), id]);
}
