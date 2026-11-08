import { CARD_DEFS, newGame } from '../src/index.js';
import { applyActionMut } from '../src/engine.js';
import type { Action, GameState, Pos } from '../src/types.js';

/** A 2-player game where p0 is active and it is p0's 2nd turn (attacks allowed). */
export function setup(n = 2, seed = 7): GameState {
  const s = newGame({ seed, side: 'A', players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })) });
  s.turn.active = 0;
  for (const p of s.players) {
    s.discard.push(...p.hand);
    p.hand = [];
    s.turnsTaken[p.id] = 2;
  }
  s.turn.phase = 'moveCast';
  s.turn.movement = 3;
  s.turn.baseSpeed = 3;
  s.turn.attacks = 0;
  s.turn.flags = {};
  s.pending = [];
  s.stack = [];
  // clear walls so tests control geometry
  return s;
}

let counter = 0;
export function give(s: GameState, pid: string, defId: string): string {
  if (!CARD_DEFS[defId]) throw new Error(`no card ${defId}`);
  const id = `t${++counter}`;
  s.cards[id] = { id, defId };
  s.players.find((p) => p.id === pid)!.hand.push(id);
  return id;
}

export function place(s: GameState, pid: string, pos: Pos) {
  s.players.find((p) => p.id === pid)!.pos = { ...pos };
}

/** Remove all walls/doors (except outer) for open-field tests. */
export function clearWalls(s: GameState) {
  for (const e of Object.values(s.board.edges)) {
    if (!e.outer) {
      e.kind = 'open';
      e.maxCracks = null;
    }
  }
}

export function act(s: GameState, pid: string, action: Action) {
  applyActionMut(s, { playerId: pid, action });
}

export function pass(s: GameState) {
  while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
}

export const P = (s: GameState, id: string) => s.players.find((p) => p.id === id)!;
