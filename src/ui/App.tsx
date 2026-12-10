import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AppService } from '../app/appService';
import { ServiceCtx } from './useAppService';
import { AppCtx, type Route } from './AppContext';
import { Setup } from './screens/Setup';
import { Lock } from './screens/Lock';
import { Dashboard } from './screens/Dashboard';
import { AreaScreen, ModulePlaceholder } from './screens/Area';
import { AssistantScreen } from './screens/assistant/AssistantScreen';
import { DeviceValueBridge } from '../modules/devices/bridge';
import { QuickAdd } from './screens/QuickAdd';
import { QuickLinkSheet } from './screens/QuickLink';
import { parseQuickLink, type QuickIntent } from '../core/quickLink';
import { localToday } from './components/common';
import { SearchSheet } from './screens/Search';
import { Icon } from './components/Icon';
import { AREA_LABEL, type Area } from '../core/modules/types';
import { logger } from '../core/log';

// Modul-Bildschirme werden erst beim Öffnen geladen (kleinerer Start-Download); der Service Worker hält sie offline vor.
const LedgerScreen = lazy(() => import('./screens/finance/LedgerScreen').then((m) => ({ default: m.LedgerScreen })));
const PlanningScreen = lazy(() => import('./screens/finance/PlanningScreen').then((m) => ({ default: m.PlanningScreen })));
const ContractsScreen = lazy(() => import('./screens/contracts/ContractsScreen').then((m) => ({ default: m.ContractsScreen })));
const DocumentsScreen = lazy(() => import('./screens/documents/DocumentsScreen').then((m) => ({ default: m.DocumentsScreen })));
const InsuranceScreen = lazy(() => import('./screens/insurance/InsuranceScreen').then((m) => ({ default: m.InsuranceScreen })));
const OrdersScreen = lazy(() => import('./screens/orders/OrdersScreen').then((m) => ({ default: m.OrdersScreen })));
const WishlistScreen = lazy(() => import('./screens/wishlist/WishlistScreen').then((m) => ({ default: m.WishlistScreen })));
const CalendarScreen = lazy(() => import('./screens/calendar/CalendarScreen').then((m) => ({ default: m.CalendarScreen })));
const WasteScreen = lazy(() => import('./screens/waste/WasteScreen').then((m) => ({ default: m.WasteScreen })));
const InventoryScreen = lazy(() => import('./screens/inventory/InventoryScreen').then((m) => ({ default: m.InventoryScreen })));
const WarrantyScreen = lazy(() => import('./screens/warranty/WarrantyScreen').then((m) => ({ default: m.WarrantyScreen })));
const ManualsScreen = lazy(() => import('./screens/manuals/ManualsScreen').then((m) => ({ default: m.ManualsScreen })));
const MaintenanceScreen = lazy(() => import('./screens/maintenance/MaintenanceScreen').then((m) => ({ default: m.MaintenanceScreen })));
const LeaseScreen = lazy(() => import('./screens/lease/LeaseScreen').then((m) => ({ default: m.LeaseScreen })));
const MoveinScreen = lazy(() => import('./screens/movein/MoveinScreen').then((m) => ({ default: m.MoveinScreen })));
const EmergencyScreen = lazy(() => import('./screens/emergency/EmergencyScreen').then((m) => ({ default: m.EmergencyScreen })));
const PantryScreen = lazy(() => import('./screens/pantry/PantryScreen').then((m) => ({ default: m.PantryScreen })));
const ShoppingScreen = lazy(() => import('./screens/shopping/ShoppingScreen').then((m) => ({ default: m.ShoppingScreen })));
const RecipesScreen = lazy(() => import('./screens/recipes/RecipesScreen').then((m) => ({ default: m.RecipesScreen })));
const CleaningScreen = lazy(() => import('./screens/cleaning/CleaningScreen').then((m) => ({ default: m.CleaningScreen })));
const LaundryScreen = lazy(() => import('./screens/laundry/LaundryScreen').then((m) => ({ default: m.LaundryScreen })));
const EnergyScreen = lazy(() => import('./screens/energy/EnergyScreen').then((m) => ({ default: m.EnergyScreen })));
const ClimateScreen = lazy(() => import('./screens/climate/ClimateScreen').then((m) => ({ default: m.ClimateScreen })));
const DevicesScreen = lazy(() => import('./screens/devices/DevicesScreen').then((m) => ({ default: m.DevicesScreen })));
const AutomationsScreen = lazy(() => import('./screens/automations/AutomationsScreen').then((m) => ({ default: m.AutomationsScreen })));
const Settings = lazy(() => import('./screens/Settings').then((m) => ({ default: m.Settings })));
const TasksScreen = lazy(() => import('./screens/Tasks').then((m) => ({ default: m.TasksScreen })));

