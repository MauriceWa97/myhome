import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { Ledger } from '../finance/ledger';
import { Planning } from '../planning/planning';
import { formatMoney } from '../../core/money';
import { Wishlist } from './wishlist';

/** Hinweisregeln Wunschliste. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Wishlist(db, null as unknown as EntityStore, new Planning(db, null as unknown as EntityStore, Ledger.reader(db)), null);
const de = (d: string) => d.split('-').reverse().join('.');

export const WISHLIST_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'wishlist.zielpreis',
    description: 'Meldet, wenn der zuletzt beobachtete Preis eines Wunsches den Zielpreis erreicht oder unterschreitet.',
    async evaluate({ db, now }) {
      return (await reader(db).list(localDate(now))).filter((w) => w.atTarget).map((w) => ({
        dedupeKey: `${w.id}:${w.latest!.id}`,
        severity: 'info' as const,
        title: `Zielpreis erreicht: ${w.name}`,
        explanation: `Am ${de(w.latest!.observed_on)} ${w.latest!.shop ? `bei ${w.latest!.shop} ` : ''}für ${formatMoney(w.latest!.price)} gesehen; dein Zielpreis ist ${formatMoney(w.target!)}. Preise trägst du selbst ein, MyHome ruft keine Shops ab.`,
        sourceId: w.id,
      }));
    },
  },
  {
    id: 'wishlist.angespart',
    description: 'Meldet, wenn das Sparziel eines Wunsches erreicht ist.',
    async evaluate({ db, now }) {
      return (await reader(db).list(localDate(now))).filter((w) => w.goal && !w.goal.is_archived && w.goal.progress.status === 'erreicht').map((w) => ({
        dedupeKey: w.goal!.id,
        severity: 'info' as const,
        title: `Angespart: ${w.name}`,
        explanation: `Im Sparziel „${w.goal!.name}“ liegen ${formatMoney(w.goal!.saved)} von ${formatMoney(w.goal!.target)}.${w.latest ? ` Zuletzt gesehener Preis: ${formatMoney(w.latest.price)} (${de(w.latest.observed_on)}).` : ''}`,
        sourceId: w.id,
      }));
    },
  },
];
