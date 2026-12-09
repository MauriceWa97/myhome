import type { ModuleRegistry } from './modules/registry';
import type { NoticeParam } from './modules/types';
import type { Settings } from './settings';
import { NO_PREFS, resolveParams, type NoticePrefs } from './notices';

export class AssistantError extends Error {}

const KEY = 'assistant.prefs';
const AREA_LABEL: Record<string, string> = { uebersicht: 'System', finanzen: 'Finanzen', organisation: 'Organisation', haushalt: 'Haushalt', zuhause: 'Wohnung & Energie' };

export interface CatalogEntry {
  id: string; description: string; moduleId: string; moduleName: string; category: string; enabled: boolean;
  params: (NoticeParam & { value: number })[];
}

/** Assistent (Modul 29): Regelkatalog, Regeln an/aus, eigene Schwellen. Einstellungen je Datenraum. */
export class Assistant {
  constructor(private readonly settings: Settings, private readonly registry: ModuleRegistry) {}

  async prefs(): Promise<NoticePrefs> {
    const p = await this.settings.get<NoticePrefs>(KEY, NO_PREFS);
    return { disabled: Array.isArray(p.disabled) ? p.disabled : [], params: p.params && typeof p.params === 'object' ? p.params : {} };
  }
  private rule(id: string) {
    const r = this.registry.activeNoticeRules().find((x) => x.id === id);
    if (!r) throw new AssistantError('Regel nicht gefunden oder Modul ausgeschaltet');
    return r;
  }
  /** Alle Regeln der aktiven Module, nach Bereich sortiert. */
  async catalog(): Promise<CatalogEntry[]> {
    const p = await this.prefs();
    const mods = new Map(this.registry.all().map((m) => [m.id, m]));
    return this.registry.activeNoticeRules().map((r) => {
      const m = mods.get(r.moduleId);
      const values = resolveParams(r.params, p.params[r.id]);
      return {
        id: r.id, description: r.description, moduleId: r.moduleId, moduleName: m?.name ?? r.moduleId,
        category: AREA_LABEL[m?.area ?? ''] ?? 'System', enabled: !p.disabled.includes(r.id),
        params: (r.params ?? []).map((x) => ({ ...x, value: values[x.key] ?? x.default })),
      };
    }).sort((a, b) => a.category.localeCompare(b.category, 'de') || a.moduleName.localeCompare(b.moduleName, 'de'));
  }
  async setEnabled(ruleId: string, enabled: boolean) {
    this.rule(ruleId);
    const p = await this.prefs();
    const disabled = new Set(p.disabled);
    if (enabled) disabled.delete(ruleId); else disabled.add(ruleId);
    await this.settings.set(KEY, { ...p, disabled: [...disabled].sort() });
  }
  /** Schwelle setzen (ganzzahlig, im erlaubten Bereich); null = Standard. */
  async setParam(ruleId: string, key: string, value: number | null) {
    const def = this.rule(ruleId).params?.find((x) => x.key === key);
    if (!def) throw new AssistantError('Schwelle unbekannt');
    if (value !== null && (!Number.isInteger(value) || value < def.min || value > def.max)) throw new AssistantError(`${def.label}: bitte eine ganze Zahl von ${def.min} bis ${def.max}`);
    const p = await this.prefs();
    const own = { ...(p.params[ruleId] ?? {}) };
    if (value === null || value === def.default) delete own[key]; else own[key] = value;
    const params = { ...p.params, [ruleId]: own };
    if (Object.keys(own).length === 0) delete params[ruleId];
    await this.settings.set(KEY, { ...p, params });
  }
}

/** App-Kennzeichen: aus, nur wichtige (Warnung/kritisch) oder alle offenen Hinweise. */
export type BadgeMode = 'aus' | 'wichtig' | 'alle';
export const BADGE_MODES: BadgeMode[] = ['aus', 'wichtig', 'alle'];
export function badgeCount(open: { severity: string }[], mode: BadgeMode): number {
  if (mode === 'aus') return 0;
  return mode === 'alle' ? open.length : open.filter((n) => n.severity !== 'info').length;
}
