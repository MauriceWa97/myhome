import type { Route } from './AppContext';
import { openContractNext } from './screens/contracts/ContractsScreen';
import { openOrderNext } from './screens/orders/OrdersScreen';
import { openDocumentNext } from './screens/documents/DocumentsScreen';
import { openWishNext } from './screens/wishlist/WishlistScreen';
import { openTaskNext } from './screens/Tasks';
import { openItemNext } from './screens/inventory/InventoryScreen';
import { openCoverageNext } from './screens/warranty/WarrantyScreen';
import { openLogNext, openPlanNext } from './screens/maintenance/MaintenanceScreen';
import { openStockNext } from './screens/pantry/PantryScreen';

const OPEN_NEXT: Record<string, (id: string) => void> = { con_contract: openContractNext, ord_order: openOrderNext, document: openDocumentNext, wish_item: openWishNext, task: openTaskNext, item: openItemNext, war_coverage: openCoverageNext, war_guarantee: openCoverageNext, war_statutory: openCoverageNext, mnt_plan: openPlanNext, mnt_log: openLogNext, pan_stock: openStockNext };

/** Öffnet einen Eintrag eines anderen Moduls (sofern das Modul eine Direkt-Ansicht kennt, sonst dessen Liste). */
export function openEntity(push: (r: Route) => void, type: string, id: string, module: string) {
  OPEN_NEXT[type]?.(id);
  push({ kind: 'module', id: type === 'document' ? 'core.documents' : type === 'task' ? 'org.tasks' : type === 'item' ? 'home.inventory' : module });
}
