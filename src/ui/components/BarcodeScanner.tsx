import { useEffect, useRef, useState } from 'react';
import { Sheet } from './common';

/**
 * Kamera-Scanner für Handels-Barcodes. Nutzt die Rückkamera (getUserMedia) und liest alle 300 ms ein Bild aus.
 * Fallback: Foto aufnehmen bzw. Bild wählen. Alles bleibt auf dem Gerät.
 */
export function BarcodeScanner({ onResult, onClose }: { onResult: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState('Starte Kamera …');
  const [camera, setCamera] = useState(true);
  const done = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const canvas = document.createElement('canvas');
    async function start() {
      const bc = await import('../../platform/barcode');
      void bc.warmUpBarcode();
      if (!navigator.mediaDevices?.getUserMedia) { setCamera(false); setStatus('Keine Kamera verfügbar. Fotografiere den Barcode stattdessen.'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      } catch {
        setCamera(false); setStatus('Kein Kamerazugriff. Erlaube die Kamera in den iPhone-Einstellungen oder fotografiere den Barcode.'); return;
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      setStatus('Halte den Barcode in den Rahmen.');
      const tick = async () => {
        if (stopped || done.current) return;
        if (v.videoWidth) {
          // mittleren Streifen auswerten: schneller und weniger Fehlerkennungen
          const w = v.videoWidth, h = Math.round(v.videoHeight * 0.5), y = Math.round(v.videoHeight * 0.25);
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
          ctx.drawImage(v, 0, y, w, h, 0, 0, w, h);
          try {
            const code = await bc.readRetailBarcode(ctx.getImageData(0, 0, w, h));
            if (code && !done.current) { done.current = true; navigator.vibrate?.(50); onResult(code); return; }
          } catch { /* nächstes Bild */ }
        }
        timer = setTimeout(() => void tick(), 300);
      };
      void tick();
    }
    void start();
    return () => { stopped = true; if (timer) clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onResult]);

  async function fromPhoto(f: File | undefined) {
    if (!f) return;
    setStatus('Lese Barcode …');
    const { readRetailBarcode } = await import('../../platform/barcode');
    const code = await readRetailBarcode(f).catch(() => null);
    if (code) { done.current = true; onResult(code); } else setStatus('Kein Barcode erkannt. Versuche es näher und ohne Spiegelung.');
  }

  return (
    <Sheet label="Barcode scannen" onClose={onClose}>
      {camera && (
        <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', background: '#000' }}>
          <video ref={video} playsInline muted style={{ width: '100%', display: 'block' }} aria-label="Kamerabild" />
          <div aria-hidden style={{ position: 'absolute', left: '8%', right: '8%', top: '25%', bottom: '25%', border: '2px solid var(--accent)', borderRadius: 8 }} />
        </div>
      )}
      <p className="small" role="status">{status}</p>
      <label className="btn secondary" style={{ textAlign: 'center' }}>
        Barcode fotografieren
        <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => void fromPhoto(e.target.files?.[0])} />
      </label>
      <p className="footnote">Die Erkennung läuft auf dem iPhone. Es werden keine Bilder oder Barcodes übertragen.</p>
    </Sheet>
  );
}
