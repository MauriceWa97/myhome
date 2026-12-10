import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { Devices, type Device } from '../devices/devices';
import { Automations, type Rule } from './automations';

/**
 * Automatisierungs-Vorschläge (11.10): erkennt aus vorhandenen Geräten und Regeln naheliegende, ungefährliche
 * Automatisierungen, die noch fehlen. Schlägt nur vor; anlegen muss der Nutzer selbst (Regeln starten ausgeschaltet).
 */
export interface Suggestion { key: string; title: string; why: string; facts: { label: string; value: string }[] }

export function suggestAutomations(devices: Device[], rules: Rule[], o: { presenceUsed: boolean }): Suggestion[] {
  const out: Suggestion[] = [];
  const watched = new Set(rules.flatMap((r) => (r.trigger.type === 'zustand' ? [r.trigger.deviceId] : [])));
  // 1. Fensterkontakt + Thermostat im selben Raum, keine Regel auf das Fenster
  for (const w of devices.filter((d) => d.kind === 'fenster' && d.room_id && !watched.has(d.id))) {
    const th = devices.find((d) => d.kind === 'thermostat' && d.room_id === w.room_id);
    if (!th) continue;
    out.push({
      key: `fenster:${w.id}`, title: `${w.roomName ?? 'Raum'}: Heizung bei offenem Fenster auf Eco`,
      why: `„${w.name}“ und „${th.name}“ sind im selben Raum, aber keine Regel reagiert auf das Fenster. Vorschlag: Wenn „${w.name}“ offen → „${th.name}“ Eco; Sicherheitsklasse mittel.`,
      facts: [{ label: 'Fenster', value: w.name }, { label: 'Thermostat', value: th.name }],
    });
  }
  // 2. Anwesenheit genutzt, Lichter/Steckdosen vorhanden, keine Regel „Wohnung verlassen“
  const switches = devices.filter((d) => d.kind === 'licht' || d.kind === 'steckdose');
  if (o.presenceUsed && switches.length && !rules.some((r) => r.trigger.type === 'anwesenheit' && r.trigger.status === 'abwesend')) {
    out.push({
      key: 'verlassen-licht', title: 'Beim Verlassen der Wohnung Licht und Steckdosen aus',
      why: 'Du nutzt die Anwesenheit, es gibt aber keine Regel für das Verlassen der Wohnung. Licht und Steckdosen sind Klasse niedrig/mittel und dürfen automatisch schalten.',
      facts: switches.slice(0, 5).map((d) => ({ label: d.name, value: d.roomName ?? 'ohne Raum' })),
    });
  }
  // 3. Waschmaschine/Geschirrspüler fertig → keine Regel
  for (const a of devices.filter((d) => (d.kind === 'waschmaschine' || d.kind === 'geschirrspueler') && !watched.has(d.id))) {
    const lamp = switches.find((d) => d.room_id && d.room_id === a.room_id);
    if (!lamp) continue;
    out.push({
      key: `fertig:${a.id}`, title: `${a.name} fertig: Licht kurz einschalten`,
      why: `Keine Regel reagiert auf „${a.name}“. Vorschlag: Wenn Status „fertig“ → „${lamp.name}“ ein, damit du es merkst.`,
      facts: [{ label: 'Gerät', value: a.name }, { label: 'Signal', value: lamp.name }],
    });
  }
  return out;
}

export const AUTOMATION_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'smarthome.automation-vorschlag',
    description: 'Schlägt naheliegende Automatisierungen vor (z. B. Heizung bei offenem Fenster auf Eco). Legt nichts selbst an.',
    async evaluate({ db, facts }) {
      const store = null as unknown as EntityStore;
      const dev = new Devices(db, store);
      const rules = await new Automations(db, store, dev).rules();
      return suggestAutomations(await dev.list(), rules, { presenceUsed: facts.presenceUsed === true }).slice(0, 3).map((s) => ({
        dedupeKey: s.key, severity: 'info' as const, title: `Vorschlag: ${s.title}`, explanation: s.why, facts: s.facts,
        nextStep: 'Unter Automatisierungen eine neue Regel anlegen und im Trockenlauf prüfen.',
      }));
    },
  },
];
