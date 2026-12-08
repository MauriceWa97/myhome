import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { openMemoryEngine } from '../src/core/db/sqliteEngine';
import { EngineDatabase } from '../src/core/db/memoryDatabase';
import { migrate } from '../src/core/db/migrations';
import { ModuleRegistry } from '../src/core/modules/registry';
import { MODULES } from '../src/modules/catalog';
import type { Argon2Params } from '../src/core/crypto/kdf';

let sqlite3: Awaited<ReturnType<typeof sqlite3InitModule>> | undefined;

export async function memoryDb() {
  sqlite3 ??= await sqlite3InitModule();
  return new EngineDatabase(openMemoryEngine(sqlite3));
}

export const registry = new ModuleRegistry(MODULES);

export async function migratedDb() {
  const db = await memoryDb();
  await migrate(db, registry.migrationSets());
  return db;
}

/** Schnelle Argon2-Parameter nur für Tests. */
export const FAST_ARGON2: Argon2Params = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 };
