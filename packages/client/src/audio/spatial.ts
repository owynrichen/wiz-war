// Positional sound maths for board events (wiz-war-nzy.1): stereo pan and gain from a board position relative to the
// camera. Pure, so it is unit-tested without three.js or Web Audio.
export type V3 = readonly [number, number, number];

export interface Listener {
  position: V3;
  /** unit vector to the camera's right */
  right: V3;
  /** unit vector the camera looks along */
  forward: V3;
}

/** Distance (world units, squares) inside which a sound plays at full gain. */
export const REF_DISTANCE = 6;
/** Quietest a board sound gets, however far away (still audible). */
export const MIN_GAIN = 0.35;
/** Hard pan is disorienting on headphones; keep some of each side. */
export const MAX_PAN = 0.8;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function spatialize(at: V3, l: Listener): { pan: number; gain: number } {
  const d: V3 = [at[0] - l.position[0], at[1] - l.position[1], at[2] - l.position[2]];
  const dist = Math.hypot(d[0], d[1], d[2]);
  const x = dot(d, l.right);
  const z = dot(d, l.forward);
  const flat = Math.hypot(x, z);
  const pan = flat < 1e-6 ? 0 : Math.max(-1, Math.min(1, x / flat)) * MAX_PAN;
  const gain = Math.max(MIN_GAIN, Math.min(1, REF_DISTANCE / Math.max(dist, REF_DISTANCE)));
  return { pan, gain };
}

/** A listener from a three.js camera's world matrix (column-major elements), without importing three. */
export function listenerFromMatrix(e: ArrayLike<number>): Listener {
  const n = (x: number, y: number, z: number): V3 => {
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };
  return { position: [e[12], e[13], e[14]], right: n(e[0], e[1], e[2]), forward: n(-e[8], -e[9], -e[10]) };
}

/** Calls `set` with the camera's listener only when its world matrix changed since the last call (so a still camera
 * costs one 16-number compare a frame). */
export function listenerSync(set: (l: Listener) => void): (e: ArrayLike<number>) => void {
  const last = new Float64Array(16).fill(NaN);
  return (e) => {
    let same = true;
    for (let i = 0; i < 16; i++)
      if (last[i] !== e[i]) {
        same = false;
        last[i] = e[i];
      }
    if (!same) set(listenerFromMatrix(e));
  };
}
