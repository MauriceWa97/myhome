import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { Devices, HEALTH_LABEL, KINDS } from './devices';

/** Hinweisregeln Smart Home. Lesen nur den gemeldeten Gerätezustand, schalten nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Devices(db, null as unknown as EntityStore);
const t = (v: unknown) => (typeof v === 'number' ? `${String(v).replace('.', ',')} °C` : '–');

export const DEVICE_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'smarthome.alarm',
    description: 'Meldet sofort, wenn ein Rauch- oder Wassermelder Alarm gibt.',
    async evaluate({ db }) {
      const on = (await reader(db).list()).filter((d) => (d.kind === 'rauchmelder' || d.kind === 'wassermelder') && d.available && d.state.alarm === true);
      return on.map((d) => ({
        dedupeKey: `alarm:${d.id}:${d.last_seen ?? ''}`,
        severity: 'kritisch' as const,
        title: d.kind === 'rauchmelder' ? `Rauchalarm: ${d.name}` : `Wasseralarm: ${d.name}`,
        explanation: d.kind === 'rauchmelder'
          ? 'Der Rauchmelder meldet Rauch. MyHome ersetzt keinen Rauchmelder und keine Notrufkette; bei Feuer sofort die 112 anrufen.'
          : 'Der Wassermelder meldet Wasser. Prüfen Sie die Stelle; das Wasserventil kann nur von Hand mit Bestätigung geschlossen werden.',
        sourceId: d.id,
        facts: [{ label: 'Melder', value: d.name }, { label: 'Ort', value: d.roomName ?? 'ohne Raum' }, { label: 'Gemeldet', value: d.last_seen ? new Date(d.last_seen).toLocaleString('de-DE') : '–' }],
        nextStep: d.kind === 'rauchmelder' ? 'Nachsehen; bei Feuer 112 (Notfallzentrale).' : 'Nachsehen, ggf. Wasser absperren und Vermieter informieren.',
      }));
    },
  },
  {
    id: 'smarthome.verbindung',
    description: 'Meldet Geräte, die nicht erreichbar sind oder sich lange nicht gemeldet haben.',
    params: [{ key: 'stunden', label: 'Ohne Meldung ab', default: 24, min: 1, max: 168, unit: 'h' }],
    async evaluate({ db, params }) {
      const diag = (await reader(db).diagnostics(new Date(), params?.stunden ?? 24)).filter((d) => d.health === 'nicht-erreichbar' || d.health === 'veraltet');
      if (!diag.length) return [];
      return [{
        dedupeKey: `verbindung:${diag.map((d) => `${d.id}:${d.health}`).sort().join(',')}`,
        severity: 'warnung' as const,
        title: diag.length === 1 ? `${diag[0]!.name}: ${HEALTH_LABEL[diag[0]!.health]}` : `${diag.length} Geräte nicht erreichbar`,
        explanation: 'Solange ein Gerät nicht erreichbar ist, kennt MyHome seinen Zustand nicht; Regeln und Hinweise, die darauf beruhen, arbeiten mit dem letzten bekannten Wert.',
        sourceId: diag[0]!.id,
        facts: diag.map((d) => ({ label: d.name, value: `${HEALTH_LABEL[d.health]}${d.ageMinutes != null ? ` · letzte Meldung vor ${d.ageMinutes < 120 ? `${d.ageMinutes} Min.` : `${Math.round(d.ageMinutes / 60)} Std.`}` : ''}` })),
        nextStep: 'Stromversorgung, Batterie und Funkverbindung prüfen; in Smart Home → Diagnose nachsehen.',
      }];
    },
  },
  {
    id: 'smarthome.fenster-heizung',
    description: 'Meldet, wenn in einem Raum ein Fenster offen ist und ein Thermostat im selben Raum heizt.',
    async evaluate({ db }) {
      const list = (await reader(db).list()).filter((d) => d.available && d.room_id);
      const out = [];
      for (const w of list.filter((d) => d.kind === 'fenster' && d.state.open === true)) {
        const heating = list.filter((d) => d.kind === 'thermostat' && d.room_id === w.room_id && d.state.mode === 'heizen');
        if (!heating.length) continue;
        const th = heating[0]!;
        out.push({
          dedupeKey: `${w.id}:${heating.map((h) => h.id).join(',')}`,
          severity: 'info' as const,
          title: `${w.roomName ?? 'Raum'}: Fenster offen, Heizung läuft`,
          explanation: `„${w.name}“ meldet offen, während „${th.name}“ im selben Raum auf Heizen steht. Bei dauerhaft gekipptem Fenster geht viel Wärme verloren; kurzes Stoßlüften bei gedrosselter Heizung spart Energie. Grundlage ist der zuletzt gemeldete Gerätezustand.`,
          sourceId: w.id,
          facts: [{ label: 'Fenster', value: w.name }, ...heating.map((h) => ({ label: h.name, value: `heizt · Ist ${t(h.state.current)} · Soll ${t(h.state.setpoint)}` }))],
          nextStep: 'Fenster nach 5 bis 10 Minuten Stoßlüften schließen oder das Thermostat solange auf Eco stellen.',
        });
      }
      return out;
    },
  },
  {
    id: 'smarthome.batterie',
    description: 'Erinnert an Geräte mit schwacher Batterie.',
    params: [{ key: 'prozent', label: 'Ab Ladestand unter', default: 20, min: 5, max: 50, unit: '%' }],
    async evaluate({ db, params }) {
      const limit = params?.prozent ?? 20;
      const low = (await reader(db).list()).filter((d) => typeof d.state.battery === 'number' && (d.state.battery as number) < limit && d.kind !== 'saugroboter');
      if (!low.length) return [];
      return [{
        dedupeKey: `bat:${low.map((d) => d.id).sort().join(',')}`,
        severity: 'info' as const,
        title: low.length === 1 ? `Batterie schwach: ${low[0]!.name}` : `${low.length} Geräte mit schwacher Batterie`,
        explanation: `Ladestand unter ${limit} %. Mit leerer Batterie melden Sensoren und Thermostate nichts mehr; Automatisierungen und Hinweise, die darauf beruhen, fallen dann aus.`,
        sourceId: low[0]!.id,
        facts: low.map((d) => ({ label: d.name, value: `${d.state.battery} % · ${KINDS[d.kind].label}${d.roomName ? ` · ${d.roomName}` : ''}` })),
        nextStep: 'Batterien besorgen (Einkaufsliste) und tauschen.',
      }];
    },
  },
];
