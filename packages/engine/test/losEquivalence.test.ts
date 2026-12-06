// The optimised line-of-sight code and the single-target validation path must give exactly the old results
// (wiz-war-x0f.5). boardBaseline.ts is a frozen copy of board.ts from before the optimisation.
import { describe, expect, it } from 'vitest';
import { applyActionMut, castVariants, itemUseVariants, listActions, newGame } from '../src/index.js';
import { edgeLos, edgeSquares, hasLos, isColumn, onBoard } from '../src/board.js';
import * as old from './boardBaseline.js';
import { squareBlocksLos } from '../src/rules.js';
import { stableStringify, variantKey } from '../src/targeting.js';
import { hashSeed } from '../src/rng.js';
import type { GameState, Pos } from '../src/types.js';

function pick<T>(r: { v: number }, a: T[]): T {
  r.v = (Math.imul(r.v ^ (r.v >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
  return a[r.v % a.length];
}

/** Seeded random-play states, sampled every few steps. */
function* states(seed: number, players: number, steps: number, every: number): Generator<GameState> {
  const s = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })) });
  const r = { v: hashSeed(`los${seed}`) };
  for (let i = 0; i < steps && !s.winner; i++) {
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const acts = listActions(s, pid);
    if (i % every === 0) yield s;
    applyActionMut(s, { playerId: pid, action: pick(r, acts).action });
  }
}

function squares(s: GameState): Pos[] {
  const out: Pos[] = [];
  for (let y = -1; y <= s.board.height; y++) for (let x = -1; x <= s.board.width; x++) out.push({ x, y });
  return out;
}

describe('optimised line of sight matches the old implementation', () => {
  for (const players of [2, 3, 4])
    it(`${players} players, seeded random play`, () => {
      let checks = 0;
      const bad: string[] = [];
      const eq = (x: unknown, y: unknown, what: string) => {
        if (x !== y) bad.push(what);
      };
      for (let seed = 1; seed <= 2; seed++)
        for (const s of states(seed * 101 + players, players, 300, 60)) {
          const sq = squares(s);
          const on = sq.filter((p) => old.onBoard(s.board, p));
          for (const p of sq) eq(onBoard(s.board, p), old.onBoard(s.board, p), `onBoard ${p.x},${p.y}`);
          for (let vx = 0; vx <= s.board.width; vx++) for (let vy = 0; vy <= s.board.height; vy++) eq(isColumn(s.board, vx, vy), old.isColumn(s.board, vx, vy), `column ${vx},${vy}`);
          const opts = { squareBlocks: (q: Pos) => squareBlocksLos(s, q) };
          for (const a of on)
            for (const b of on) {
              eq(hasLos(s.board, a, b), old.hasLos(s.board, a, b), `los ${a.x},${a.y} ${b.x},${b.y}`);
              eq(hasLos(s.board, a, b, opts), old.hasLos(s.board, a, b, opts), `los+ ${a.x},${a.y} ${b.x},${b.y}`);
              checks += 2;
            }
          const keys = Object.keys(s.board.edges);
          for (const k of keys) eq(JSON.stringify(edgeSquares(k)), JSON.stringify(old.edgeSquares(k)), `sides ${k}`);
          for (const a of on)
            for (const k of keys) {
              eq(edgeLos(s.board, a, k, opts), old.edgeLos(s.board, a, k, opts), `edgeLos ${a.x},${a.y} ${k}`);
              const eb = { edgeBlocks: (e: { key: string; kind: string }) => e.kind === 'wall' && e.key !== k };
              eq(edgeLos(s.board, a, k, eb as never), old.edgeLos(s.board, a, k, eb as never), `edgeLos- ${a.x},${a.y} ${k}`);
              checks += 2;
            }
        }
      expect(bad.slice(0, 10)).toEqual([]);
      expect(checks).toBeGreaterThan(10000);
    });
});

describe('validating one target finds the same variants for it as the full enumeration', () => {
  for (const players of [2, 4])
    it(`${players} players`, () => {
      let checked = 0;
      for (let seed = 1; seed <= 3; seed++)
        for (const s of states(seed * 37 + players, players, 300, 5)) {
          const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
          for (const la of listActions(s, pid)) {
            const a = la.action;
            if (a.type !== 'cast' && a.type !== 'useItem') continue;
            if (a.type !== 'cast' && a.type !== 'useItem') continue;
            const t = stableStringify(a.target);
            const full =
              a.type === 'cast' ? castVariants(s, pid, { cardId: a.cardId, energyCardIds: a.energyCardIds, modifiers: a.modifiers }) : itemUseVariants(s, pid, a.cardId, a.energyCardIds ?? []);
            const only =
              a.type === 'cast'
                ? castVariants(s, pid, { cardId: a.cardId, energyCardIds: a.energyCardIds, modifiers: a.modifiers, only: a.target })
                : itemUseVariants(s, pid, a.cardId, a.energyCardIds ?? [], a.target);
            const mine = (vs: typeof full) => vs.filter((v) => stableStringify(v.target) === t).map(variantKey);
            expect(mine(only)).toEqual(mine(full));
            checked++;
          }
        }
      expect(checked).toBeGreaterThan(50);
    });
});
