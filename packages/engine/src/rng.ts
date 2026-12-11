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

/** Who rolls and what for: `for` is a card definition id or a rule key (e.g. 'randomEnergy', 'direction', 'summon'). */
export interface RollFor {
  by?: string;
  for: string;
}

type RollState = { rng: number; dice?: number[]; log?: any[]; seq?: number; turn?: { number: number; active: number }; players?: { id: string }[] };

/** The one d4 roll: every die in the game comes through here, and each result is logged as a `die` event
 * ({ value, for, by, reroll? }) that every client animates (docs/architecture/dice.md). */
export function rollDie(state: RollState, why: RollFor = { for: 'roll' }): number {
  const scripted = !!state.dice?.length;
  const first = scripted ? state.dice!.shift()! : randomInt(state, 4) + 1;
  let r = first;
  if (!scripted) for (const h of ROLL_HOOKS) r = h(state, r);
  dieEvent(state, why, first);
  if (r !== first) dieEvent(state, { by: why.by, for: 'ilmarinen-s-astrolabe' }, r, true);
  return r;
}

function dieEvent(state: RollState, why: RollFor, value: number, reroll = false) {
  if (!Array.isArray(state.log) || state.seq === undefined || !state.turn) return;
  const by = why.by ?? state.players?.[state.turn.active]?.id;
  state.seq += 1;
  const { text, msg } = both(m('log.dieRoll', { n: value }));
  const data: Record<string, unknown> = { value, for: why.for };
  if (reroll) data.reroll = true;
  state.log.push({ seq: state.seq, turn: state.turn.number, type: 'die', text, ...(msg ? { msg } : {}), ...(by ? { playerId: by } : {}), data });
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
