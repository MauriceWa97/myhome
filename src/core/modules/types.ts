import type { MigrationSet } from '../db/migrations';
import type { TableSpec } from '../repo/entityStore';
import type { SqlDatabase } from '../db/types';

export type Area = 'uebersicht' | 'finanzen' | 'organisation' | 'haushalt' | 'zuhause' | 'einstellungen';

export const AREA_LABEL: Record<Area, string> = {
  uebersicht: 'Übersicht',
  finanzen: 'Finanzen',
  organisation: 'Organisation',
  haushalt: 'Haushalt',
  zuhause: 'Zuhause',
  einstellungen: 'Einstellungen',
};

export type TileSize = 'klein' | 'breit' | 'gross';

export interface TileDef {
  id: string;
  title: string;
  defaultSize: TileSize;
}

export interface NoticeDraft {
  dedupeKey: string;
  severity: 'info' | 'warnung' | 'kritisch';
  title: string;
  explanation: string; // "Warum?" – nachvollziehbare Begründung
  sourceId?: string;
  /** Datenpunkte, auf denen der Hinweis beruht (Anzeige unter „Warum?“). */
  facts?: { label: string; value: string }[];
  /** Konkreter nächster Schritt. */
  nextStep?: string;
  /** Modul, das der Hinweis öffnet (Standard: Modul der Regel). */
  actionModule?: string;
}

/** Einstellbare Schwelle einer Regel (ganzzahlig). */
export interface NoticeParam { key: string; label: string; default: number; min: number; max: number; unit?: string }

export interface NoticeContext {
  db: SqlDatabase;
  now: Date;
  facts: Record<string, unknown>; // z. B. persistentStorage, lastBackupAt
  /** Schwellen der Regel (Standard oder vom Nutzer eingestellt). */
  params: Record<string, number>;
}

export interface NoticeRule {
  id: string;
  description: string;
  /** Einstellbare Schwellen. */
  params?: NoticeParam[];
  /** Weitere Module, die aktiv sein müssen (modulübergreifende Regeln lesen deren API). */
  needs?: string[];
  evaluate(ctx: NoticeContext): Promise<NoticeDraft[]>;
}

export interface ModuleManifest {
  id: string;
  nr: number; // Nummer laut Modulkatalog
  name: string;
  area: Area;
  phase: number;
  description: string;
  /** Kernmodule lassen sich nicht deaktivieren. */
  core?: boolean;
  /** Harte Abhängigkeiten auf andere Module. */
  requires?: string[];
  migrations?: MigrationSet;
  tables?: Record<string, TableSpec>;
  tiles?: TileDef[];
  noticeRules?: NoticeRule[];
}
