// Deterministic PRNG (mulberry32). State is a single uint32 stored in GameState.

export function nextRandom(state: { rng: number }): number {
  let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randomInt(state: { rng: number }, maxExclusive: number): number {
  return Math.floor(nextRandom(state) * maxExclusive);
}

/** Expansion rerolls (Ilmarinen's Astrolabe): may replace a result; only expansion matches fill it. */
export const ROLL_HOOKS: ((state: { rng: number }, r: number) => number)[] = [];

/** Who rolls a die and why (for the animated dice, wiz-war-v0yq): `roller` is the player the roll is for (null: no
 * one), `purpose` a short key such as 'summon', 'evade-gnome' or 'hex-of-pain'. */
export interface RollInfo {
  roller: string | null;
  purpose: string;
}
/** A die was rolled: every roll in a match goes through rollDie, which tells these listeners. Listeners must never
 * change the game state (replays and golden games stay identical). */
export const ROLL_LISTENERS: ((ev: RollInfo & { result: number; state: object }) => void)[] = [];

/** The one die roll of the rules (a d4 here; scripted dice first). Pass who rolls and why. */
export function rollDie(state: { rng: number; dice?: number[] }, info: RollInfo = { roller: null, purpose: 'roll' }): number {
  let r: number;
  if (state.dice?.length) r = state.dice.shift()!;
  else {
    r = randomInt(state, 4) + 1;
    for (const h of ROLL_HOOKS) r = h(state, r);
  }
  for (const l of ROLL_LISTENERS) l({ ...info, result: r, state });
  return r;
}

export function shuffle<T>(state: { rng: number }, items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(state, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function hashSeed(seed: string | number): number {
  const s = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
