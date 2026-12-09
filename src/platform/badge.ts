/**
 * App-Kennzeichen (Badging API). Auf dem iPhone nur in der Home-Bildschirm-App (ab iOS 16.4) und nur,
 * wenn Mitteilungen erlaubt sind. Es wird keine Mitteilung gesendet und kein Dienst angesprochen.
 */
type Nav = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
const nav = () => (typeof navigator === 'undefined' ? null : (navigator as Nav));

export function badgeSupported(): boolean {
  const n = nav();
  return !!n && typeof n.setAppBadge === 'function';
}
export function badgePermission(): NotificationPermission | 'nicht-unterstuetzt' {
  if (typeof Notification === 'undefined') return 'nicht-unterstuetzt';
  return Notification.permission;
}
/** Fragt die Erlaubnis an (nur aus einer Nutzeraktion aufrufen). */
export async function requestBadgePermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  return (await Notification.requestPermission()) === 'granted';
}
export async function setBadge(count: number): Promise<void> {
  const n = nav();
  if (!n?.setAppBadge) return;
  try {
    if (count > 0) await n.setAppBadge(count);
    else await n.clearAppBadge?.();
  } catch { /* Kennzeichen ist nur Komfort */ }
}
