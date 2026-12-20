import { describe, expect, it } from 'vitest';
import { applyActionMut, newGame } from '@wizwar/engine';
import { actorOf, configFor, digest } from '../../../tools/adversarial/engine-harness.js';
import { chooseAction } from '../src/index.js';

// wiz-war-nhll.1: the AI's scratch copy shared the board's squares, so simulating Swap Sectors rewrote the real board
// (seed 1113 is a Grimoire game where that happened, and its replay then diverged from the live game).
describe('chooseAction leaves the state it is given alone', () => {
  it('seed 1113 (9th edition deck with Swap Sectors in play)', () => {
    const s = newGame(configFor(1113).config);
    for (let i = 0; i < 40 && !s.winner; i++) {
      const pid = actorOf(s);
      const before = digest(s);
      const a = chooseAction(s, pid, { style: 'casual', seed: 1113 * 31 + Number(pid.slice(1)) })!;
      expect(digest(s), `after the AI looked at step ${i}`).toBe(before);
      applyActionMut(s, { playerId: pid, action: a });
    }
  });
});
