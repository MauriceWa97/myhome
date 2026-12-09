import { useCallback, useEffect, useRef, useState } from 'react';
import { AppService } from '../app/appService';
import { ServiceCtx } from './useAppService';
import { AppCtx, type Route } from './AppContext';
import { Setup } from './screens/Setup';
import { Lock } from './screens/Lock';
import { Dashboard } from './screens/Dashboard';
import { AreaScreen, ModulePlaceholder } from './screens/Area';
import { TasksScreen } from './screens/Tasks';
import { LedgerScreen } from './screens/finance/LedgerScreen';
import { PlanningScreen } from './screens/finance/PlanningScreen';
import { ContractsScreen } from './screens/contracts/ContractsScreen';
import { DocumentsScreen } from './screens/documents/DocumentsScreen';
import { InsuranceScreen } from './screens/insurance/InsuranceScreen';
import { OrdersScreen } from './screens/orders/OrdersScreen';
import { WishlistScreen } from './screens/wishlist/WishlistScreen';
import { CalendarScreen } from './screens/calendar/CalendarScreen';
import { WasteScreen } from './screens/waste/WasteScreen';
import { InventoryScreen } from './screens/inventory/InventoryScreen';
import { WarrantyScreen } from './screens/warranty/WarrantyScreen';
import { ManualsScreen } from './screens/manuals/ManualsScreen';
import { MaintenanceScreen } from './screens/maintenance/MaintenanceScreen';
import { LeaseScreen } from './screens/lease/LeaseScreen';
import { MoveinScreen } from './screens/movein/MoveinScreen';
import { EmergencyScreen } from './screens/emergency/EmergencyScreen';
import { PantryScreen } from './screens/pantry/PantryScreen';
import { ShoppingScreen } from './screens/shopping/ShoppingScreen';
import { RecipesScreen } from './screens/recipes/RecipesScreen';
import { CleaningScreen } from './screens/cleaning/CleaningScreen';
import { LaundryScreen } from './screens/laundry/LaundryScreen';
import { EnergyScreen } from './screens/energy/EnergyScreen';
import { ClimateScreen } from './screens/climate/ClimateScreen';
import { DevicesScreen } from './screens/devices/DevicesScreen';
import { AutomationsScreen } from './screens/automations/AutomationsScreen';
import { AssistantScreen } from './screens/assistant/AssistantScreen';
import { DeviceValueBridge } from '../modules/devices/bridge';
import { Settings } from './screens/Settings';
import { QuickAdd } from './screens/QuickAdd';
import { SearchSheet } from './screens/Search';
import { Icon } from './components/Icon';
import { AREA_LABEL, type Area } from '../core/modules/types';
import { logger } from '../core/log';

const TABS: Area[] = ['uebersicht', 'finanzen', 'organisation', 'haushalt', 'zuhause'];

type Phase = { kind: 'laden' } | { kind: 'fehler'; message: string } | { kind: 'einrichten' } | { kind: 'gesperrt' } | { kind: 'offen' };

