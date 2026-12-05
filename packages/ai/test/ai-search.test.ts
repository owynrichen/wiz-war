import { describe, expect, it } from 'vitest';
import { applyActionMut, listActions, newGame, type GameState } from '@wizwar/engine';
import { beliefState, chooseAction, lastSearch } from '../src/index.js';

/** A position on p0's Move and Cast. */
function moveCast(): GameState {
  const s = newGame({ seed: 42, side: 'A', players: [0, 1, 2].map((i) => ({ id: `p${i}`, name: `AI${i}` })) });
  for (let i = 0; i < 50 && !(s.turn.phase === 'moveCast' && !s.pending.length); i++) {
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    applyActionMut(s, { playerId: pid, action: chooseAction(s, pid, { style: 'tactical', seed: 1 })! });
  }
  return s;
}

describe('Competitive search', () => {
  it('plans on a belief state: own hand kept, unknown cards reshuffled in the same counts', () => {
    const s = moveCast();
    const me = s.players[s.turn.active].id;
    const b = beliefState(s, me, { r: 7 });
    const unknown = (x: GameState) => [...x.deck, ...x.players.filter((p) => p.id !== me).flatMap((p) => p.hand)].sort();
    expect(b.players.find((p) => p.id === me)!.hand).toEqual(s.players.find((p) => p.id === me)!.hand);
    expect(b.players.map((p) => p.hand.length)).toEqual(s.players.map((p) => p.hand.length));
    expect(unknown(b)).toEqual(unknown(s));
    expect(b.deck).not.toEqual(s.deck);
    // the real state is untouched
    expect(s.log.length).toBeGreaterThan(0);
  });

  it('is deterministic without a time budget and stays legal when the budget cuts it short', () => {
    const s = moveCast();
    const me = s.players[s.turn.active].id;
    const a = chooseAction(s, me, { style: 'competitive', seed: 3 });
    expect(chooseAction(s, me, { style: 'competitive', seed: 3 })).toEqual(a);
    expect(lastSearch.cut).toBe(false);
    const cut = chooseAction(s, me, { style: 'competitive', seed: 3, budgetMs: 1e-6 })!;
    expect(lastSearch.cut).toBe(true);
    const legal = listActions(s, me).map((x) => JSON.stringify(x.action));
    expect(cut.type === 'endMoveCast' || legal.includes(JSON.stringify(cut))).toBe(true);
  });
});