const TABS: Area[] = ['uebersicht', 'finanzen', 'organisation', 'haushalt', 'zuhause'];

type Phase = { kind: 'laden' } | { kind: 'fehler'; message: string } | { kind: 'einrichten' } | { kind: 'gesperrt' } | { kind: 'offen' };

export function App({ updater }: { updater: { needRefresh: boolean; apply(): Promise<void> } }) {
  const [app, setApp] = useState<AppService | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'laden' });
  const [hidden, setHidden] = useState(false);
  // Schnellerfassung per Link (10.1): Anker lesen, sofort aus der Adresse entfernen, erst nach dem Entsperren anzeigen.
  const [link, setLink] = useState<{ intent: QuickIntent | null; error: string | null; handover?: string | null } | null>(null);
  useEffect(() => {
    const read = () => {
      if (!location.hash.startsWith('#/neu')) return;
      // Übergabe Safari → App (11.3): derselbe Befehl als Text für die Zwischenablage
      const handover = `myhome:${location.hash.replace(/^#\/neu\??/, '')}`;
      try { setLink({ intent: parseQuickLink(location.hash, localToday()), error: null, handover }); }
      catch (e) { setLink({ intent: null, error: (e as Error).message }); }
      history.replaceState(null, '', location.pathname + location.search);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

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
        // Sicherung beim Verlassen (11.1) – nur wenn nicht sofort gesperrt wird; iOS kann sie abbrechen.
        else if (app.session && app.dataspace === 'produktiv') void app.runAutoBackup('verlassen');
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
        {phase.kind === 'einrichten' && <Setup onDone={onUnlocked} fromLink={!!link} handover={link?.intent && link.intent.typ !== 'test' ? link.handover ?? null : null} />}
        {phase.kind === 'gesperrt' && <Lock onUnlocked={onUnlocked} />}
        {phase.kind === 'gesperrt' && link && <p className="center small muted" role="status" style={{ position: 'fixed', bottom: 24, left: 16, right: 16 }}>Nach dem Entsperren öffnet sich die Schnellerfassung aus dem Link.</p>}
        {phase.kind === 'offen' && <Shell app={app} updater={updater} link={link} onLinkDone={() => setLink(null)} onLock={() => { void app.lock(); setPhase({ kind: 'gesperrt' }); }} />}
      </div>
    </ServiceCtx.Provider>
  );
}

function Shell({ app, onLock, updater, link, onLinkDone }: { app: AppService; onLock: () => void; updater: { needRefresh: boolean; apply(): Promise<void> }; link: { intent: QuickIntent | null; error: string | null } | null; onLinkDone: () => void }) {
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
  // Automatische Sicherungen (11.1): beim Öffnen (wenn fällig) und nach Änderungen, nur solange entsperrt.
  useEffect(() => {
    const start = setTimeout(() => { void app.runAutoBackup('start').then((done) => { if (done) refresh(); }); }, 4000);
    const t = setInterval(() => { void app.runAutoBackup('aenderung'); }, 5 * 60_000);
    return () => { clearTimeout(start); clearInterval(t); };
  }, [app, refresh]);
  // Erinnerungen (11.2): fällige Anlässe in die Mitteilungszentrale, solange MyHome geöffnet ist.
  useEffect(() => {
    let alive = true;
    const check = () => app.checkReminders().then((fresh) => {
      // Kein Einblenden über laufende Eingaben: die Glocke in der Übersicht zeigt die Anzahl.
      if (alive && fresh.length) setTick((t) => t + 1);
    }, (e: Error) => logger.error('erinnerungen', 'pruefen-fehlgeschlagen', e.message));
    const first = setTimeout(check, 2500);
    const t = setInterval(() => {
      void check();
      // Anwesenheit (11.7): wartende Meldungen nach Ablauf der Verzögerung übernehmen
      app.presence.tick().then((changed) => { if (alive && changed) setTick((x) => x + 1); }, () => undefined);
    }, 60_000);
    return () => { alive = false; clearTimeout(first); clearInterval(t); };
  }, [app, app.dataspace]);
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
          <Suspense fallback={<p className="muted center" role="status">Wird geladen …</p>}>{content}</Suspense>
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
        {link?.intent && <QuickLinkSheet intent={link.intent} onClose={onLinkDone} />}
        {link?.error && <LinkError message={link.error} onClose={onLinkDone} />}
        {searchOpen && <SearchSheet onClose={() => setSearch(false)} />}
        {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      </div>
    </AppCtx.Provider>
  );
}

function LinkError({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Link nicht lesbar">
        <h2>Link nicht lesbar</h2>
        <p>{message}. Es wurde nichts gespeichert. Das Format steht unter Einstellungen → iPhone-Integration.</p>
        <button className="btn" onClick={onClose}>OK</button>
      </div>
    </div>
  );
}
