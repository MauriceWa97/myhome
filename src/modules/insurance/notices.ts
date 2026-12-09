import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { Ledger } from '../finance/ledger';
import { Contracts } from '../contracts/contracts';
import { Insurance, POLICY_KIND_LABEL } from './insurance';
import { formatMoney, money } from '../../core/money';
import { Inventory } from '../inventory/inventory';

/** Hinweisregeln Versicherungen. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => {
  const ledger = Ledger.reader(db);
  return new Insurance(db, null as unknown as EntityStore, new Contracts(db, null as unknown as EntityStore, ledger), ledger);
};
const de = (d: string) => d.split('-').reverse().join('.');

export const INSURANCE_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'insurance.schaden-melden',
    description: 'Erinnert, einen Schaden zu melden (3 Tage nach Schadensdatum noch nicht gemeldet).',
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).claims()).filter((c) => Insurance.followUp(c, today) === 'melden').map((c) => ({
        dedupeKey: c.id,
        severity: 'warnung' as const,
        title: `Schaden noch nicht gemeldet: ${c.title}`,
        explanation: `Schaden vom ${de(c.occurred_on)} (${POLICY_KIND_LABEL[c.policy_kind]}). Versicherungsfälle sind in der Regel unverzüglich anzuzeigen (§ 30 VVG); eine verspätete Meldung kann die Leistung gefährden. Regel: 3 Tage nach Schadensdatum ohne Meldedatum.`,
        sourceId: c.id,
      }));
    },
  },
  {
    id: 'insurance.schaden-nachfragen',
    description: 'Erinnert nachzufragen, wenn ein gemeldeter Schaden 30 Tage ohne Rückmeldung ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).claims()).filter((c) => Insurance.followUp(c, today) === 'nachfragen').map((c) => {
        const last = c.last_contact_on ?? c.reported_on ?? c.occurred_on;
        return {
          dedupeKey: `${c.id}:${last}`,
          severity: 'info' as const,
          title: `Nachfragen: ${c.title}`,
          explanation: `Letzter Stand vom ${de(last)}: ${c.status === 'in_bearbeitung' ? 'in Bearbeitung' : 'gemeldet'}${c.claim_no ? `, Schadennummer ${c.claim_no}` : ''}. Regel: 30 Tage ohne eingetragene Rückmeldung.`,
          sourceId: c.id,
        };
      });
    },
  },
  {
    id: 'insurance.sonderkuendigung',
    description: 'Weist nach Abschluss eines Schadensfalls auf das befristete Kündigungsrecht hin.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).claims()).filter((c) => c.specialTermination && c.specialTermination.until >= today).map((c) => ({
        dedupeKey: c.id,
        severity: 'info' as const,
        title: `Sonderkündigung möglich bis ${de(c.specialTermination!.until)}`,
        explanation: `Nach dem Schadensfall „${c.title}“ (${c.status === 'reguliert' ? 'reguliert' : 'abgelehnt'} am ${de(c.closed_on!)}) können beide Seiten den Vertrag innerhalb eines Monats kündigen (${c.specialTermination!.basis}). Nur ein Hinweis, falls du wechseln möchtest; Details stehen in den Versicherungsbedingungen. Auch der Versicherer kann kündigen.`,
        sourceId: c.id,
      }));
    },
  },
  {
    id: 'insurance.doppelt',
    description: 'Weist auf mehrere aktive Versicherungen derselben Art hin (mögliche Doppelversicherung).',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const active = (await reader(db).policies(today)).filter((p) => p.contract.status === 'aktiv' && !['kfz', 'sonstiges', 'tier', 'kranken'].includes(p.kind));
      const byKind = new Map<string, typeof active>();
      for (const p of active) byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), p]);
      return [...byKind].filter(([, l]) => l.length > 1).map(([kind, l]) => ({
        dedupeKey: `${kind}:${l.map((p) => p.id).sort().join(',')}`,
        severity: 'info' as const,
        title: `${l.length}× ${POLICY_KIND_LABEL[kind]}: doppelt versichert?`,
        explanation: `Aktiv: ${l.map((p) => `${p.contract.name} (${formatMoney(p.yearly)}/Jahr)`).join(', ')}. Manchmal ist das gewollt (z. B. unterschiedliche Leistungen), oft ist eine davon überflüssig, etwa nach einem Umzug oder bei einer Familienversicherung. Regel: mehr als eine aktive Versicherung derselben Art (ohne Kfz, Kranken, Tier, Sonstige).`,
        facts: l.map((p) => ({ label: p.contract.name, value: `${formatMoney(p.yearly)} pro Jahr` })),
        nextStep: 'Leistungen vergleichen und die überflüssige Versicherung zum nächsten Termin kündigen.',
      }));
    },
  },
  {
    id: 'home.unterversichert',
    description: 'Vergleicht den Wert des Wohnungsinventars mit der Versicherungssumme der Hausratversicherung (mögliche Unterversicherung).',
    needs: ['home.inventory'],
    params: [{ key: 'prozent', label: 'Ab Anteil der Versicherungssumme', default: 90, min: 50, max: 150, unit: '%' }],
    async evaluate({ db, now, params }) {
      const today = localDate(now);
      const hausrat = (await reader(db).policies(today)).filter((p) => p.kind === 'hausrat' && p.contract.status === 'aktiv' && p.insuredSum && p.insuredSum.minor > 0n);
      if (!hausrat.length) return [];
      const inv = await new Inventory(db, null as unknown as EntityStore, null).summary();
      const sum = hausrat.reduce((s, p) => s + p.insuredSum!.minor, 0n);
      const pct = params?.prozent ?? 90;
      if (inv.total.minor * 100n < sum * BigInt(pct)) return [];
      const share = Number((inv.total.minor * 100n) / sum);
      return [{
        dedupeKey: `${hausrat.map((p) => p.id).sort().join(',')}:${sum}`,
        severity: inv.total.minor > sum ? 'warnung' as const : 'info' as const,
        title: inv.total.minor > sum ? 'Hausrat womöglich unterversichert' : `Inventar erreicht ${share} % der Hausrat-Summe`,
        explanation: `Die Kaufpreise im Inventar ergeben ${formatMoney(inv.total)}, die Hausratversicherung deckt ${formatMoney(money(sum))}. Ersetzt wird in der Regel der Wiederbeschaffungspreis (Neuwert), der oft höher ist als der Kaufpreis${inv.unpriced ? `; ${inv.unpriced} Gegenstände ohne Preis fehlen noch` : ''}. Ist die Versicherungssumme zu niedrig, kann der Versicherer die Entschädigung anteilig kürzen (§ 75 VVG), außer es ist ein Unterversicherungsverzicht vereinbart. Orientierung, keine Beratung.`,
        sourceId: hausrat[0]!.id,
        facts: [
          { label: 'Inventar (Kaufpreise)', value: formatMoney(inv.total) },
          { label: 'Versicherungssumme', value: formatMoney(money(sum)) },
          { label: 'Anteil', value: `${share} %` },
          ...(inv.unpriced ? [{ label: 'Ohne Preis', value: `${inv.unpriced} Gegenstände` }] : []),
        ],
        nextStep: 'Versicherungssumme prüfen und bei Bedarf anheben oder einen Unterversicherungsverzicht vereinbaren.',
      }];
    },
  },
];
