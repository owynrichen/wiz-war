// Texture size cap for the 3D board (wiz-war-8ew.47). Low quality (phones, weak devices) halves anything over
// 1024 px, which quarters its GPU memory: the sector boards, the table wood and the artifact atlas are 2048 px
// paintings, far more than a phone's 1x canvas can show. Resizing keeps the painted look (no block compression).
import * as THREE from 'three';

/** The longest side a texture may have; set by the board from its quality tier before anything loads. */
export const textureCap = { max: 4096 };
// capped canvases by source image, so textures that share an image (clones, a map and its copy) share one copy
const capped = new WeakMap<object, HTMLCanvasElement>();

type Sized = { width?: number; height?: number };

/** Shrinks a texture's image to the cap (once per texture). */
export function capTexture(t: THREE.Texture | null | undefined): void {
  if (!t || (t as THREE.CompressedTexture).isCompressedTexture) return;
  const img = t.image as Sized | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  const max = textureCap.max;
  if (!w || !h || Math.max(w, h) <= max || typeof document === 'undefined') return;
  const have = capped.get(t.image as object);
  if (have) {
    t.image = have;
    t.needsUpdate = true;
    return;
  }
  const s = max / Math.max(w, h);
  const c = document.createElement('canvas');
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  const g = c.getContext('2d');
  if (!g) return;
  g.imageSmoothingQuality = 'high';
  g.drawImage(t.image as CanvasImageSource, 0, 0, c.width, c.height);
  capped.set(t.image as object, c);
  t.image = c;
  t.needsUpdate = true;
}

// Materials painted from the one shared trim sheet (walls in every look, columns, doors...): each .glb carries its
// own copy of the image, so the first one loaded stands in for all (one GPU texture, not one per model).
const SHARED_MAPS = new Set(['stone-trim']);
const sharedMaps = new Map<string, THREE.Texture>();

/** Caps every texture on an object's materials, and shares trim-sheet maps between models. */
export function capTextures(object: THREE.Object3D): void {
  object.traverse((o) => {
    for (const m of [(o as THREE.Mesh).material].flat() as THREE.MeshStandardMaterial[]) {
      if (!m?.map || !SHARED_MAPS.has(m.name)) continue;
      const first = sharedMaps.get(m.name);
      if (!first) sharedMaps.set(m.name, m.map);
      else if (m.map !== first) {
        m.map = first;
        m.needsUpdate = true;
      }
    }
  });
  if (textureCap.max >= 4096) return;
  object.traverse((o) => {
    for (const m of [(o as THREE.Mesh).material].flat()) {
      if (!m) continue;
      for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) capTexture(v as THREE.Texture);
    }
  });
}

// Models exported separately embed their own copy of a shared image (the stone trim sheet is in the walls, the door,
// the column, the portal...). Each loaded model's textures are swapped for the first loaded texture with the same
// pixels and sampling, so the GPU holds one copy (wiz-war-5d5). Team colour never copies a texture: a team
// material's clone (modelPrep) keeps the model's maps and only its colour differs.
const shared = new Map<string, THREE.Texture>();
const keyed = new WeakMap<THREE.Texture, string | null>();

function textureKey(t: THREE.Texture): string | null {
  if (keyed.has(t)) return keyed.get(t)!;
  let key: string | null = null;
  const img = t.image as Sized | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (w && h && typeof document !== 'undefined' && !(t as THREE.CompressedTexture).isCompressedTexture) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (g) {
      g.drawImage(t.image as CanvasImageSource, 0, 0, 64, 64);
      const px = g.getImageData(0, 0, 64, 64).data;
      let a = 0x811c9dc5;
      let b = 0x01000193;
      for (let i = 0; i < px.length; i++) {
        a = Math.imul(a ^ px[i], 16777619);
        b = Math.imul(b + px[i], 2246822519) ^ (b >>> 13);
      }
      key = [w, h, t.colorSpace, t.flipY, t.wrapS, t.wrapT, t.channel, (a >>> 0).toString(36), (b >>> 0).toString(36)].join(':');
    }
  }
  keyed.set(t, key);
  return key;
}

/** Points an object's materials at one shared texture per distinct image (call on the loaded model, once). */
export function shareTextures(object: THREE.Object3D): void {
  object.traverse((o) => {
    for (const m of [(o as THREE.Mesh).material].flat() as unknown as Record<string, unknown>[]) {
      if (!m) continue;
      for (const [k, v] of Object.entries(m)) {
        if (!(v as THREE.Texture | null)?.isTexture) continue;
        const key = textureKey(v as THREE.Texture);
        if (!key) continue;
        const first = shared.get(key);
        if (!first) shared.set(key, v as THREE.Texture);
        else if (first !== v) m[k] = first;
      }
    }
  });
}

/** A copy of a texture that draws from the same GPU upload (its own offset, repeat and wrap). three's clone() marks
 * the shared image as changed, so every clone uploaded the whole sheet again (14 to 26 ms each, several a frame). */
export function shareTexture(t: THREE.Texture): THREE.Texture {
  const v = t.source.version;
  const c = t.clone();
  t.source.version = v;
  return c;
}
