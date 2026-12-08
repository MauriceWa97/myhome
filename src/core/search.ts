import type { SqlDatabase } from './db/types';

export interface SearchHit {
  entity_type: string;
  entity_id: string;
  module: string;
  title: string;
  snippet: string;
}

/** Wandelt Nutzereingabe in eine sichere FTS5-Präfixsuche um. */
export function toFtsQuery(input: string): string | null {
  const words = input
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0)
    .slice(0, 8);
  if (words.length === 0) return null;
  return words.map((w) => `"${w.replace(/"/g, '')}"*`).join(' ');
}

export async function search(db: SqlDatabase, input: string, activeModules?: Set<string>, limit = 30): Promise<SearchHit[]> {
  const q = toFtsQuery(input);
  if (!q) return [];
  const rows = await db.query<SearchHit>(
    `SELECT entity_type, entity_id, module, title, snippet(search_index, 4, '[', ']', '…', 8) AS snippet
     FROM search_index WHERE search_index MATCH ? ORDER BY rank LIMIT ?`,
    [q, limit],
  );
  return activeModules ? rows.filter((r) => activeModules.has(r.module)) : rows;
}
