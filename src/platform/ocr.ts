/**
 * Texterkennung auf dem Gerät (E-13, Tesseract.js, Apache-2.0). Programm und deutsche Sprachdaten
 * kommen ausschließlich vom eigenen Hosting (`ocr/`) und werden erst beim ersten Aufruf geladen.
 * Es werden keine Bilddaten übertragen.
 */
export interface OcrResult { text: string; confidence: number; ms: number }
type Progress = (status: string, progress: number) => void;

const STATUS: Record<string, string> = {
  'loading tesseract core': 'Lade Texterkennung',
  'loading language traineddata': 'Lade deutsche Sprachdaten',
  'initializing api': 'Starte',
  'recognizing text': 'Erkenne Text',
};

export function cleanOcrText(raw: string, max = 5000): string {
  return raw.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 1).join('\n').slice(0, max);
}

export async function recognizeText(image: Blob, onProgress?: Progress): Promise<OcrResult> {
  const t0 = performance.now();
  const { createWorker } = await import('tesseract.js');
  const base = new URL('./ocr/', document.baseURI).href;
  const worker = await createWorker('deu', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: base,
    langPath: `${base}lang`,
    workerBlobURL: false,
    gzip: true,
    cacheMethod: 'none',
    logger: (m: { status: string; progress: number }) => onProgress?.(STATUS[m.status] ?? m.status, m.progress),
  });
  try {
    const { data } = await worker.recognize(image);
    return { text: cleanOcrText(data.text), confidence: Math.round(data.confidence), ms: Math.round(performance.now() - t0) };
  } finally {
    await worker.terminate();
  }
}
