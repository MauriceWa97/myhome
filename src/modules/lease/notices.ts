import type { NoticeRule } from '../../core/modules/types';
import type { EntityStore } from '../../core/repo/entityStore';
import { localDate } from '../core';
import { formatMoney } from '../../core/money';
import { Lease } from './lease';

/** Hinweisregeln Mietwohnung. Schreiben nichts. */
const reader = (db: Parameters<NoticeRule['evaluate']>[0]['db']) => new Lease(db, null as unknown as EntityStore, null);
const de = (d: string) => d.split('-').reverse().join('.');
const days = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);

export const LEASE_NOTICE_RULES: NoticeRule[] = [
  {
    id: 'lease.mangel-melden',
    description: 'Erinnert an Mängel, die seit mehr als 3 Tagen bekannt, aber noch nicht gemeldet sind.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).defects(null, today)).filter((d) => d.status === 'offen' && days(d.noticed_on, today) > 3).map((d) => ({
        dedupeKey: `${d.id}:melden`, severity: 'info' as const,
        title: `Mangel melden: ${d.title}`,
        explanation: `Bemerkt am ${de(d.noticed_on)}. Mieter müssen Mängel unverzüglich anzeigen (§ 536c BGB); sonst können Minderung und Schadensersatz entfallen. Melde schriftlich und trage das Datum hier ein.`,
        sourceId: d.id,
      }));
    },
  },
  {
    id: 'lease.mangel-frist',
    description: 'Warnt, wenn die gesetzte Frist zur Mängelbeseitigung abgelaufen ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      return (await reader(db).defects(null, today)).filter((d) => d.overdue).map((d) => ({
        dedupeKey: `${d.id}:frist:${d.fix_by}`, severity: 'warnung' as const,
        title: `Frist abgelaufen: ${d.title}`,
        explanation: `Die Frist zur Beseitigung endete am ${de(d.fix_by!)}. Nächste Schritte können eine Nachfrist, Mietminderung oder Beratung beim Mieterverein sein. Orientierung, keine Rechtsberatung.`,
        sourceId: d.id,
      }));
    },
  },
  {
    id: 'lease.nebenkosten',
    description: 'Erinnert 30 Tage vor Ende der Einwendungsfrist und weist auf verspätete Nachforderungen hin.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const r = reader(db);
      const out = [];
      for (const c of await r.contracts(today)) {
        for (const s of await r.statements(c.id)) {
          if (!s.objection_sent_on && s.objectionUntil >= today && days(today, s.objectionUntil) <= 30) {
            out.push({ dedupeKey: `${s.id}:einwendung`, severity: 'info' as const, title: `Nebenkosten ${s.period_to.slice(0, 4)}: Einwendungen bis ${de(s.objectionUntil)}`, explanation: s.steps.join(' '), sourceId: s.id });
          }
          if (s.late && s.kind === 'nachzahlung' && !s.settled_on) {
            out.push({ dedupeKey: `${s.id}:verspaetet`, severity: 'warnung' as const, title: `Nebenkosten ${s.period_to.slice(0, 4)}: Abrechnung kam zu spät`, explanation: `Nachforderung ${formatMoney(s.balance).replace('-', '')}. ${s.steps.join(' ')}`, sourceId: s.id });
          }
        }
      }
      return out;
    },
  },
  {
    id: 'lease.antwort',
    description: 'Warnt, wenn eine eingetragene Antwortfrist im Schriftverkehr überschritten ist.',
    async evaluate({ db, now }) {
      const today = localDate(now);
      const r = reader(db);
      const out = [];
      for (const c of await r.contracts(today)) {
        for (const l of (await r.letters(c.id, today)).filter((x) => x.overdue)) {
          out.push({ dedupeKey: `${l.id}:${l.answer_by}`, severity: 'warnung' as const, title: l.direction === 'ein' ? `Antwort fällig: ${l.subject}` : `Keine Antwort erhalten: ${l.subject}`, explanation: `${l.direction === 'ein' ? 'Eingegangen' : 'Verschickt'} am ${de(l.date)}, Antwort bis ${de(l.answer_by!)}.`, sourceId: l.id });
        }
      }
      return out;
    },
  },
];
