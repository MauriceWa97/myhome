import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export function TopBar({ title, large = true, onBack, backLabel = 'Zurück', right }: { title: string; large?: boolean; onBack?: () => void; backLabel?: string; right?: ReactNode }) {
  return (
    <div className="topbar">
      {onBack && (
        <button className="back" onClick={onBack} aria-label={backLabel}>
          <Icon name="back" size={22} /> {backLabel}
        </button>
      )}
      {large ? <h1>{title}</h1> : <h2>{title}</h2>}
      {right ?? (onBack ? <span style={{ width: 80 }} /> : null)}
    </div>
  );
}

export function Section({ title, footer, children }: { title?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {title && <div className="section-title">{title}</div>}
      <div className="group">{children}</div>
      {footer && <div className="footnote">{footer}</div>}
    </section>
  );
}

export function Row({ icon, color, title, sub, right, onClick, chevron }: { icon?: string; color?: string; title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void; chevron?: boolean }) {
  const content = (
    <>
      {icon && <span className="dot" style={{ background: color ?? 'var(--bg-3)' }}><Icon name={icon} size={18} /></span>}
      <span className="grow">
        <div className="title">{title}</div>
        {sub && <div className="sub">{sub}</div>}
      </span>
      {right}
      {(chevron ?? !!onClick) && <span className="chev"><Icon name="chevron" size={18} /></span>}
    </>
  );
  return onClick ? <button className="row" onClick={onClick}>{content}</button> : <div className="row">{content}</div>;
}

export function Sheet({ onClose, children, label }: { onClose: () => void; children: ReactNode; label: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  // Nach unten wischen am Griff schließt die Maske (wie bei iOS-Blättern).
  const startY = useRef<number | null>(null);
  const [drag, setDrag] = useState(0);
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()} style={drag ? { transform: `translateY(${drag}px)` } : undefined}>
        <div className="sheet-head"
          onTouchStart={(e) => { startY.current = e.touches[0]?.clientY ?? null; }}
          onTouchMove={(e) => { if (startY.current !== null) setDrag(Math.max(0, (e.touches[0]?.clientY ?? 0) - startY.current)); }}
          onTouchEnd={() => { const d = drag; startY.current = null; setDrag(0); if (d > 80) onClose(); }}>
          <div className="grabber" />
          <button type="button" className="sheet-close" aria-label="Maske schließen" onClick={onClose}><Icon name="close" size={18} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Lädt asynchrone Daten neu, wenn sich deps ändern. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: Error | undefined; loading: boolean } {
  const [state, set] = useState<{ data?: T; error?: Error; loading: boolean }>({ loading: true });
  useEffect(() => {
    let alive = true;
    set((s) => ({ ...s, loading: true }));
    fn().then((data) => alive && set({ data, loading: false }), (error: Error) => alive && set({ error, loading: false }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data: state.data, error: state.error, loading: state.loading };
}

export const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = iso.length === 10 ? new Date(iso + 'T12:00:00') : new Date(iso);
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
