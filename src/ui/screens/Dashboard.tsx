import { runState } from './laundry/LaundryScreen';
import { ENERGY_KINDS } from '../../modules/energy/notices';
import { fmtUse } from './energy/EnergyScreen';
import { MEAL_LABEL } from '../../modules/recipes/recipes';
import { formatMoney, money, sum } from '../../core/money';
import { openTaskNext } from './Tasks';
import { useState } from 'react';
import { useApp } from '../AppContext';
import { Icon } from '../components/Icon';
import { TopBar, fmtDate, fmtDateTime, useAsync, localToday } from '../components/common';
import { NoticeCard } from './assistant/AssistantScreen';
import { openNotices } from '../../core/notices';
import type { TileSize } from '../../core/modules/types';
import { formatBytes, storageEstimate } from '../../platform/storage';
import { APP_VERSION } from '../../app/version';

interface LayoutEntry { id: string; size: TileSize; hidden?: boolean }

const SIZES: TileSize[] = ['klein', 'breit', 'gross'];

export function Dashboard() {
  const { app, tick, refresh, push, openSearch } = useApp();
  const [editing, setEditing] = useState(false);
  const tiles = app.registry.activeTiles();
  const layout = useAsync(() => app.prodSettings.get<LayoutEntry[]>('dashboard.layout', []), [tick]);

  // Gespeicherte Reihenfolge + neue Kacheln anhängen; nur aktive Module.
  const merged: (LayoutEntry & { title: string })[] = [];
  for (const e of layout.data ?? []) {
    const t = tiles.find((x) => x.id === e.id);
    if (t) merged.push({ ...e, title: t.title });
  }
  for (const t of tiles) if (!merged.some((m) => m.id === t.id)) merged.push({ id: t.id, size: t.defaultSize, title: t.title });

  async function save(next: LayoutEntry[]) {
    await app.prodSettings.set('dashboard.layout', next.map(({ id, size, hidden }) => ({ id, size, hidden })));
    refresh();
  }
  const move = (i: number, d: number) => {
    const next = [...merged];
    const [x] = next.splice(i, 1);
    next.splice(Math.max(0, Math.min(next.length, i + d)), 0, x!);
    save(next);
  };
  const resize = (i: number) => save(merged.map((m, j) => (j === i ? { ...m, size: SIZES[(SIZES.indexOf(m.size) + 1) % 3]! } : m)));
  const toggle = (i: number) => save(merged.map((m, j) => (j === i ? { ...m, hidden: !m.hidden } : m)));

  const greeting = (() => {
    const h = new Date().getHours();
    return h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
  })();

  return (
    <>
      <TopBar
        title="Übersicht"
        right={
          <>
            <BellButton />
            <button className="iconbtn" aria-label="Suchen" onClick={openSearch}><Icon name="search" /></button>
            <button className="iconbtn" aria-label={editing ? 'Fertig' : 'Kacheln bearbeiten'} onClick={() => setEditing(!editing)}>
              {editing ? 'Fertig' : <Icon name="grid" />}
            </button>
            <button className="iconbtn" aria-label="Einstellungen" onClick={() => push({ kind: 'settings' })}><Icon name="einstellungen" /></button>
          </>
        }
      />
      <p className="muted" style={{ margin: '-6px 0 14px' }}>{greeting} · {fmtDate(localToday())}</p>
      <div className="grid">
        {merged.map((m, i) =>
          m.hidden && !editing ? null : (
            <div key={m.id} className={`tile ${m.size}`} style={m.hidden ? { opacity: 0.4 } : undefined}>
              <TileBody id={m.id} title={m.title} />
              {editing && (
                <div className="edit">
                  <button onClick={() => move(i, -1)} aria-label="Nach vorne">◀</button>
                  <button onClick={() => resize(i)} aria-label="Größe ändern">{m.size}</button>
                  <button onClick={() => toggle(i)}>{m.hidden ? 'Zeigen' : 'Ausblenden'}</button>
                  <button onClick={() => move(i, 1)} aria-label="Nach hinten">▶</button>
                </div>
              )}
            </div>
          ),
        )}
      </div>
      {tiles.length === 0 && <p className="muted">Keine Kacheln – aktiviere Module in den Einstellungen.</p>}
    </>
  );
}

