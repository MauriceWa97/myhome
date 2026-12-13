/**
 * iOS-Home-Bildschirm-App: Bei manchen iOS-Versionen ist das Layout-Fenster um die Höhe der Statusleiste zu kurz
 * (window.innerHeight = Bildschirm − Statusleiste), obwohl die App bis unter die Statusleiste gezeichnet wird. Unten
 * bleibt dann ein schwarzer Streifen, und alles mit `bottom: 0` (Tab-Leiste, Knopf, Blätter) sitzt zu hoch.
 * Wir messen die Lücke und setzen sie als CSS-Variable --gap-b; die Stile verlängern damit nach unten.
 */
export function measureGap(o: { standalone: boolean; innerHeight: number; innerWidth: number; screenW: number; screenH: number }): number {
  if (!o.standalone) return 0;
  const portrait = o.innerHeight >= o.innerWidth;
  const full = portrait ? Math.max(o.screenW, o.screenH) : Math.min(o.screenW, o.screenH);
  const gap = Math.round(full - o.innerHeight);
  // Nur die bekannte Größenordnung (Statusleiste/Dynamic Island 20–60 pt); alles andere ist z. B. die Tastatur.
  return gap >= 15 && gap <= 70 ? gap : 0;
}

export function installViewportFix() {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  const apply = () => {
    const gap = measureGap({ standalone, innerHeight: window.innerHeight, innerWidth: window.innerWidth, screenW: screen.width, screenH: screen.height });
    document.documentElement.style.setProperty('--gap-b', `${gap}px`);
    document.documentElement.dataset.gapB = String(gap);
  };
  apply();
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => setTimeout(apply, 300));
  // iOS-Fehler: Nach dem Schließen der Tastatur bleibt die Ansicht verschoben, feste Elemente „hängen“.
  // Wenn kein Eingabefeld mehr aktiv ist, Ansicht zurücksetzen.
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (!a || !['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName)) { window.scrollTo(0, 0); apply(); }
    }, 80);
  });
}
