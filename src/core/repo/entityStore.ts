import type { Row, SqlDatabase, SqlValue, Statement } from '../db/types';
import type { Dataspace } from '../dataspace';
import { uuidv7, nowIso } from '../ids';

export interface TableSpec {
  module: string;
  label: string; // deutscher Anzeigename, z. B. "Aufgabe"
  titleField: string;
  bodyFields?: string[];
  /** Datensätze mit gleichem Wert in dieser Spalte werden gemeinsam gelöscht/wiederhergestellt (z. B. Umbuchungen). */
  groupColumn?: string;
}

/** Registrierte Tabellen mit Standardspalten. Nur diese sind über den Store erreichbar. */
const tables = new Map<string, TableSpec>();

export function registerTable(name: string, spec: TableSpec) {
  assertIdent(name);
  tables.set(name, spec);
}
export const registeredTables = () => [...tables.entries()];

const IDENT = /^[a-z_][a-z0-9_]*$/;
function assertIdent(s: string) {
  if (!IDENT.test(s)) throw new Error(`Ungültiger Bezeichner: ${s}`);
}
function spec(table: string): TableSpec {
  const s = tables.get(table);
  if (!s) throw new Error(`Tabelle nicht registriert: ${table}`);
  return s;
}

const RESERVED = new Set(['id', 'created_at', 'updated_at', 'deleted_at', 'version', 'is_simulated']);

export class ConflictError extends Error {}

/**
 * Generischer Zugriff mit Papierkorb, Änderungshistorie, Suchindex und
 * Schutz der Datenraum-Trennung (kein is_simulated=1 im Produktivraum).
 */
export class EntityStore {
  constructor(
    private readonly db: SqlDatabase,
    readonly dataspace: Dataspace,
    private readonly actor: string = 'nutzer',
  ) {}

  private get simulatedFlag() {
    return this.dataspace === 'simulation' ? 1 : 0;
  }

  private searchStatements(table: string, id: string, fields: Record<string, SqlValue>): Statement[] {
    const s = spec(table);
    const title = String(fields[s.titleField] ?? '');
    const body = (s.bodyFields ?? []).map((f) => fields[f]).filter((v) => v != null && v !== '').join(' ');
    return [
      { sql: 'DELETE FROM search_index WHERE entity_type = ? AND entity_id = ?', params: [table, id] },
      { sql: 'INSERT INTO search_index (entity_type, entity_id, module, title, body) VALUES (?, ?, ?, ?, ?)', params: [table, id, s.module, title, body] },
    ];
  }

  private log(table: string, id: string, action: string, changes?: unknown): Statement {
    return {
      sql: 'INSERT INTO change_log (entity_type, entity_id, action, changes, at, actor) VALUES (?, ?, ?, ?, ?, ?)',
      params: [table, id, action, changes === undefined ? null : JSON.stringify(changes), nowIso(), this.actor],
    };
  }

  async create(table: string, fields: Record<string, SqlValue>, extra: Statement[] = []): Promise<string> {
    const { id, statements } = this.createStatements(table, fields);
    await this.db.batch([...statements, ...extra]);
    return id;
  }

  /** Anweisungen für eine Neuanlage, um mehrere Änderungen atomar in einem Batch auszuführen. */
  createStatements(table: string, fields: Record<string, SqlValue>): { id: string; statements: Statement[] } {
    spec(table);
    if ('is_simulated' in fields && fields.is_simulated !== this.simulatedFlag) {
      throw new Error('Simulationsdaten dürfen nicht in den Produktivraum geschrieben werden');
    }
    const id = uuidv7();
    const now = nowIso();
    const cols = Object.keys(fields).filter((c) => !RESERVED.has(c));
    cols.forEach(assertIdent);
    const all = ['id', 'created_at', 'updated_at', 'is_simulated', ...cols];
    const values: SqlValue[] = [id, now, now, this.simulatedFlag, ...cols.map((c) => fields[c] ?? null)];
    return {
      id,
      statements: [
        { sql: `INSERT INTO ${table} (${all.join(', ')}) VALUES (${all.map(() => '?').join(', ')})`, params: values },
        ...this.searchStatements(table, id, fields),
        this.log(table, id, 'erstellt', fields),
      ],
    };
  }

  /** Führt vorbereitete Anweisungen atomar aus. */
  batch(statements: Statement[]) {
    return this.db.batch(statements);
  }

  async get<T = Row>(table: string, id: string): Promise<T | undefined> {
    spec(table);
    const rows = await this.db.query<T>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    return rows[0];
  }

  async list<T = Row>(table: string, opts: { where?: string; params?: SqlValue[]; orderBy?: string; includeDeleted?: boolean } = {}): Promise<T[]> {
    spec(table);
    const conds = [opts.includeDeleted ? '1=1' : 'deleted_at IS NULL'];
    if (opts.where) conds.push(`(${opts.where})`);
    const order = opts.orderBy ? ` ORDER BY ${opts.orderBy}` : '';
    if (opts.orderBy && !/^[a-z_, ]+( (ASC|DESC))?( NULLS (FIRST|LAST))?$/i.test(opts.orderBy)) throw new Error('Ungültige Sortierung');
    return this.db.query<T>(`SELECT * FROM ${table} WHERE ${conds.join(' AND ')}${order}`, opts.params ?? []);
  }

  async update(table: string, id: string, patch: Record<string, SqlValue>, expectedVersion?: number): Promise<void> {
    const st = await this.updateStatements(table, id, patch, expectedVersion);
    if (st.length) await this.db.batch(st);
  }

