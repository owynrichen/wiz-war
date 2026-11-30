import { describe, expect, it } from 'vitest';
import { newGame, viewFor } from '@wizwar/engine';
import { tablePoints } from '../src/cameraFraming';
import { focusRect } from '../src/FocusLight';

describe('table focus bounds', () => {
  for (const n of [2, 4]) {
    it(`covers the board, play areas and piles (${n} players)`, () => {
      const s = newGame({ seed: 1, side: 'A', players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })) });
      const view = viewFor(s, 'p0');
      const r = focusRect(view);
      const players = view.players.map((p) => ({ id: p.id, home: view.board.homes[p.id] ?? null, pos: null, cards: 6 }));
      for (const [x, , z] of tablePoints(view.board, players)) {
        expect(Math.abs(x - r.cx)).toBeLessThanOrEqual(r.hx + 1e-9);
        expect(Math.abs(z - r.cz)).toBeLessThanOrEqual(r.hz + 1e-9);
      }
      expect(r.hx).toBeGreaterThanOrEqual(view.board.width / 2);
    });
  }
});
