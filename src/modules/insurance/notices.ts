import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { Ledger } from '../finance/ledger';
import { Contracts } from '../contracts/contracts';
import { Insurance, POLICY_KIND_LABEL } from './insurance';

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
];
