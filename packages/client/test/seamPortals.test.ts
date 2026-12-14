import { newGame, viewFor } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { SEAM_COLORS, seamPortals } from '../src/seamPortals';

describe('seam portals (Classic Grimoire, specs/019 §2.3)', () => {
  const view = () =>
    viewFor(
      newGame({
        seed: 2,
        side: 'A',
        players: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
        ],
      }),
      'a',
    );

  it('show only in Grimoire matches, on each open wrap, coloured by seam', () => {
    const v = view();
    expect(seamPortals(v)).toEqual([]);
    const g = { ...v, schools: [...v.schools, 'Grimoire'] };
    const all = seamPortals(g);
    expect(all.length).toBeGreaterThan(0);
    for (const sp of all) {
      expect(sp.color).toBe(SEAM_COLORS[sp.seam]);
      expect(g.board.edges).toBeDefined();
    }
    expect(new Set(all.map((x) => x.seam))).toEqual(new Set(['we', 'ns']));
  });

  it('turn dark while a seam is closed', () => {
    const v = view();
    const g = { ...v, schools: ['Grimoire'], board: { ...v.board, closedSeams: ['we'] } };
    for (const sp of seamPortals(g)) expect(sp.closed).toBe(sp.seam === 'we');
  });
});
