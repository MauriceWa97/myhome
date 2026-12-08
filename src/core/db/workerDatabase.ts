import type { DatabaseInfo, SqlDatabase, SqlValue, Statement } from './types';

/** Browser-Adapter: spricht per Nachrichten mit dem Datenbank-Worker. */
export class WorkerDatabase implements SqlDatabase {
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  private constructor(private readonly worker: Worker) {
    worker.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const p = this.pending.get(ev.data.id);
      if (!p) return;
      this.pending.delete(ev.data.id);
      if (ev.data.ok) p.resolve(ev.data.result);
      else p.reject(new Error(ev.data.error));
    };
  }

  static async open(filename: string): Promise<WorkerDatabase> {
    const worker = new Worker(new URL('./db.worker.ts', import.meta.url), { type: 'module' });
    const db = new WorkerDatabase(worker);
    await db.call({ op: 'open', filename });
    return db;
  }

  private call<T>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, ...msg }, transfer);
    });
  }

  query<T>(sql: string, params?: SqlValue[]) { return this.call<T[]>({ op: 'query', sql, params }); }
  run(sql: string, params?: SqlValue[]) { return this.call<void>({ op: 'run', sql, params }); }
  batch(statements: Statement[]) { return this.call<void>({ op: 'batch', statements }); }
  exportBytes() { return this.call<Uint8Array>({ op: 'export' }); }
  importBytes(bytes: Uint8Array) { return this.call<void>({ op: 'import', bytes }); }
  info() { return this.call<DatabaseInfo>({ op: 'info' }); }
  async close() {
    await this.call<void>({ op: 'close' });
    this.worker.terminate();
  }
}
