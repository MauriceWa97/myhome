import type { ModuleManifest, NoticeRule, TileDef } from './types';
import { registerTable } from '../repo/entityStore';
import type { MigrationSet } from '../db/migrations';

export class ModuleRegistry {
  private readonly modules = new Map<string, ModuleManifest>();
  private enabled = new Set<string>();

  constructor(manifests: ModuleManifest[]) {
    for (const m of manifests) {
      if (this.modules.has(m.id)) throw new Error(`Modul doppelt registriert: ${m.id}`);
      this.modules.set(m.id, m);
    }
    for (const m of manifests) {
      for (const r of m.requires ?? []) if (!this.modules.has(r)) throw new Error(`${m.id} benötigt unbekanntes Modul ${r}`);
    }
    this.assertAcyclic();
    for (const m of manifests) for (const [name, spec] of Object.entries(m.tables ?? {})) registerTable(name, spec);
    this.enabled = new Set(manifests.map((m) => m.id));
  }

  private assertAcyclic() {
    const state = new Map<string, 1 | 2>();
    const visit = (id: string, path: string[]) => {
      if (state.get(id) === 2) return;
      if (state.get(id) === 1) throw new Error(`Zyklische Modulabhängigkeit: ${[...path, id].join(' → ')}`);
      state.set(id, 1);
      for (const r of this.modules.get(id)!.requires ?? []) visit(r, [...path, id]);
      state.set(id, 2);
    };
    for (const id of this.modules.keys()) visit(id, []);
  }

  all(): ModuleManifest[] {
    return [...this.modules.values()].sort((a, b) => a.nr - b.nr);
  }

  get(id: string) {
    return this.modules.get(id);
  }

  /** Übernimmt gespeicherte Aktivierung; Kernmodule bleiben immer aktiv. */
  applyEnabled(ids: string[] | null) {
    const set = new Set(ids ?? this.all().map((m) => m.id));
    for (const m of this.all()) if (m.core) set.add(m.id);
    // Abhängigkeiten aktivierter Module müssen aktiv sein
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of [...set]) for (const r of this.modules.get(id)?.requires ?? []) if (!set.has(r)) { set.add(r); changed = true; }
    }
    this.enabled = set;
  }

  isEnabled(id: string) {
    return this.enabled.has(id);
  }

  enabledIds() {
    return [...this.enabled];
  }

  /** Prüft, ob ein Modul deaktiviert werden darf. Liefert Grund, falls nicht. */
  canDisable(id: string): string | null {
    const m = this.modules.get(id);
    if (!m) return 'Unbekanntes Modul';
    if (m.core) return 'Kernmodul – immer aktiv';
    const dependents = this.all().filter((x) => this.enabled.has(x.id) && x.requires?.includes(id));
    if (dependents.length) return `Wird benötigt von: ${dependents.map((d) => d.name).join(', ')}`;
    return null;
  }

  setEnabled(id: string, on: boolean) {
    if (on) {
      this.applyEnabled([...this.enabled, id]);
    } else {
      const reason = this.canDisable(id);
      if (reason) throw new Error(reason);
      this.enabled.delete(id);
    }
  }

  /** Migrationen aller Module (auch deaktivierter: Daten bleiben erhalten). */
  migrationSets(): MigrationSet[] {
    return this.all().flatMap((m) => (m.migrations ? [m.migrations] : []));
  }

  activeTiles(): (TileDef & { moduleId: string })[] {
    return this.all().filter((m) => this.isEnabled(m.id)).flatMap((m) => (m.tiles ?? []).map((t) => ({ ...t, moduleId: m.id })));
  }

  activeNoticeRules(): (NoticeRule & { moduleId: string })[] {
    return this.all().filter((m) => this.isEnabled(m.id)).flatMap((m) => (m.noticeRules ?? []).filter((r) => (r.needs ?? []).every((n) => this.isEnabled(n))).map((r) => ({ ...r, moduleId: m.id })));
  }
}
