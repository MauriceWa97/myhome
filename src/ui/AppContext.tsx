import { createContext, useContext } from 'react';
import type { AppService } from '../app/appService';
import type { Area } from '../core/modules/types';

export type Route =
  | { kind: 'module'; id: string }
  | { kind: 'settings'; page?: string };

export interface Ctx {
  app: AppService;
  tick: number; // erhöht sich nach Datenänderungen → Neuladen
  refresh(): void;
  toast(msg: string): void;
  tab: Area;
  setTab(a: Area): void;
  push(r: Route): void;
  pop(): void;
  openSearch(): void;
  lockNow(): void;
}

export const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error('AppCtx fehlt');
  return c;
}
