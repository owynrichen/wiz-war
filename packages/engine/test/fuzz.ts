import { describe, expect, it } from 'vitest';
import { applyActionMut, listActions, newGame, RuleError } from '../src/index.js';
import { hashSeed } from '../src/rng.js';
import type { GameState } from '../src/types.js';

function pick<T>(r: { v: number }, a: T[]): T {
  r.v = (Math.imul(r.v ^ (r.v >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
  return a[r.v % a.length];
}

/** Whose input the game is waiting for. */
function actor(s: GameState): string {
  return s.pending[0]?.playerId ?? s.players[s.turn.active].id;
}

export function playRandom(seed: number, nPlayers: number, maxSteps = 4000) {
  const s = newGame({
    seed,
    side: seed % 2 ? 'A' : 'B',
    players: Array.from({ length: nPlayers }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
  });
  const r = { v: hashSeed(`ai${seed}`) };
  let steps = 0;
  while (!s.winner && steps < maxSteps) {
    const pid = actor(s);
    const acts = listActions(s, pid);
    if (!acts.length) throw new Error(`No actions for ${pid} at step ${steps}: ${JSON.stringify(s.pending)} phase ${s.turn.phase}`);
    // bias toward ending turns so games finish
    const a = pick(r, acts);
    if (a.kind === 'cast' || a.kind === 'use' || a.kind === 'punch') {
      // ok
    } else if (s.turn.number > 400) {
      // ok
    }
    try {
      applyActionMut(s, { playerId: pid, action: a.action });
    } catch (e) {
      if (e instanceof RuleError) throw new Error(`Listed action rejected (${a.label}): ${e.message}`, { cause: e });
      throw e;
    }
    steps++;
  }
  return { s, steps };
}

/** Random-play seeds `from`..`to`; split across test files so vitest runs them on parallel workers. */
export function fuzzSeeds(from: number, to: number) {
  describe(`random play (seeds ${from}-${to})`, () => {
    for (let seed = from; seed <= to; seed++) {
      it(`seed ${seed} (${2 + (seed % 3)} players) runs without errors`, () => {
        const { s } = playRandom(seed, 2 + (seed % 3));
        expect(s.players.length).toBeGreaterThan(1);
      });
    }
  });
}
