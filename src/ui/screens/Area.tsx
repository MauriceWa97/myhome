import { useApp } from '../AppContext';
import { Section, Row, TopBar } from '../components/common';
import { Icon } from '../components/Icon';
import { AREA_LABEL, type Area } from '../../core/modules/types';

const PHASE_NOTE = (p: number) => `geplant für Phase ${p}`;

export function AreaScreen({ area }: { area: Area }) {
  const { app, push, openSearch } = useApp();
  const modules = app.registry.all().filter((m) => m.area === area && app.registry.isEnabled(m.id));
  return (
    <>
      <TopBar title={AREA_LABEL[area]} right={<button className="iconbtn" aria-label="Suchen" onClick={openSearch}><Icon name="search" /></button>} />
      {modules.length === 0 ? (
        <p className="muted">In diesem Bereich sind keine Module aktiv.</p>
      ) : (
        <Section title="Module" footer="Module, die noch nicht umgesetzt sind, zeigen ihre geplante Phase.">
          {modules.map((m) => (
            <Row
              key={m.id}
              icon={area}
              color={`var(--c-${area})`}
              title={m.name}
              sub={m.description}
              right={m.id === 'org.tasks' || m.id === 'finance.ledger' || m.id === 'finance.planning' || m.id === 'contracts.contracts' || m.id === 'core.documents' || m.id === 'contracts.insurance' || m.id === 'org.orders' || m.id === 'org.wishlist' || m.id === 'org.calendar' || m.id === 'org.waste' || m.id === 'home.inventory' || m.id === 'home.warranty' || m.id === 'home.manuals' || m.id === 'home.maintenance' || m.id === 'home.lease' || m.id === 'home.movein' || m.id === 'home.emergency' || m.id === 'household.pantry' || m.id === 'household.shopping' || m.id === 'household.recipes' || m.id === 'household.cleaning' || m.id === 'household.laundry' || m.id.startsWith('energy.') || m.id.startsWith('smarthome.') ? <span className="badge ok">im Aufbau</span> : <span className="badge">Phase {m.phase}</span>}
              onClick={() => push({ kind: 'module', id: m.id })}
            />
          ))}
        </Section>
      )}
    </>
  );
}

export function ModulePlaceholder({ id }: { id: string }) {
  const { app, pop } = useApp();
  const m = app.registry.get(id);
  if (!m) return null;
  return (
    <>
      <TopBar title={m.name} large={false} onBack={pop} />
      <div className="tile breit" style={{ alignItems: 'center', textAlign: 'center', padding: 28 }}>
        <Icon name={m.area} size={40} color={`var(--c-${m.area})`} />
        <div style={{ fontSize: 20, fontWeight: 600 }}>{m.name}</div>
        <div className="muted">{m.description}</div>
        <span className="badge">{PHASE_NOTE(m.phase)}</span>
      </div>
      <p className="footnote">Das Modul ist im Modul-System registriert, kann in den Einstellungen ein- und ausgeschaltet werden und erhält seine Funktionen in der genannten Phase.</p>
    </>
  );
}