export function App({ updater }: { updater: { needRefresh: boolean; apply(): Promise<void> } }) {
  const [app, setApp] = useState<AppService | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'laden' });
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    AppService.start().then(
      async (a) => {
        setApp(a);
        setPhase((await a.isSetUp()) ? { kind: 'gesperrt' } : { kind: 'einrichten' });
      },
      (e: Error) => setPhase({ kind: 'fehler', message: e.message }),
    );
  }, []);

  // Automatische Sperre + Sichtschutz im App-Umschalter (SICHERHEITSKONZEPT.md §3)
  const hiddenAt = useRef<number | null>(null);
  useEffect(() => {
    if (!app) return;
    const onVis = () => {
      if (document.hidden) {
        hiddenAt.current = Date.now();
        setHidden(true);
        if (app.autoLockSeconds === 0 && app.session) { void app.lock(); setPhase({ kind: 'gesperrt' }); }
      } else {
        setHidden(false);
        if (app.session && hiddenAt.current && Date.now() - hiddenAt.current >= app.autoLockSeconds * 1000) {
          void app.lock();
          setPhase({ kind: 'gesperrt' });
        }
        hiddenAt.current = null;
      }
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onVis); };
  }, [app]);

  const onUnlocked = useCallback(async () => {
    if (!app) return;
    setPhase({ kind: 'offen' });
    try {
      await app.purgeExpired(30);
    } catch (e) {
      logger.error('start', 'nacharbeiten-fehlgeschlagen', (e as Error).message);
    }
  }, [app]);

  if (phase.kind === 'laden') return <div className="fullscreen"><div className="logo"><Icon name="zuhause" size={40} color="#fff" /></div><p className="center muted">MyHome wird geladen …</p></div>;
  if (phase.kind === 'fehler') return <div className="fullscreen"><h1>Start fehlgeschlagen</h1><p className="error">{phase.message}</p><button className="btn" onClick={() => location.reload()}>Neu laden</button></div>;
  if (!app) return null;

  return (
    <ServiceCtx.Provider value={app}>
      <div className={hidden ? 'hidden-content' : undefined} style={{ height: '100%' }}>
        {phase.kind === 'einrichten' && <Setup onDone={onUnlocked} />}
        {phase.kind === 'gesperrt' && <Lock onUnlocked={onUnlocked} />}
        {phase.kind === 'offen' && <Shell app={app} updater={updater} onLock={() => { void app.lock(); setPhase({ kind: 'gesperrt' }); }} />}
      </div>
    </ServiceCtx.Provider>
  );
}