function TileBody({ id, title }: { id: string; title: string }) {
  const { app, tick, refresh, push } = useApp();
  switch (id) {
    case 'core.hinweise':
      return <NoticesTile title={title} />;
    case 'org.tasks.heute':
      return <TasksTile title={title} />;
    case 'core.backup':
      return <BackupTile title={title} />;
    case 'core.speicher':
      return <StorageTile title={title} />;
    case 'core.status':
      return (
        <>
          <h3><Icon name="shield" size={14} /> {title}</h3>
          <div>Daten verschlüsselt · {app.dataspace === 'simulation' ? 'Simulationsraum' : 'persönlicher Datenraum'}</div>
          <div className="small muted">{app.registry.all().filter((m) => m.nr > 0 && app.registry.isEnabled(m.id)).length} von 31 Modulen aktiv · Version {APP_VERSION}</div>
        </>
      );
    case 'finance.ledger.konten':
      return <AccountsTile title={title} />;
    case 'finance.planning.budgets':
      return <PlanningTile title={title} />;
    case 'contracts.fristen':
      return <ContractsTile title={title} />;
    case 'org.waste.naechste':
      return <WasteTile title={title} />;
    case 'home.lease.miete':
      return <RentTile title={title} />;
    case 'household.cleaning.faellig':
      return <CleaningTile title={title} />;
    case 'household.laundry.laeuft':
      return <LaundryTile title={title} />;
    case 'smarthome.devices.status':
      return <DevicesTile title={title} />;
    case 'energy.power.verbrauch':
      return <MeterTile title={title} moduleId="energy.power" />;
    case 'energy.water.verbrauch':
      return <MeterTile title={title} moduleId="energy.water" />;
    case 'energy.climate.raumklima':
      return <ClimateTile title={title} />;
    case 'household.recipes.heute':
      return <MealTile title={title} />;
    case 'household.shopping.liste':
      return <ShoppingTile title={title} />;
    case 'household.pantry.ablauf':
      return <PantryTile title={title} />;
    case 'home.emergency.notfall':
      return <EmergencyTile title={title} />;
    case 'home.inventory.wert':
      return <InventoryTile title={title} />;
    case 'org.calendar.agenda':
      return <AgendaTile title={title} />;
    case 'org.orders.offen':
      return <OrdersTile title={title} />;
    case 'core.schnellzugriff':
      return (
        <>
          <h3>{title}</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="chip" onClick={() => push({ kind: 'settings', page: 'backup' })}>Backup</button>
            <button className="chip" onClick={() => push({ kind: 'module', id: 'org.tasks' })}>Aufgaben</button>
            {app.registry.isEnabled('finance.ledger') && <button className="chip" onClick={() => push({ kind: 'module', id: 'finance.ledger' })}>Haushaltsbuch</button>}
            {app.registry.isEnabled('finance.planning') && <button className="chip" onClick={() => push({ kind: 'module', id: 'finance.planning' })}>Planung</button>}
            {app.registry.isEnabled('contracts.contracts') && <button className="chip" onClick={() => push({ kind: 'module', id: 'contracts.contracts' })}>Verträge</button>}
            {app.registry.isEnabled('org.orders') && <button className="chip" onClick={() => push({ kind: 'module', id: 'org.orders' })}>Bestellungen</button>}
            <button className="chip" onClick={() => push({ kind: 'module', id: 'core.documents' })}>Dokumente</button>
            <button className="chip" onClick={() => push({ kind: 'settings', page: 'module' })}>Module</button>
          </div>
        </>
      );
    default:
      void tick; void refresh;
      return <h3>{title}</h3>;
  }
}

function AccountsTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const accounts = useAsync(() => app.ledger.accounts(), [tick]);
  const list = accounts.data ?? [];
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'finance.ledger' })}>
      <h3><Icon name="finanzen" size={14} /> {title}</h3>
      {accounts.data && list.length === 0 && <div className="muted">Noch kein Konto – hier tippen zum Anlegen.</div>}
      {list.slice(0, 4).map((a) => (
        <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{a.name}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(a.balance)}</span>
        </div>
      ))}
      {list.length > 1 && <div className="small muted">Gesamt {formatMoney(sum(list.map((a) => a.balance)))}</div>}
    </button>
  );
}

function PlanningTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const today = localToday();
  const budgets = useAsync(() => app.planning.budgets(today.slice(0, 7)), [tick]);
  const goals = useAsync(() => app.planning.goals(today), [tick]);
  const b = (budgets.data ?? []).filter((x) => x.is_active);
  const g = goals.data ?? [];
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'finance.planning' })}>
      <h3><Icon name="finanzen" size={14} /> {title}</h3>
      {budgets.data && goals.data && b.length === 0 && g.length === 0 && <div className="muted">Noch keine Budgets oder Sparziele – hier tippen.</div>}
      {b.slice(0, 3).map((x) => (
        <div key={x.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{x.name}</span><span className="num" style={{ color: x.level === 'ueberschritten' ? 'var(--crit)' : x.level === 'warnung' ? 'var(--warn)' : undefined }}>{x.left.minor >= 0n ? `noch ${formatMoney(x.left)}` : `${formatMoney({ ...x.left, minor: -x.left.minor })} drüber`}</span>
        </div>
      ))}
      {g.slice(0, 2).map((x) => (
        <div key={x.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{x.name}</span><span className="num">{x.progress.percent} %</span>
        </div>
      ))}
    </button>
  );
}

function ContractsTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const today = localToday();
  const list = useAsync(() => app.contracts.list(today), [tick]);
  const total = useAsync(() => app.contracts.monthlyTotal(today), [tick]);
  const next = (list.data ?? []).filter((c) => c.status === 'aktiv' && c.deadline);
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'contracts.contracts' })}>
      <h3><Icon name="list" size={14} /> {title}</h3>
      {list.data && list.data.length === 0 && <div className="muted">Noch keine Verträge – hier tippen.</div>}
      {next.slice(0, 3).map((c) => (
        <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{c.name}</span><span className="num" style={{ color: c.daysLeft !== null && c.daysLeft <= 7 ? 'var(--crit)' : c.daysLeft !== null && c.daysLeft <= c.reminder_days ? 'var(--warn)' : undefined }}>bis {fmtDate(c.deadline)}</span>
        </div>
      ))}
      {total.data && (list.data?.length ?? 0) > 0 && <div className="small muted">Fixkosten {formatMoney(total.data)} pro Monat</div>}
    </button>
  );
}

function RentTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const c = useAsync(() => app.lease.current(localToday()), [tick]);
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'home.lease' })}>
      <h3><Icon name="zuhause" size={14} /> {title}</h3>
      {c.data === null && <div className="muted small">Kein Mietvertrag eingetragen.</div>}
      {c.data?.rent && <div className="num">{formatMoney(c.data.rent.total)}</div>}
      {c.data?.rent && <div className="small muted">warm pro Monat</div>}
    </button>
  );
}

function CleaningTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const list = useAsync(() => app.cleaning.routines(localToday()), [tick]);
  const due = (list.data ?? []).filter((r) => r.dueIn <= 0);
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'household.cleaning' })}>
      <h3><Icon name="check" size={14} /> {title}</h3>
      {list.data && due.length === 0 && <div className="muted small">Heute nichts fällig.</div>}
      {due.length > 0 && <div className="num" data-testid="putzen-kachel">{due.length}</div>}
      {due.length > 0 && <div className="small muted">{due.slice(0, 2).map((r) => r.title).join(', ')}</div>}
    </button>
  );
}

function LaundryTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const open = useAsync(() => app.laundry.open(), [tick]);
  const first = open.data?.[0];
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'household.laundry' })}>
      <h3><Icon name="haushalt" size={14} /> {title}</h3>
      {open.data && !first && <div className="muted small">Keine Wäsche in Arbeit.</div>}
      {first && <div className="small" data-testid="waesche-kachel">{first.title}: {runState(first)}</div>}
      {open.data && open.data.length > 1 && <div className="small muted">und {open.data.length - 1} weitere</div>}
    </button>
  );
}

function DevicesTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const list = useAsync(() => app.devices.list(), [tick]);
  const all = list.data ?? [];
  const off = all.filter((d) => !d.available).length;
  const on = all.filter((d) => d.available && (d.state as { on?: boolean }).on === true).length;
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'smarthome.devices' })}>
      <h3><Icon name="zuhause" size={14} /> {title}</h3>
      {list.data && all.length === 0 && <div className="muted small">Keine Geräte verbunden.</div>}
      {all.length > 0 && <div className="small" data-testid="geraete-kachel">{all.length} Geräte, {on} an{off > 0 ? `, ${off} nicht erreichbar` : ''}</div>}
    </button>
  );
}

function MeterTile({ title, moduleId }: { title: string; moduleId: string }) {
  const { app, tick, push } = useApp();
  const list = useAsync(() => app.meters.meters({ kinds: ENERGY_KINDS[moduleId] }), [tick, moduleId]);
  const m = (list.data ?? []).find((x) => x.last);
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: moduleId })}>
      <h3><Icon name="zuhause" size={14} /> {title}</h3>
      {list.data && !m && <div className="muted small">Noch kein Zählerstand.</div>}
      {m && m.perDay && <div className="num" data-testid={`${moduleId}-kachel`}>{fmtUse(m.perDay, m.unit)} {m.unit}</div>}
      {m && <div className="small muted">{m.perDay ? 'Ø am Tag · ' : ''}abgelesen {fmtDate(m.last!.date)}</div>}
    </button>
  );
}

function ClimateTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const ov = useAsync(() => app.climate.overview(new Date()), [tick]);
  const rooms = (ov.data ?? []).slice(1).filter((r) => r.assessment);
  const vent = rooms.filter((r) => r.assessment!.ventilate === 'ja' || r.assessment!.mould === 'hoch');
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'energy.climate' })}>
      <h3><Icon name="zuhause" size={14} /> {title}</h3>
      {ov.data && rooms.length === 0 && <div className="muted small">Keine aktuellen Werte.</div>}
      {rooms.length > 0 && vent.length === 0 && <div className="small" data-testid="klima-kachel">Alles im grünen Bereich.</div>}
      {vent.length > 0 && <div className="small" data-testid="klima-kachel">Lüften: {vent.map((r) => r.roomName).join(', ')}</div>}
    </button>
  );
}

function MealTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const today = localToday();
  const plan = useAsync(() => app.recipes.plan(today, today), [tick]);
  const next = (plan.data ?? []).find((p) => !p.cooked_on);
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'household.recipes' })}>
      <h3><Icon name="haushalt" size={14} /> {title}</h3>
      {plan.data && !next && <div className="muted small">Heute nichts geplant.</div>}
      {next && <div data-testid="essen-kachel">{next.recipeTitle ?? next.title}</div>}
      {next && <div className="small muted">heute {MEAL_LABEL[next.meal]}</div>}
    </button>
  );
}

function ShoppingTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const lists = useAsync(() => app.shopping.lists('offen'), [tick]);
  const open = (lists.data ?? []).reduce((s, l) => s + l.open, 0);
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'household.shopping' })}>
      <h3><Icon name="list" size={14} /> {title}</h3>
      {lists.data && open === 0 && <div className="muted small">Liste ist leer.</div>}
      {open > 0 && <div className="num" data-testid="einkauf-kachel">{open}</div>}
      {open > 0 && <div className="small muted">{open === 1 ? 'Eintrag offen' : 'Einträge offen'}</div>}
    </button>
  );
}

function PantryTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const list = useAsync(() => app.pantry.expiring(localToday(), 2), [tick]);
  const bad = (list.data ?? []).filter((s) => s.state === 'nicht-essen').length;
  const n = list.data?.length ?? 0;
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'household.pantry' })}>
      <h3><Icon name="box" size={14} /> {title}</h3>
      {list.data && n === 0 && <div className="muted small">Nichts läuft bald ab.</div>}
      {n > 0 && <div className="num" data-testid="vorrat-kachel">{n}</div>}
      {n > 0 && <div className="small muted">{bad ? `${bad} nicht mehr essen` : 'bald verbrauchen'}</div>}
    </button>
  );
}

function EmergencyTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const list = useAsync(() => app.emergency.list(), [tick]);
  const open = (list.data ?? []).filter((e) => e.kind === 'ort' && !e.detail).length;
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'home.emergency' })}>
      <h3><Icon name="alert" size={14} /> {title}</h3>
      <div className="num">112</div>
      <div className="small muted">{open ? `${open} ${open === 1 ? 'Ort' : 'Orte'} noch eintragen` : 'Kontakte & Orte'}</div>
    </button>
  );
}

function InventoryTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const sum = useAsync(() => app.inventory.summary(), [tick]);
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'home.inventory' })}>
      <h3><Icon name="box" size={14} /> {title}</h3>
      {sum.data && sum.data.count === 0 && <div className="muted small">Noch nichts erfasst.</div>}
      {sum.data && sum.data.count > 0 && <div className="num" data-testid="inventar-kachel">{formatMoney(sum.data.total)}</div>}
      {sum.data && sum.data.count > 0 && <div className="small muted">{sum.data.count} {sum.data.count === 1 ? 'Gegenstand' : 'Gegenstände'}</div>}
    </button>
  );
}

function WasteTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const today = localToday();
  const until = (() => { const d = new Date(); d.setDate(d.getDate() + 14); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const list = useAsync(() => app.waste.pickups(today, until), [tick]);
  const first = list.data?.[0];
  const sameDay = (list.data ?? []).filter((p) => p.date === first?.date);
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'org.waste' })}>
      <h3><Icon name="trash" size={14} /> {title}</h3>
      {list.data && !first && <div className="muted small">Keine Abfuhr in den nächsten 14 Tagen.</div>}
      {first && <div>{sameDay.map((p) => p.typeName).join(', ')}</div>}
      {first && <div className="small muted">{first.date === today ? 'heute' : fmtDate(first.date)}</div>}
    </button>
  );
}

function AgendaTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const today = localToday();
  const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const list = useAsync(() => app.calendar.entries(today, tomorrow, today, { kinds: ['termin', 'frist', 'lieferung', 'abfuhr'] }), [tick]);
  const items = list.data ?? [];
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'org.calendar' })}>
      <h3><Icon name="organisation" size={14} /> {title}</h3>
      {list.data && items.length === 0 && <div className="muted">Heute und morgen nichts geplant.</div>}
      {items.slice(0, 4).map((e) => (
        <div key={e.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{e.title}</span><span className="small muted">{e.date === today ? 'heute' : 'morgen'}{e.time ? ` ${e.time}` : ''}</span>
        </div>
      ))}
    </button>
  );
}

function OrdersTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const today = localToday();
  const list = useAsync(() => app.orders.list(today), [tick]);
  const all = list.data ?? [];
  const refund = all.reduce((s, o) => s + o.refundOpen.minor, 0n);
  const top = [...all].sort((a, b) => Number(!a.attention) - Number(!b.attention)).slice(0, 3);
  return (
    <button style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }} onClick={() => push({ kind: 'module', id: 'org.orders' })}>
      <h3><Icon name="box" size={14} /> {title}</h3>
      {list.data && all.length === 0 && <div className="muted">Nichts offen – hier tippen zum Erfassen.</div>}
      {top.map((o) => (
        <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{o.description}</span>
          <span className="small" style={{ color: o.attention ? 'var(--warn)' : undefined }}>{o.returnBy ? `zurück bis ${fmtDate(o.returnBy)}` : o.return_status !== 'keine' ? 'Retoure' : o.delivery_status === 'geliefert' ? 'geliefert' : 'unterwegs'}</span>
        </div>
      ))}
      {refund > 0n && <div className="small muted">Offene Erstattungen {formatMoney(money(refund))}</div>}
    </button>
  );
}

function NoticesTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const notices = useAsync(() => openNotices(app.db, new Set(app.registry.enabledIds())), [tick]);
  const list = notices.data ?? [];
  return (
    <>
      <h3><Icon name="alert" size={14} /> {title}</h3>
      {notices.data && list.length === 0 && <div className="muted">Alles im grünen Bereich.</div>}
      {list.slice(0, 5).map((n) => <NoticeCard key={n.id} n={n} compact />)}
      <button type="button" className="back small" style={{ minHeight: 0, padding: 0, alignSelf: 'flex-start' }} onClick={() => push({ kind: 'module', id: 'core.assistant' })}>
        {list.length > 5 ? `Alle ${list.length} Hinweise und Regeln` : 'Assistent: Hinweise und Regeln'}
      </button>
    </>
  );
}

function TasksTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const today = localToday();
  const tasks = useAsync(() => app.tasks.list(today), [tick]);
  const list = (tasks.data ?? []).slice(0, 4);
  return (
    <>
      <h3><Icon name="organisation" size={14} /> {title}</h3>
      {list.length === 0 && <div className="muted">Keine offenen Aufgaben.</div>}
      {list.map((t) => (
        <button type="button" key={t.id} style={{ all: 'unset', display: 'flex', gap: 8, cursor: 'pointer' }} onClick={() => { openTaskNext(t.id); push({ kind: 'module', id: 'org.tasks' }); }}>
          <span style={{ flex: 1 }}>{t.title}{t.repeat ? ' ↻' : ''}</span>
          {t.due_date && <span className={`small ${t.due_date < today ? 'badge crit' : 'muted'}`}>{fmtDate(t.due_date)}</span>}
        </button>
      ))}
      <button className="back small" style={{ minHeight: 0, padding: 0, marginTop: 'auto' }} onClick={() => push({ kind: 'module', id: 'org.tasks' })}>Alle anzeigen</button>
    </>
  );
}

function BackupTile({ title }: { title: string }) {
  const { app, tick, push } = useApp();
  const last = useAsync(() => app.prodSettings.get<string | null>('backup.lastAt', null), [tick]);
  const days = last.data ? Math.floor((Date.now() - Date.parse(last.data)) / 86_400_000) : null;
  return (
    <button className="back" style={{ all: 'unset', display: 'flex', flexDirection: 'column', gap: 6, cursor: 'pointer' }} onClick={() => push({ kind: 'settings', page: 'backup' })}>
      <h3><Icon name="backup" size={14} /> {title}</h3>
      <div className="big" style={{ color: days === null || days > 7 ? 'var(--warn)' : 'var(--ok)' }}>{days === null ? '–' : days === 0 ? 'Heute' : `${days} T`}</div>
      <div className="small muted">{last.data ? `zuletzt ${fmtDateTime(last.data)}` : 'noch kein Backup'}</div>
    </button>
  );
}

function StorageTile({ title }: { title: string }) {
  const { app } = useApp();
  const est = useAsync(storageEstimate, []);
  return (
    <>
      <h3><Icon name="storage" size={14} /> {title}</h3>
      <div className="big num">{est.data ? formatBytes(est.data.usage) : '–'}</div>
      <div className="small muted">{app.persistent ? 'dauerhaft gesichert' : app.persistent === false ? 'nicht dauerhaft!' : 'Status unbekannt'}</div>
    </>
  );
}

/** Glocke mit Anzahl ungelesener Erinnerungen (11.2). */
function BellButton() {
  const { app, tick, push } = useApp();
  const unread = useAsync(async () => (await app.notifyHistory()).filter((h) => !h.read).length, [tick]);
  const n = unread.data ?? 0;
  return (
    <button className="iconbtn" aria-label={n ? `Erinnerungen, ${n} ungelesen` : 'Erinnerungen'} style={{ position: 'relative' }} onClick={() => push({ kind: 'settings', page: 'erinnerungen' })}>
      <Icon name="bell" />
      {n > 0 && <span aria-hidden="true" style={{ position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, background: 'var(--crit)', color: '#fff', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px' }}>{n > 99 ? '99+' : n}</span>}
    </button>
  );
}
