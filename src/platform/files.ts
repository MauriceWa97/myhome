/** Datei speichern: auf dem iPhone über das Teilen-Blatt („In Dateien sichern“), sonst Download. */
export async function saveFile(bytes: Uint8Array, name: string, mime = 'application/octet-stream'): Promise<'geteilt' | 'heruntergeladen' | 'abgebrochen'> {
  const file = new File([bytes as BlobPart], name, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return 'geteilt';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'abgebrochen';
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'heruntergeladen';
}

export function pickFile(accept?: string, capture?: 'environment'): Promise<File | null> {
  return new Promise((resolve) => {
    // Im DOM verankert, damit der Browser das Element bis zur Auswahl nicht verwirft.
    const input = document.createElement('input');
    input.type = 'file';
    input.hidden = true;
    if (accept) input.accept = accept;
    if (capture) input.setAttribute('capture', capture);
    let settled = false;
    const done = (f: File | null) => { if (settled) return; settled = true; input.remove(); resolve(f); };
    input.onchange = () => done(input.files?.[0] ?? null);
    // Einige Browser (u. a. Chrome bei abgefangenem Dateidialog) melden „cancel“ vor „change“.
    input.oncancel = () => setTimeout(() => done(input.files?.[0] ?? null), 1000);
    document.body.appendChild(input);
    input.click();
  });
}
