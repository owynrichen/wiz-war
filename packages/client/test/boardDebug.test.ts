// The board debug overlay (wiz-war-3e3.6): edge states, line of sight by the game's rule, and the AI's last move.
import { canSee, newGame, viewFor, type Edge, type GameView } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { edgeState, lastAiMove, sightFrom } from '../src/BoardDebug';

const edge = (e: Partial<Edge>): Edge => ({ key: 'h:1,1', kind: 'wall', cracks: 0, maxCracks: 3, ...e });

describe('board debug overlay', () => {
  it('names each edge state', () => {
    expect(edgeState(edge({}))).toBe('wall');
    expect(edgeState(edge({ maxCracks: null }))).toBe('solid');
    expect(edgeState(edge({ createdBy: 'e1' }))).toBe('created');
    expect(edgeState(edge({ kind: 'door' }))).toBe('closed');
    expect(edgeState(edge({ kind: 'door', heldBy: 'p0' }))).toBe('held');
    expect(edgeState(edge({ kind: 'door', sealed: true }))).toBe('sealed');
    expect(edgeState(edge({ overlay: 'fire' }))).toBe('fire');
    expect(edgeState(edge({ destroyed: true }))).toBe('destroyed');
    expect(edgeState(edge({ kind: 'open' }))).toBe('open');
  });

  const s = newGame({
    seed: 'dbg',
    side: 'A',
    players: [
      { id: 'p0', name: 'A' },
      { id: 'p1', name: 'B' },
    ],
  });
  const view = viewFor(s, 'p0');

  it('draws sight with the game rule', () => {
    const from = s.players[0].pos;
    const seen = sightFrom(view, from);
    expect(seen.has(`${from.x},${from.y}`)).toBe(true);
    for (const k of Object.keys(s.board.squares)) {
      const [x, y] = k.split(',').map(Number);
      expect(seen.has(k)).toBe(canSee(s, from, { x, y }));
    }
  });

  it("finds the AI's latest move in the log", () => {
    const v: GameView = {
      ...view,
      log: [
        { seq: 1, turn: 1, type: 'move', playerId: 'p1', text: 'B moves' },
        { seq: 2, turn: 1, type: 'cast', playerId: 'p0', text: 'A casts' },
      ],
    };
    expect(lastAiMove(v, [])).toBe(null);
    expect(lastAiMove(v, [{ kind: 'ai', playerId: 'p1' }])?.text).toBe('B moves');
    expect(lastAiMove(v, [{ kind: 'human', playerId: 'p0', aiTakeover: true }])?.text).toBe('A casts');
  });
});
