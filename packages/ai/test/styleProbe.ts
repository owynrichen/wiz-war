// Behaviour probe for SC-003 (wiz-war-x0f.2): every style decides on the same recorded positions, and each style's
// choices are summarised as a feature vector (aggression, risk, randomness, card use) that a classifier can label.
import { applyActionMut, listActions, newGame, type GameState, type PlayerId } from '@wizwar/engine';
import { AI_STYLES, chooseAction, evaluate, simulate, WEIGHTS, type AIStyle, type Weights } from '../src/index.js';

export const STYLES = AI_STYLES.map((s) => s.id);

/** Positions where a player has a real choice: Move and Cast with several options. */
export function recordPositions(seed: number, players = 3, every = 2, style: AIStyle = 'tactical'): { s: GameState; pid: PlayerId }[] {
  const s = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `AI${i}` })) });
  const out: { s: GameState; pid: PlayerId }[] = [];
  for (let step = 0; !s.winner && step < 3000; step++) {
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const acts = listActions(s, pid);
    const interesting = !s.pending.length && s.turn.phase === 'moveCast' && acts.length > 4;
    if (interesting && step % every === 0) out.push({ s: structuredClone({ ...s, log: [] }), pid });
    applyActionMut(s, { playerId: pid, action: chooseAction(s, pid, { style, seed: seed * 31 + Number(pid.slice(1)) })! });
  }
  return out;
}

/** A neutral yardstick: one action ahead, plain weights, no randomness. */
const NEUTRAL: Weights = { vp: 200, life: 4, enemyLife: 3, dist: 5, hand: 2, random: 0, exposure: 1, counterChance: 1, beam: 0, honest: false, counterModel: false, threat: 0 };

/** Each Move and Cast action's neutral score one action ahead (ending the phase scores the position as it is). */
/** Every Move and Cast action's result one action ahead, simulated once per position. */
const SIM_CACHE = new WeakMap<GameState, [string, GameState][]>();
function children(s: GameState, pid: PlayerId): [string, GameState][] {
  let out = SIM_CACHE.get(s);
  if (!out) {
    out = [[JSON.stringify({ type: 'endMoveCast' }), s]];
    for (const a of listActions(s, pid)) {
      if (a.kind === 'endPhase') continue;
      const r = simulate(s, pid, a.action);
      if (r) out.push([JSON.stringify(a.action), r.state]);
    }
    SIM_CACHE.set(s, out);
  }
  return out;
}

/** Each action's score one action ahead under `w` (ending the phase scores the position as it is). */
function oneAhead(s: GameState, pid: PlayerId, w: Weights): Map<string, number> {
  return new Map(children(s, pid).map(([k, c]) => [k, evaluate(c, pid, w)]));
}

const bestOf = (sc: Map<string, number>) => Math.max(...sc.values());

/** Feature vector of one style over a batch of Move and Cast positions:
 * - planned: how often it passes up the action that looks best one action ahead by its own weights (random play, or
 *   lookahead and hidden-information guesses);
 * - greedy: how often it takes the action a neutral yardstick rates best right now;
 * - regret: how much worse, on average, its pick looks to that yardstick (risk and randomness). */
export function features(style: AIStyle, positions: { s: GameState; pid: PlayerId }[], seed: number): number[] {
  let planned = 0;
  let greedy = 0;
  let regret = 0;
  positions.forEach(({ s, pid }, i) => {
    const key = JSON.stringify(chooseAction(s, pid, { style, seed: seed + i }));
    const neutral = oneAhead(s, pid, NEUTRAL);
    const best = bestOf(neutral);
    const mine = neutral.get(key) ?? best;
    if (mine >= best - 1) greedy++;
    regret += Math.min(50, best - mine) / 50;
    const own = oneAhead(s, pid, WEIGHTS[style]);
    if ((own.get(key) ?? -Infinity) < bestOf(own) - 1) planned++;
  });
  const n = Math.max(1, positions.length);
  return [planned / n, greedy / n, regret / n];
}

/** Leave-one-out nearest-centroid classification on z-scored features: the share of samples labelled correctly. */
export function classify(samples: { label: string; f: number[] }[]): { accuracy: number; predicted: string[] } {
  const dims = samples[0].f.length;
  const mean = Array.from({ length: dims }, (_, d) => samples.reduce((a, x) => a + x.f[d], 0) / samples.length);
  const sd = mean.map((m, d) => Math.sqrt(samples.reduce((a, x) => a + (x.f[d] - m) ** 2, 0) / samples.length) || 1);
  const z = samples.map((x) => ({ label: x.label, f: x.f.map((v, d) => (v - mean[d]) / sd[d]) }));
  const predicted = z.map((x, i) => {
    const labels = [...new Set(z.map((y) => y.label))];
    let best = '';
    let bestD = Infinity;
    for (const l of labels) {
      const rest = z.filter((y, j) => j !== i && y.label === l);
      const c = Array.from({ length: dims }, (_, d) => rest.reduce((a, y) => a + y.f[d], 0) / rest.length);
      const dist = c.reduce((a, v, d) => a + (v - x.f[d]) ** 2, 0);
      if (dist < bestD) {
        bestD = dist;
        best = l;
      }
    }
    return best;
  });
  return { accuracy: predicted.filter((p, i) => p === z[i].label).length / z.length, predicted };
}
