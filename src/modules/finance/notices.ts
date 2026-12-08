import type { NoticeRule } from '../../core/modules/types';
import { localDate } from '../core';

/** Hinweisregeln des Haushaltsbuchs. */
export const LEDGER_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'finance.geplant-ueberfaellig',
    description: 'Erinnert an geplante Buchungen, deren Datum vorbei ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const [r] = await db.query<{ n: number; oldest: string | null }>(
        "SELECT COUNT(*) AS n, MIN(booking_date) AS oldest FROM fin_transaction WHERE status = 'geplant' AND deleted_at IS NULL AND booking_date < ? AND (transfer_group_id IS NULL OR amount_minor < 0)", [today]);
      if (!r || r.n === 0) return [];
      return [{
        dedupeKey: 'geplant-ueberfaellig',
        severity: 'info',
        title: r.n === 1 ? '1 geplante Buchung ist fällig' : `${r.n} geplante Buchungen sind fällig`,
        explanation: `Die älteste ist vom ${r.oldest!.split('-').reverse().join('.')}. Bitte im Haushaltsbuch als gebucht markieren oder per CSV-Import übernehmen – importierte Umsätze ersetzen passende geplante Termine automatisch. Regel: geplante Buchung mit Datum vor heute.`,
      }];
    },
  },
];
