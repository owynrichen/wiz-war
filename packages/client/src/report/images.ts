// Images the player attaches to a problem report (wiz-war-l49): downscaled to at most MAX_SIDE px and re-encoded as
// JPEG in the browser, which drops EXIF, GPS and every other metadata; stripJpegMetadata makes sure of it. The server
// checks them again by magic bytes and size (packages/server/src/reports.ts).

export const MAX_ATTACHMENTS = 2;
export const MAX_SIDE = 1600;
/** what the server accepts for one attachment, decoded */
export const MAX_ATTACHMENT_BYTES = 1024 * 1024;

/** The size an image of w x h is drawn at so that neither side is over `max`. */
export function fitWithin(w: number, h: number, max = MAX_SIDE): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** A JPEG without its metadata segments (APP1-APP15: EXIF, GPS, XMP, ICC; and comments); APP0 (JFIF) is kept. */
export function stripJpegMetadata(b: Uint8Array): Uint8Array {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return b;
  const keep: [number, number][] = [[0, 2]];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xda) break;
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
    if (!((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe)) keep.push([i, end]);
    i = end;
  }
  keep.push([i, b.length]);
  const out = new Uint8Array(keep.reduce((n, [s, e]) => n + e - s, 0));
  let o = 0;
  for (const [s, e] of keep) {
    out.set(b.subarray(s, e), o);
    o += e - s;
  }
  return out;
}

const toDataUrl = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(s)}`;
};

/** A picked file (any image the browser can decode, iOS HEIC included on Safari) as a small, metadata-free JPEG
 * data URL; null when it can't be read or stays too big. */
export async function prepareAttachment(file: File): Promise<string | null> {
  try {
    // createImageBitmap applies the EXIF orientation, so the picture stays upright once the EXIF is gone
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    let side = MAX_SIDE;
    for (let q = 0.85; q > 0.4; q -= 0.15, side = Math.round(side * 0.8)) {
      const { w, h } = fitWithin(bmp.width, bmp.height, side);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', q));
      if (!blob) return null;
      const bytes = stripJpegMetadata(new Uint8Array(await blob.arrayBuffer()));
      if (bytes.length <= MAX_ATTACHMENT_BYTES) return toDataUrl(bytes);
    }
    return null;
  } catch {
    return null;
  }
}