function Shell({ app, onLock, updater }: { app: AppService; onLock: () => void; updater: { needRefresh: boolean; apply(): Promise<void> } }) {
  const [tab, setTabState] = useState<Area>('uebersicht');
  const [stack, setStack] = useState<Route[]>([]);
  const [tick, setTick] = useState(0);
  const [toastMsg, setToast] = useState<string | null>(null);
  const [quick, setQuick] = useState(false);
  const [searchOpen, setSearch] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(() => {
    setTick((t) => t + 1);
    app.refreshNotices().then(() => setTick((t) => t + 1), () => undefined);
  }, [app]);
  useEffect(() => { refresh(); }, [refresh]); // Hinweise nach dem Entsperren auswerten
  // Gerätewerte → Zähler und Raumklima (8.4)
  useEffect(() => {
    if (!app.registry.isEnabled('smarthome.devices')) return;
    const bridge = new DeviceValueBridge(app.devices, app.meters, app.registry.isEnabled('energy.climate') ? app.climate : null, app.dataspace);
    return app.events.on(async (e) => { if (e.type === 'device.state' && (await bridge.handle(e))) refresh(); });
  }, [app, refresh, app.dataspace]);
  // Automatisierungen laufen nur bei geöffneter, entsperrter App (SMART-HOME-KONZEPT §7)
  useEffect(() => {
    if (!app.registry.isEnabled('smarthome.automations')) return;
    const report = (runs: { result: string }[]) => { if (runs.length) refresh(); };
    const off = app.events.on(async (e) => { if (e.type === 'device.state') report(await app.automations.onDeviceState(e)); });
    const t = setInterval(() => { app.automations.onTime(new Date()).then(report, (e: Error) => logger.error('automation', 'zeitlauf-fehlgeschlagen', e.message)); }, 20_000);
    return () => { off(); clearInterval(t); };
  }, [app, refresh]);
  const toast = useCallback((m: string) => { setToast(m); setTimeout(() => setToast(null), 3500); }, []);
  const setTab = (a: Area) => { setTabState(a); setStack([]); mainRef.current?.scrollTo(0, 0); };
  const push = (r: Route) => { setStack((s) => [...s, r]); mainRef.current?.scrollTo(0, 0); };
  const pop = () => setStack((s) => s.slice(0, -1));

  // Tabs ohne aktive Module ausblenden (außer Übersicht)
  const visibleTabs = TABS.filter((t) => t === 'uebersicht' || app.registry.all().some((m) => m.area === t && app.registry.isEnabled(m.id)));
  const top = stack[stack.length - 1];

  let content;
  if (top?.kind === 'settings') content = <Settings page={top.page} />;
  else if (top?.kind === 'module') content = top.id === 'org.tasks' ? <TasksScreen /> : top.id === 'finance.ledger' ? <LedgerScreen /> : top.id === 'finance.planning' ? <PlanningScreen /> : top.id === 'contracts.contracts' ? <ContractsScreen /> : top.id === 'core.documents' ? <DocumentsScreen /> : top.id === 'contracts.insurance' ? <InsuranceScreen /> : top.id === 'org.orders' ? <OrdersScreen /> : top.id === 'org.wishlist' ? <WishlistScreen /> : top.id === 'org.calendar' ? <CalendarScreen /> : top.id === 'org.waste' ? <WasteScreen /> : top.id === 'home.inventory' ? <InventoryScreen /> : top.id === 'home.warranty' ? <WarrantyScreen /> : top.id === 'home.manuals' ? <ManualsScreen /> : top.id === 'home.maintenance' ? <MaintenanceScreen /> : top.id === 'home.lease' ? <LeaseScreen /> : top.id === 'home.movein' ? <MoveinScreen /> : top.id === 'home.emergency' ? <EmergencyScreen /> : top.id === 'household.pantry' ? <PantryScreen /> : top.id === 'household.shopping' ? <ShoppingScreen /> : top.id === 'household.recipes' ? <RecipesScreen /> : top.id === 'household.cleaning' ? <CleaningScreen /> : top.id === 'household.laundry' ? <LaundryScreen /> : top.id === 'energy.climate' ? <ClimateScreen /> : top.id === 'smarthome.devices' ? <DevicesScreen /> : top.id === 'smarthome.automations' ? <AutomationsScreen /> : top.id === 'core.assistant' ? <AssistantScreen /> : top.id === 'energy.power' || top.id === 'energy.water' ? <EnergyScreen moduleId={top.id} /> : <ModulePlaceholder id={top.id} />;
  else content = tab === 'uebersicht' ? <Dashboard /> : <AreaScreen area={tab} />;

  return (
    <AppCtx.Provider value={{ app, tick, refresh, toast, tab, setTab, push, pop, openSearch: () => setSearch(true), lockNow: onLock }}>
      <div className={`app ${app.dataspace === 'simulation' ? 'simulation' : ''}`}>
        {app.dataspace === 'simulation' && <div className="sim-banner" role="status">SIMULATION – keine persönlichen Daten</div>}
        <main className="main" ref={mainRef}>
          {updater.needRefresh && (
            <div className="tile breit" style={{ minHeight: 0, marginBottom: 12 }}>
              <b>Update verfügbar</b>
              <span className="small muted">Vor dem Update wird automatisch eine lokale Sicherungskopie angelegt.</span>
              <button className="btn" onClick={async () => { await app.snapshot('vor-update'); await updater.apply(); }}>Jetzt aktualisieren</button>
            </div>
          )}
          {content}
        </main>
        <button className="fab" aria-label="Schnellerfassung" onClick={() => setQuick(true)}><Icon name="plus" size={28} /></button>
        <nav className="tabbar" aria-label="Hauptbereiche">
          {visibleTabs.map((t) => (
            <button key={t} className={`tab ${tab === t && stack.length === 0 ? 'active' : tab === t ? 'active' : ''}`} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>
              <Icon name={t} size={25} />
              {AREA_LABEL[t]}
            </button>
          ))}
        </nav>
        {quick && <QuickAdd onClose={() => setQuick(false)} />}
        {searchOpen && <SearchSheet onClose={() => setSearch(false)} />}
        {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      </div>
    </AppCtx.Provider>
  );
}
