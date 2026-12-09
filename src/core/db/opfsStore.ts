/// <reference lib="webworker" />
import type { BlobStore } from './encryptedFile';

interface SyncHandle {
  getSize(): number;
  read(buf: Uint8Array, opts?: { at: number }): number;
  write(buf: Uint8Array, opts?: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
}
type FileHandleWithSync = FileSystemFileHandle & { createSyncAccessHandle(): Promise<SyncHandle> };

/**
 * Dateiablage im privaten Dateisystem (OPFS), nur im Worker nutzbar.
 * Schreibt über synchrone Zugriffshandles mit flush(), damit der Stand nach
 * der Rückmeldung an die Oberfläche tatsächlich gespeichert ist.
 */
export class OpfsBlobStore implements BlobStore {
  private constructor(private readonly root: FileSystemDirectoryHandle) {}

  static async open(dirName = 'myhome'): Promise<OpfsBlobStore> {
    const base = await navigator.storage.getDirectory();
    return new OpfsBlobStore(await base.getDirectoryHandle(dirName, { create: true }));
  }

  private async resolve(name: string, create: boolean): Promise<{ dir: FileSystemDirectoryHandle; file: string } | null> {
    const parts = name.split('/').filter(Boolean);
    const file = parts.pop();
    if (!file) throw new Error('Ungültiger Dateiname');
    let dir = this.root;
    try {
      for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
    } catch {
      return null;
    }
    return { dir, file };
  }

  async read(name: string): Promise<Uint8Array | null> {
    const r = await this.resolve(name, false);
    if (!r) return null;
    let fh: FileHandleWithSync;
    try {
      fh = (await r.dir.getFileHandle(r.file)) as FileHandleWithSync;
    } catch {
      return null;
    }
    const h = await fh.createSyncAccessHandle();
    try {
      const buf = new Uint8Array(h.getSize());
      h.read(buf, { at: 0 });
      return buf;
    } finally {
      h.close();
    }
  }

  async write(name: string, bytes: Uint8Array): Promise<void> {
    const r = (await this.resolve(name, true))!;
    const fh = (await r.dir.getFileHandle(r.file, { create: true })) as FileHandleWithSync;
    const h = await fh.createSyncAccessHandle();
    try {
      h.truncate(0);
      let off = 0;
      while (off < bytes.length) off += h.write(bytes.subarray(off), { at: off });
      h.flush();
    } finally {
      h.close();
    }
  }

  async list(dirName: string): Promise<string[]> {
    let dir = this.root;
    try {
      for (const p of dirName.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(p);
    } catch {
      return [];
    }
    const out: string[] = [];
    for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'file') out.push(name);
    return out;
  }

  async remove(name: string): Promise<void> {
    const r = await this.resolve(name, false);
    if (!r) return;
    try {
      await r.dir.removeEntry(r.file);
    } catch {
      /* nicht vorhanden */
    }
  }
}

/** Entfernt ein Verzeichnis im OPFS-Wurzelverzeichnis vollständig (Altbestand). */
export async function removeOpfsEntry(name: string): Promise<boolean> {
  const base = await navigator.storage.getDirectory();
  try {
    await base.removeEntry(name, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

export async function opfsEntryExists(name: string): Promise<boolean> {
  const base = await navigator.storage.getDirectory();
  try {
    await base.getDirectoryHandle(name);
    return true;
  } catch {
    return false;
  }
}
