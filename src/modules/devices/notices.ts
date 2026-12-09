import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { Devices, KINDS } from './devices';

/** Hinweisregeln Smart Home. Lesen nur den gemeldeten Gerätezustand, schalten nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Devices(db, null as unknown as EntityStore);
const t = (v: unknown) => (typeof v === 'number' ? `${String(v).replace('.', ',')} °C` : '–');

export const DEVICE_NOTICE_RULES: NoticeRule[] = [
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
