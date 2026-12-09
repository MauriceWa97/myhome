import type { DatabaseInfo, SqlDatabase, SqlValue, Statement } from './types';
import type { BlobStore } from './encryptedFile';

/** Nachrichtenkanal zum Datenbank-Worker. */
class WorkerClient {
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  readonly worker = new Worker(new URL('./db.worker.ts', import.meta.url), { type: 'module' });

  constructor() {
    this.worker.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const p = this.pending.get(ev.data.id);
      if (!p) return;
      this.pending.delete(ev.data.id);
      if (ev.data.ok) p.resolve(ev.data.result);
      else p.reject(new Error(ev.data.error));
    };
  }

  call<T>(msg: Record<string, unknown>): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, ...msg });
    });
  }

  terminate() {
    this.worker.terminate();
  }
}

/** Browser-Adapter: verschlüsselt gespeicherte Datenbank eines Datenraums. */
export class WorkerDatabase implements SqlDatabase {
  private constructor(private readonly client: WorkerClient) {}

  /** Öffnet (bzw. legt an) die verschlüsselte Datenbank. Der Schlüssel verlässt den Worker nicht. */
  static async open(dataspace: string, key: CryptoKey): Promise<WorkerDatabase> {
    const client = new WorkerClient();
    try {
      await client.call({ op: 'open', dataspace, key });
    } catch (e) {
      client.terminate();
      throw e;
    }
    return new WorkerDatabase(client);
  }

  query<T>(sql: string, params?: SqlValue[]) { return this.client.call<T[]>({ op: 'query', sql, params }); }
  run(sql: string, params?: SqlValue[]) { return this.client.call<void>({ op: 'run', sql, params }); }
  batch(statements: Statement[]) { return this.client.call<void>({ op: 'batch', statements }); }
  exportBytes() { return this.client.call<Uint8Array>({ op: 'export' }); }
  importBytes(bytes: Uint8Array) { return this.client.call<void>({ op: 'import', bytes }); }
  info() { return this.client.call<DatabaseInfo>({ op: 'info' }); }
  /** Verschlüsselte lokale Sicherungskopie; gibt den Dateinamen zurück. */
  snapshot(name: string) { return this.client.call<string>({ op: 'snapshot', name }); }
  /** Speichert die Datenbank ab sofort mit einem neuen Schlüssel. */
  rekey(key: CryptoKey) { return this.client.call<void>({ op: 'rekey', key }); }
  async close() {
    try {
      await this.client.call<void>({ op: 'close' });
    } finally {
      this.client.terminate();
    }
  }
}

export interface LegacyData {
  files: Partial<Record<'produktiv' | 'simulation', Uint8Array>>;
  keyring: { kind: string; label: string; data: string }[];
}

/** Zugriff auf Schlüsselbund-Datei und Altbestand (vor dem Entsperren, ohne Datenbank). */
export class VaultFiles {
  private client = new WorkerClient();
  readText(name: string) { return this.client.call<string | null>({ op: 'textRead', name }); }
  writeText(name: string, text: string) { return this.client.call<void>({ op: 'textWrite', name, text }); }
  /** Liest unverschlüsselte Datenbanken aus Version 0.1 (null, wenn keine vorhanden). */
  legacyRead() { return this.client.call<LegacyData | null>({ op: 'legacyRead' }); }
  /** Löscht unverschlüsselte Altdateien und Sicherungskopien aus Version 0.1. */
  legacyRemove() { return this.client.call<boolean>({ op: 'legacyRemove' }); }
  /** Verschlüsselte Dokumentdateien (Inhalt wird vorher im Hauptthread verschlüsselt). */
  readonly blobs: BlobStore & { list(dir: string): Promise<string[]> } = {
    read: (name) => this.client.call<Uint8Array | null>({ op: 'blobRead', name }),
    write: (name, bytes) => this.client.call<void>({ op: 'blobWrite', name, bytes }),
    remove: (name) => this.client.call<void>({ op: 'blobRemove', name }),
    list: (name) => this.client.call<string[]>({ op: 'blobList', name }),
  };
}
