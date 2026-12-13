import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './ui/App';
import './ui/styles.css';
import { installViewportFix } from './platform/viewportFix';

installViewportFix();

function Root() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [update, setUpdate] = useState<((reload?: boolean) => Promise<void>) | null>(null);
  useEffect(() => {
    // Updates werden nicht automatisch eingespielt, sondern erst nach Bestätigung.
    const fn = registerSW({
      onNeedRefresh: () => setNeedRefresh(true),
      // Home-Bildschirm-Apps laden selten neu: beim Zurückkehren in die App nach Updates sehen (eingespielt wird weiter erst nach Bestätigung).
      onRegisteredSW: (_url, r) => {
        if (!r) return;
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void r.update().catch(() => {}); });
      },
    });
    setUpdate(() => fn);
  }, []);
  return <App updater={{ needRefresh, apply: async () => { await update?.(true); } }} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
