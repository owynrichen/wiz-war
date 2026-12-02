// Texture size cap for the 3D board (wiz-war-8ew.47). Low quality (phones, weak devices) halves anything over
// 1024 px, which quarters its GPU memory: the sector boards, the table wood and the artifact atlas are 2048 px
// paintings, far more than a phone's 1x canvas can show. Resizing keeps the painted look (no block compression).
import * as THREE from 'three';

/** The longest side a texture may have; set by the board from its quality tier before anything loads. */
export const textureCap = { max: 4096 };
const done = new WeakSet<THREE.Texture>();

type Sized = { width?: number; height?: number };

/** Shrinks a texture's image to the cap (once per texture). */
export function capTexture(t: THREE.Texture | null | undefined): void {
  if (!t || done.has(t) || (t as THREE.CompressedTexture).isCompressedTexture) return;
  const img = t.image as Sized | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  const max = textureCap.max;
  if (!w || !h || Math.max(w, h) <= max || typeof document === 'undefined') return;
  done.add(t);
  const s = max / Math.max(w, h);
  const c = document.createElement('canvas');
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  const g = c.getContext('2d');
  if (!g) return;
  g.imageSmoothingQuality = 'high';
  g.drawImage(t.image as CanvasImageSource, 0, 0, c.width, c.height);
  t.image = c;
  t.needsUpdate = true;
}

/** Caps every texture on an object's materials. */
export function capTextures(object: THREE.Object3D): void {
  if (textureCap.max >= 4096) return;
  object.traverse((o) => {
    for (const m of [(o as THREE.Mesh).material].flat()) {
      if (!m) continue;
      for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) capTexture(v as THREE.Texture);
    }
  });
}
