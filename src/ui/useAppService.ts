import { createContext, useContext } from 'react';
import type { AppService } from '../app/appService';

export const ServiceCtx = createContext<AppService | null>(null);
export function useAppService(): AppService {
  const s = useContext(ServiceCtx);
  if (!s) throw new Error('AppService fehlt');
  return s;
}
