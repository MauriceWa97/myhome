import type { ModuleManifest } from '../core/modules/types';
import { CORE_MIGRATIONS } from '../core/db/coreSchema';

const DAY = 86_400_000;

/** Kalendertag in lokaler Zeit (Europe/Berlin auf dem Gerät), nicht UTC. */
export function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const coreModule: ModuleManifest = {
  id: 'core',
  nr: 0,
  name: 'Kern',
  area: 'einstellungen',
  phase: 1,
  core: true,
  description: 'Gemeinsame Objekte, Suche, Hinweise, Papierkorb, Änderungshistorie.',
  migrations: CORE_MIGRATIONS,
  tables: {
    task: { module: 'core', label: 'Aufgabe', titleField: 'title', bodyFields: ['notes', 'category'] },
    item: { module: 'core', label: 'Gegenstand', titleField: 'name', bodyFields: ['manufacturer', 'model', 'category', 'serial_no', 'seller', 'notes'] },
    document: { module: 'core', label: 'Dokument', titleField: 'title', bodyFields: ['ocr_text', 'category'] },
    contact: { module: 'core', label: 'Kontakt', titleField: 'name', bodyFields: ['role', 'notes'] },
    organization: { module: 'core', label: 'Organisation', titleField: 'name', bodyFields: ['type', 'notes'] },
    residence: { module: 'core', label: 'Wohnung', titleField: 'name', bodyFields: ['address'] },
    room: { module: 'core', label: 'Raum', titleField: 'name' },
    event: { module: 'core', label: 'Termin', titleField: 'title', bodyFields: ['notes'] },
    deadline: { module: 'core', label: 'Frist', titleField: 'kind', bodyFields: ['basis'] },
    tag: { module: 'core', label: 'Schlagwort', titleField: 'name' },
    rule: { module: 'core', label: 'Regel', titleField: 'kind' },
    meter: { module: 'core', label: 'Zähler', titleField: 'label', bodyFields: ['meter_no', 'notes'] },
    meter_reading: { module: 'core', label: 'Zählerstand', titleField: 'value', bodyFields: ['note'] },
    tariff: { module: 'core', label: 'Tarif', titleField: 'provider', bodyFields: ['notes'] },
  },
  noticeRules: [
    {
      id: 'core.backup-alt',
      description: 'Warnt, wenn das letzte erfolgreiche Backup älter als die eingestellte Anzahl Tage ist.',
      params: [{ key: 'tage', label: 'Backup älter als', default: 7, min: 1, max: 60, unit: 'Tage' }],
      async evaluate({ now, facts, params }) {
        const limit = params?.tage ?? 7;
        const last = facts.lastBackupAt as string | null | undefined;
        const age = last ? (now.getTime() - Date.parse(last)) / DAY : Infinity;
        if (age <= limit) return [];
        return [{
          dedupeKey: 'backup',
          severity: age > 30 ? 'kritisch' : 'warnung',
          title: last ? `Letztes Backup vor ${Math.floor(age)} Tagen` : 'Noch kein Backup erstellt',
          explanation: `Automatische Sicherungen liegen nur auf diesem iPhone. Gegen Verlust oder Austausch des iPhones schützt nur eine Kopie in iCloud Drive. Regel: Hinweis, wenn die letzte Ablage in iCloud älter als ${limit} Tage ist.`,
          facts: [{ label: 'Letztes Backup', value: last ? new Date(last).toLocaleDateString('de-DE') : 'noch keins' }, { label: 'Schwelle', value: `${limit} Tage` }],
          nextStep: 'Einstellungen → Backup öffnen und „Neueste Sicherung in iCloud ablegen“ tippen.',
          actionModule: 'settings:backup',
        }];
      },
    },
    {
      id: 'core.autobackup-problem',
      description: 'Warnt, wenn die automatische lokale Sicherung fehlgeschlagen oder überfällig ist.',
      async evaluate({ facts, now }) {
        const st = facts.backupStatus as { health: string; lastError: { at: string; message: string } | null; autoAgeDays: number | null } | null | undefined;
        if (!st || (st.health !== 'fehler' && st.health !== 'veraltet')) return [];
        const failed = st.health === 'fehler';
        return [{
          dedupeKey: failed ? 'autobackup-fehler' : 'autobackup-alt',
          severity: 'warnung',
          title: failed ? 'Automatische Sicherung fehlgeschlagen' : 'Automatische Sicherung überfällig',
          explanation: failed
            ? 'Die letzte automatische Sicherung konnte nicht erstellt oder nicht geprüft werden. Die vorherige geprüfte Version bleibt erhalten.'
            : 'Seit längerer Zeit wurde keine automatische Sicherung erstellt. Sie entsteht beim Öffnen der App und nach Änderungen, solange MyHome entsperrt ist.',
          facts: [
            ...(st.lastError ? [{ label: 'Fehler', value: st.lastError.message }, { label: 'Zeitpunkt', value: new Date(st.lastError.at).toLocaleString('de-DE') }] : []),
            { label: 'Letzte geprüfte Sicherung', value: st.autoAgeDays === null ? 'noch keine' : `vor ${Math.floor(st.autoAgeDays)} Tagen` },
            { label: 'Geprüft am', value: now.toLocaleDateString('de-DE') },
          ],
          nextStep: 'Einstellungen → Backup öffnen und „Jetzt automatisch sichern“ tippen.',
          actionModule: 'settings:backup',
        }];
      },
    },
    {
      id: 'core.speicher-nicht-dauerhaft',
      description: 'Warnt, wenn der Browser keinen dauerhaften Speicher gewährt.',
      async evaluate({ facts }) {
        if (facts.persistentStorage !== false) return [];
        return [{
          dedupeKey: 'persist',
          severity: 'warnung',
          title: 'Speicher nicht dauerhaft gesichert',
          explanation: 'Das System hat dauerhaften Speicher (navigator.storage.persist) nicht bestätigt. Bitte MyHome vom Home-Bildschirm aus nutzen und regelmäßig Backups erstellen.',
        }];
      },
    },
    {
      id: 'core.aufgaben-ueberfaellig',
      description: 'Meldet offene Aufgaben mit überschrittener Fälligkeit.',
      async evaluate({ db, now }) {
        const today = localDate(now);
        const rows = await db.query<{ n: number }>(
          "SELECT COUNT(*) AS n FROM task WHERE deleted_at IS NULL AND status = 'offen' AND due_date IS NOT NULL AND due_date < ?",
          [today],
        );
        const n = rows[0]?.n ?? 0;
        if (n === 0) return [];
        return [{
          dedupeKey: 'ueberfaellig',
          severity: 'warnung',
          title: n === 1 ? '1 Aufgabe ist überfällig' : `${n} Aufgaben sind überfällig`,
          explanation: 'Regel: offene Aufgaben, deren Fälligkeitsdatum vor heute liegt.',
        }];
      },
    },
  ],
};
