import { describe, expect, it } from 'vitest';
import { step } from '../src/board.js';
import { listActions } from '../src/legal.js';
import { ENGINE_MESSAGES } from '../src/msg.js';
import { clearWalls, give, place, setup } from './helpers.js';

// wiz-war-3e3.15: choices by direction carry the squares they lead through, and their labels name no compass point
const COMPASS = /\b(north|east|south|west)\b/i;

describe('direction cues', () => {
  it('a move leads to its neighbouring square', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 8, y: 8 });
    const moves = listActions(s, 'p0').filter((a) => a.action.type === 'move');
    expect(moves).toHaveLength(4);
    for (const a of moves) {
      const dir = (a.action as { dir: 'N' | 'E' | 'S' | 'W' }).dir;
      expect(a.cue).toEqual({ dir, path: [step(s.board, { x: 2, y: 2 }, dir)!.to] });
    }
  });

  it('a Lightning Bolt traces its line, and its label names where it ends', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 8, y: 8 });
    const lb = give(s, 'p0', 'elemental-lightning-bolt');
    const e = give(s, 'p0', 'elemental-energy-4');
    const shots = listActions(s, 'p0').filter((a) => a.cardId === lb && (a.action as { energyCardIds?: string[] }).energyCardIds?.includes(e));
    expect(shots).toHaveLength(4);
    const east = shots.find((a) => a.cue?.dir === 'E')!;
    expect(east.cue!.path).toEqual([
      { x: 3, y: 2 },
      { x: 4, y: 2 },
      { x: 5, y: 2 },
      { x: 6, y: 2 },
    ]);
    expect(east.label).toContain('row 3, column 7');
    for (const a of shots) expect(a.label).not.toMatch(COMPASS);
  });

  it('a Windrider ride traces the squares up to where it stops', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 8, y: 8 });
    const wr = give(s, 'p0', 'elemental-windrider');
    const rides = listActions(s, 'p0').filter((a) => a.cardId === wr && a.cue?.dir === 'S');
    expect(rides.length).toBeGreaterThan(1);
    for (const a of rides) {
      const to = (a.action as { target: { pos: { x: number; y: number } } }).target.pos;
      expect(a.cue!.path[a.cue!.path.length - 1]).toEqual(to);
      expect(a.cue!.path).toHaveLength(Number(/(\d+) square/.exec(a.label)![1]));
      expect(a.label).not.toMatch(COMPASS);
    }
  });

  it('the direction choices’ texts name no compass point', () => {
    for (const k of ['option.go', 'option.float', 'neutral.windrider', 'attacks.shoot', 'attacks.water.knock', 'attacks.water.both'])
      expect((ENGINE_MESSAGES as Record<string, string>)[k], k).not.toMatch(COMPASS);
  });
});
