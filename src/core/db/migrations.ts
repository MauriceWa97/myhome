import type { SqlDatabase } from './types';

export interface Migration {
  version: number; // fortlaufend ab 1, je Modul
  name: string;
  sql: string; // mehrere Anweisungen, durch ";" getrennt
}

export interface MigrationSet {
  module: string;
  migrations: Migration[];
}

export interface MigrationResult {
  applied: { module: string; version: number; name: string }[];
}

const BOOTSTRAP = `CREATE TABLE IF NOT EXISTS schema_migration (
  module TEXT NOT NULL,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  PRIMARY KEY (module, version)
)`;

/** Zerlegt ein SQL-Skript in einzelne Anweisungen (einfacher Parser, ohne Trigger-Körper mit ';'). */
export function splitSql(script: string): string[] {
  const out: string[] = [];
  let current = '';
  let inString = false;
  let depth = 0; // BEGIN … END bei Triggern
  const tokens = script.split(/(\s+|'|;)/);
  for (const t of tokens) {
    if (t === "'") inString = !inString;
    if (!inString && /^begin$/i.test(t)) depth++;
    if (!inString && /^end$/i.test(t) && depth > 0) depth--;
    if (t === ';' && !inString && depth === 0) {
      if (current.trim()) out.push(current.trim());
      current = '';
    } else current += t;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/**
 * Führt ausstehende Migrationen aus. Jede Migration läuft atomar zusammen mit ihrem
 * Eintrag in schema_migration. Vorher wird – falls es Ausstehendes gibt und bereits
 * Daten existieren – beforeMigrate() aufgerufen (Sicherungskopie).
 */
export async function migrate(
  db: SqlDatabase,
  sets: MigrationSet[],
  beforeMigrate?: () => Promise<void>,
): Promise<MigrationResult> {
  await db.run(BOOTSTRAP);
  const rows = await db.query<{ module: string; version: number }>('SELECT module, version FROM schema_migration');
  const done = new Set(rows.map((r) => `${r.module}@${r.version}`));
  const pending = sets.flatMap((s) => {
    const sorted = [...s.migrations].sort((a, b) => a.version - b.version);
    sorted.forEach((m, i) => {
      if (m.version !== i + 1) throw new Error(`Migrationen von ${s.module} sind nicht lückenlos nummeriert`);
    });
    return sorted.filter((m) => !done.has(`${s.module}@${m.version}`)).map((m) => ({ module: s.module, m }));
  });
  if (pending.length === 0) return { applied: [] };
  if (rows.length > 0 && beforeMigrate) await beforeMigrate();
  const applied: MigrationResult['applied'] = [];
  for (const { module, m } of pending) {
    await db.batch([
      ...splitSql(m.sql).map((sql) => ({ sql })),
      {
        sql: 'INSERT INTO schema_migration (module, version, name, applied_at) VALUES (?, ?, ?, ?)',
        params: [module, m.version, m.name, new Date().toISOString()],
      },
    ]);
    applied.push({ module, version: m.version, name: m.name });
  }
  return { applied };
}

export async function schemaVersions(db: SqlDatabase): Promise<Record<string, number>> {
  const rows = await db.query<{ module: string; v: number }>(
    'SELECT module, MAX(version) AS v FROM schema_migration GROUP BY module',
  );
  return Object.fromEntries(rows.map((r) => [r.module, r.v]));
}
