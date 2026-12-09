/**
 * Barcode-Erkennung auf dem Gerät (E-15, zxing-wasm, MIT). Safari kennt keine BarcodeDetector-API.
 * Die WebAssembly-Datei wird mit der App ausgeliefert (kein CDN) und erst beim ersten Scan geladen.
 * Es werden keine Bilder und keine Barcodes übertragen; Produktdaten werden nicht abgefragt.
 */
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

type Reader = typeof import('zxing-wasm/reader');
let mod: Promise<Reader> | null = null;

function reader(): Promise<Reader> {
  mod ??= import('zxing-wasm/reader').then((m) => {
    m.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? new URL(wasmUrl, document.baseURI).href : prefix + path) } });
    return m;
  });
  return mod;
}

/** Prüfziffer nach GS1 (EAN-8, EAN-13, UPC-A, GTIN-14). */
export function validGtin(code: string): boolean {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  const d = code.split('').map(Number);
  const check = d.pop()!;
  const sum = d.reverse().reduce((s, x, i) => s + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** Liest Handels-Barcodes (EAN/UPC) aus einem Bild oder Kamerabild. Gibt nur gültige Codes zurück. */
export async function readRetailBarcode(input: Blob | ImageData): Promise<string | null> {
  const { readBarcodes } = await reader();
  const res = await readBarcodes(input, { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, maxNumberOfSymbols: 1 });
  const hit = res.find((r) => r.isValid && /^\d+$/.test(r.text));
  return hit ? hit.text : null;
}

/** Lädt die Erkennung vorab (z. B. beim Öffnen des Scanners). */
export function warmUpBarcode(): Promise<unknown> { return reader(); }
