/**
 * Fotos vor dem Speichern verkleinern und neu kodieren (JPEG).
 * Nebeneffekt gewollt: Metadaten wie GPS-Ort und Kamerainfos (EXIF) werden entfernt.
 */
export const MAX_IMAGE_EDGE = 2400;
const REENCODE = new Set(['image/jpeg', 'image/heic', 'image/heif', 'image/webp']);

export async function prepareImage(file: Blob, opts: { maxEdge?: number; quality?: number } = {}): Promise<{ bytes: Uint8Array; mime: string; changed: boolean }> {
  const original = async () => ({ bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, changed: false });
  if (!REENCODE.has(file.type) && !(file.type === 'image/png' && file.size > 3 * 1024 * 1024)) return original();
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return original(); // Format vom Browser nicht lesbar: unverändert speichern
  }
  const max = opts.maxEdge ?? MAX_IMAGE_EDGE;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) { bmp.close(); return original(); }
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', opts.quality ?? 0.85));
  canvas.width = canvas.height = 0;
  if (!blob) return original();
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/jpeg', changed: true };
}
