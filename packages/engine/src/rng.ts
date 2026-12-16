// Deterministic PRNG (mulberry32). State is a single uint32 stored in GameState.
import { both, m } from './msg.js';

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
 * change the game state (replays and golden games stay identical); rollDie itself logs the roll as a `die` event. */
export const ROLL_LISTENERS: ((ev: RollInfo & { result: number; state: object }) => void)[] = [];

/** The one die roll of the rules (a d4 here; scripted dice first). Pass who rolls and why. */
export function rollDie(state: { rng: number; dice?: number[] }, info: RollInfo = { roller: null, purpose: 'roll' }): number {
  let r: number;
  let first: number | undefined;
  if (state.dice?.length) r = state.dice.shift()!;
  else {
    r = randomInt(state, 4) + 1;
    const seed = state.rng;
    const was = r;
    for (const h of ROLL_HOOKS) r = h(state, r);
    if (state.rng !== seed) first = was;
  }
  for (const l of ROLL_LISTENERS) l({ ...info, result: r, state });
  dieEvent(state, info, r, first);
  return r;
}

type LogState = { log?: { seq: number; type: string }[]; seq?: number; turn?: { number: number; active: number }; players?: { id: string }[] };

/** Every roll in the game log as a `die` event ({ value, purpose }, playerId the roller or else the active player),
 * for every client to animate (docs/architecture/dice.md); `rerolled` is the first result when a ROLL_HOOK rerolled it (drew from the RNG). Presentation only: no rule reads it. */
function dieEvent(state: object, info: RollInfo, value: number, rerolled?: number) {
  const s = state as LogState;
  // Stryker disable next-line all: a guard for callers that pass a bare { rng } (tests, tools); no game state is ever without them
  if (!Array.isArray(s.log) || s.seq === undefined || !s.turn) return;
  // Stryker disable next-line OptionalChaining: the same guard, for a state without players
  const by = info.roller ?? s.players?.[s.turn.active]?.id;
  s.seq += 1;
  const { text, msg } = both(rerolled === undefined ? m('log.dieRoll', { n: value }) : m('log.dieReroll', { from: rerolled, n: value }));
  const data = { value, purpose: info.purpose, ...(rerolled === undefined ? {} : { rerolled }) };
  s.log.push({ seq: s.seq, turn: s.turn.number, type: 'die', text, ...(msg ? { msg } : {}), ...(by ? { playerId: by } : {}), data } as { seq: number; type: string });
}

/** The game's `seq` counting only the rules' own events (not the `die` events), for anything that keys on it. */
export function rulesSeq(state: { seq: number; log: { type: string }[] }): number {
  let n = state.seq;
  for (const e of state.log) if (e.type === 'die') n--;
  return n;
}

/** The state as it was before rolls were logged: the `die` events dropped and the other events renumbered. For
 * comparing with states recorded by older versions (golden tests, cross-version restore). */
export function withoutDieEvents<T extends { seq: number; log: { seq: number; type: string }[] }>(state: T): T {
  let dropped = 0;
  const log: T['log'] = [];
  for (const e of state.log) {
    if (e.type === 'die') dropped++;
    else log.push(dropped ? { ...e, seq: e.seq - dropped } : e);
  }
  return { ...state, seq: state.seq - dropped, log };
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
