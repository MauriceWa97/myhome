import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { Ledger } from '../finance/ledger';
import { INTERVAL_LABEL, addDays } from '../finance/recurrence';
import { Contracts } from './contracts';
import { formatMoney } from '../../core/money';
import { eur, matchesContract, recurringWithoutSeries } from '../finance/insights';

/** Hinweisregeln für Verträge & Abos. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Contracts(db, null as unknown as EntityStore, Ledger.reader(db));
const de = (d: string) => d.split('-').reverse().join('.');

export const CONTRACT_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'contracts.kuendigungsfrist',
    description: 'Erinnert vor Ablauf einer Kündigungsfrist (Vorlauf je Vertrag, dringend ab 7 Tagen).',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const list = await reader(db).list(today);
      return list.flatMap((c) => {
        const due = Contracts.reminderDue(c, today);
        if (!due || !c.deadline) return [];
        return [{
          dedupeKey: `${c.id}:${c.deadline}`,
          severity: due === 'dringend' ? 'warnung' as const : 'info' as const,
          title: c.daysLeft === 0 ? `Heute letzter Kündigungstag: ${c.name}` : `Kündigungsfrist ${c.name}: noch ${c.daysLeft} Tag${c.daysLeft === 1 ? '' : 'e'}`,
          explanation: `Spätestens am ${de(c.deadline)} muss die Kündigung beim Anbieter eingegangen sein, sonst ${c.computed?.status === 'kuendbar' && c.renewal === 'verlaengerung' ? `verlängert sich der Vertrag (nächstes mögliches Ende dann später)` : 'läuft der Vertrag weiter'}. Vertragsende bei rechtzeitiger Kündigung: ${c.endDate ? de(c.endDate) : 'unbekannt'}.${c.isManual ? ' Datum manuell korrigiert.' : ' Berechnet aus den eingetragenen Vertragsdaten – bitte mit dem Vertrag abgleichen.'} Regel: Erinnerung ${c.reminder_days} Tage vorher, Warnung ab 7 Tagen.`,
          sourceId: c.id,
        }];
      });
    },
  },
  {
    id: 'contracts.kuendigung-unbestaetigt',
    description: 'Erinnert, wenn eine Kündigung nach 14 Tagen noch nicht bestätigt ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const list = await reader(db).list(today);
      return list.filter((c) => c.status === 'gekuendigt' && !c.cancellation_confirmed && c.cancelled_on && addDays(c.cancelled_on, 14) <= today).map((c) => ({
        dedupeKey: c.id,
        severity: 'info' as const,
        title: `Kündigungsbestätigung fehlt: ${c.name}`,
        explanation: `Gekündigt am ${de(c.cancelled_on!)}, eine Bestätigung ist noch nicht eingetragen. Ohne Bestätigung lässt sich der Zugang der Kündigung schwer nachweisen. Regel: 14 Tage nach Kündigung ohne Bestätigung.`,
        sourceId: c.id,
      }));
    },
  },
  {
    id: 'contracts.preiserhoehung',
    description: 'Weist auf Preiserhöhungen der letzten 90 Tage hin und darauf, ein mögliches Sonderkündigungsrecht zu prüfen.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const c = reader(db);
      const out = [];
      for (const k of (await c.list(today)).filter((x) => x.status === 'aktiv')) {
        const prices = (await c.prices(k.id)).filter((p) => p.valid_from <= addDays(today, 60));
        const [latest, before] = prices;
        if (!latest || !before || latest.valid_from < addDays(today, -90) || latest.cost.minor <= before.cost.minor) continue;
        const pct = Number(((latest.cost.minor - before.cost.minor) * 1000n) / before.cost.minor) / 10;
        const energy = k.category === 'strom' || k.category === 'gas';
        const tele = k.category === 'mobilfunk' || k.category === 'internet';
        out.push({
          dedupeKey: `${k.id}:${latest.id}`,
          severity: 'info' as const,
          title: `${k.name}: Preis steigt um ${String(pct).replace('.', ',')} %`,
          explanation: `Ab ${de(latest.valid_from)} ${formatMoney(latest.cost)} statt ${formatMoney(before.cost)} (${INTERVAL_LABEL[k.cost_interval]}). ${energy ? 'Bei Strom und Gas besteht nach einer Preiserhöhung in der Regel ein Sonderkündigungsrecht (§ 41 Abs. 5 EnWG). ' : tele ? 'Bei einseitigen Vertragsänderungen von Telefon- und Internetanbietern besteht oft ein Sonderkündigungsrecht (§ 57 TKG). ' : ''}Ob und bis wann du kündigen kannst, steht im Schreiben des Anbieters. [Keine Rechtsberatung] Regel: neuer Preis höher als der vorherige, gültig seit höchstens 90 Tagen.`,
          facts: [{ label: 'Bisher', value: formatMoney(before.cost) }, { label: 'Neu', value: formatMoney(latest.cost) }, { label: 'Gültig ab', value: de(latest.valid_from) }],
          nextStep: 'Schreiben des Anbieters auf ein Sonderkündigungsrecht prüfen und Angebote vergleichen.',
          sourceId: k.id,
        });
      }
      return out;
    },
  },
  {
    id: 'contracts.abo-ohne-vertrag',
    description: 'Findet regelmäßige Abbuchungen im Haushaltsbuch, zu denen kein Vertrag eingetragen ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const contracts = await reader(db).list(today);
      const tx = await Ledger.reader(db).transactions({ from: addDays(today, -150), to: today, kind: 'ausgabe' });
      const list = recurringWithoutSeries(tx, today.slice(0, 7)).filter((r) => !matchesContract(r.key, contracts)).slice(0, 5);
      return list.map((r) => ({
        dedupeKey: r.key,
        severity: 'info' as const,
        title: `Regelmäßig an ${r.payee}: etwa ${eur(r.typicalMinor)} im Monat`,
        explanation: `In ${r.months.length} der letzten 4 Monate wurde ein ähnlicher Betrag an „${r.payee}“ gebucht, es gibt aber keinen Vertrag dazu. Als Vertrag eingetragen, überwacht MyHome Kündigungsfristen und Preisänderungen. Hochgerechnet ${eur(r.yearlyMinor)} im Jahr. Regel: gleiche Gegenpartei in mindestens 3 von 4 Monaten, Betrag höchstens ±10 % schwankend, keine Serie.`,
        facts: [{ label: 'Monate', value: r.months.map((m) => m.split('-').reverse().join('.')).join(', ') }, { label: 'Üblicher Betrag', value: eur(r.typicalMinor) }, { label: 'Pro Jahr', value: eur(r.yearlyMinor) }],
        nextStep: 'Unter Verträge & Abos anlegen – oder ausblenden, wenn es kein Vertrag ist.',
      }));
    },
  },
];