  async updateStatements(table: string, id: string, patch: Record<string, SqlValue>, expectedVersion?: number): Promise<Statement[]> {
    const current = await this.get<Row>(table, id);
    if (!current) throw new Error('Datensatz nicht gefunden');
    if (expectedVersion !== undefined && current.version !== expectedVersion) {
      throw new ConflictError('Der Datensatz wurde zwischenzeitlich geändert');
    }
    const cols = Object.keys(patch).filter((c) => !RESERVED.has(c));
    cols.forEach(assertIdent);
    const changes: Record<string, { alt: SqlValue | undefined; neu: SqlValue }> = {};
    for (const c of cols) if (current[c] !== patch[c]) changes[c] = { alt: current[c], neu: patch[c] ?? null };
    if (Object.keys(changes).length === 0) return [];
    const merged = { ...current, ...patch };
    return [
      {
        sql: `UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?`,
        params: [...cols.map((c) => patch[c] ?? null), nowIso(), id, current.version as number],
      },
      ...(current.deleted_at ? [] : this.searchStatements(table, id, merged)),
      this.log(table, id, 'geändert', changes),
    ];
  }

  /** IDs aller Datensätze derselben Gruppe (groupColumn), sonst nur die eigene. */
  private async groupIds(table: string, id: string): Promise<string[]> {
    const col = spec(table).groupColumn;
    if (!col) return [id];
    assertIdent(col);
    const rows = await this.db.query<{ id: string }>(
      `SELECT b.id FROM ${table} a JOIN ${table} b ON b.${col} = a.${col} WHERE a.id = ? AND a.${col} IS NOT NULL`, [id]);
    return rows.length ? rows.map((r) => r.id) : [id];
  }

  async softDelete(table: string, id: string): Promise<void> {
    spec(table);
    const st: Statement[] = [];
    for (const gid of await this.groupIds(table, id)) {
      st.push(
        { sql: `UPDATE ${table} SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND deleted_at IS NULL`, params: [nowIso(), nowIso(), gid] },
        { sql: 'DELETE FROM search_index WHERE entity_type = ? AND entity_id = ?', params: [table, gid] },
        this.log(table, gid, 'gelöscht'),
      );
    }
    await this.db.batch(st);
  }

  async restore(table: string, id: string): Promise<void> {
    const st: Statement[] = [];
    for (const gid of await this.groupIds(table, id)) {
      const row = await this.get<Row>(table, gid);
      if (!row?.deleted_at) continue;
      st.push(
        { sql: `UPDATE ${table} SET deleted_at = NULL, updated_at = ?, version = version + 1 WHERE id = ?`, params: [nowIso(), gid] },
        ...this.searchStatements(table, gid, row),
        this.log(table, gid, 'wiederhergestellt'),
      );
    }
    if (st.length) await this.db.batch(st);
  }

  /** Endgültig löschen – nur aus dem Papierkorb. Verknüpfungen werden entfernt. */
  async purge(table: string, id: string): Promise<void> {
    const row = await this.get<Row>(table, id);
    if (!row) return;
    if (!row.deleted_at) throw new Error('Nur Einträge im Papierkorb können endgültig gelöscht werden');
    const st: Statement[] = [];
    for (const gid of await this.groupIds(table, id)) {
      const r = gid === id ? row : await this.get<Row>(table, gid);
      if (!r?.deleted_at) continue;
      st.push(
        { sql: `DELETE FROM ${table} WHERE id = ?`, params: [gid] },
        { sql: 'DELETE FROM link WHERE (from_type = ? AND from_id = ?) OR (to_type = ? AND to_id = ?)', params: [table, gid, table, gid] },
        { sql: 'DELETE FROM entity_tag WHERE entity_type = ? AND entity_id = ?', params: [table, gid] },
        this.log(table, gid, 'endgültig gelöscht'),
      );
    }
    await this.db.batch(st);
  }

  /** Alle Einträge im Papierkorb über alle registrierten Tabellen. */
  async trash(): Promise<{ table: string; label: string; id: string; title: string; deleted_at: string }[]> {
    const out: { table: string; label: string; id: string; title: string; deleted_at: string }[] = [];
    for (const [table, s] of tables) {
      const rows = await this.db.query<Row>(`SELECT id, ${s.titleField} AS title, deleted_at FROM ${table} WHERE deleted_at IS NOT NULL`);
      for (const r of rows) out.push({ table, label: s.label, id: String(r.id), title: String(r.title ?? ''), deleted_at: String(r.deleted_at) });
    }
    return out.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
  }

  /** Leert Papierkorb-Einträge, die älter als `days` Tage sind. */
  async purgeExpired(days: number, now = new Date()): Promise<number> {
    const limit = new Date(now.getTime() - days * 86_400_000).toISOString();
    let n = 0;
    for (const t of await this.trash()) {
      if (t.deleted_at < limit) {
        await this.purge(t.table, t.id);
        n++;
      }
    }
    return n;
  }

  async history(table: string, id: string) {
    return this.db.query<{ action: string; changes: string | null; at: string; actor: string }>(
      'SELECT action, changes, at, actor FROM change_log WHERE entity_type = ? AND entity_id = ? ORDER BY id',
      [table, id],
    );
  }

  async link(fromType: string, fromId: string, toType: string, toId: string, relation: string) {
    spec(fromType); spec(toType);
    await this.db.run(
      'INSERT OR IGNORE INTO link (id, from_type, from_id, to_type, to_id, relation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [uuidv7(), fromType, fromId, toType, toId, relation, nowIso()],
    );
  }

  async links(type: string, id: string) {
    return this.db.query<{ from_type: string; from_id: string; to_type: string; to_id: string; relation: string }>(
      'SELECT from_type, from_id, to_type, to_id, relation FROM link WHERE (from_type = ? AND from_id = ?) OR (to_type = ? AND to_id = ?)',
      [type, id, type, id],
    );
  }
}
