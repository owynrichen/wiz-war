// Dead creatures leave a short-lived ghost that plays the death clip (wiz-war-fgsk).
import { describe, expect, it } from 'vitest';
import type { GameView } from '@wizwar/engine';
import { GHOST_FADE_MS, ghostMs, nextGhosts } from '../src/creatureGhosts';

const wolf = { id: 'c1', kind: 'wolf', controller: 'p1', pos: { x: 3, y: 4 }, life: 1, stun: 0 };
const view = (seqs: [number, string, string?][], creatures: unknown[] = []) =>
  ({ creatures, log: seqs.map(([seq, type, creatureId]) => ({ seq, type, data: creatureId ? { creatureId } : undefined })) }) as unknown as GameView;

describe('creature ghosts', () => {
  it('a fresh creatureDeath leaves a ghost at the last seen square for the death clip', () => {
    const g = nextGhosts(
      [],
      [wolf as never],
      view([
        [1, 'move'],
        [2, 'creatureDeath', 'c1'],
      ]),
      1,
      100,
      false,
    );
    expect(g).toEqual([{ id: 'c1', kind: 'wolf', controller: 'p1', pos: { x: 3, y: 4 }, started: 100, ms: ghostMs(false) }]);
    expect(ghostMs(false)).toBeGreaterThan(GHOST_FADE_MS);
  });

  it('reduced motion uses a quick fade', () => {
    expect(nextGhosts([], [wolf as never], view([[2, 'creatureDeath', 'c1']]), 1, 0, true)[0].ms).toBe(GHOST_FADE_MS);
  });

  it('ignores old deaths, unknown creatures and creatures still on the board', () => {
    expect(nextGhosts([], [wolf as never], view([[2, 'creatureDeath', 'c1']]), 2, 0, false)).toEqual([]);
    expect(nextGhosts([], [], view([[2, 'creatureDeath', 'c1']]), 1, 0, false)).toEqual([]);
    expect(nextGhosts([], [wolf as never], view([[2, 'creatureDeath', 'c1']], [wolf]), 1, 0, false)).toEqual([]);
  });

  it('expires ghosts, and clears them when the log goes backwards (replay seek, reconnect)', () => {
    const g = nextGhosts([], [wolf as never], view([[2, 'creatureDeath', 'c1']]), 1, 0, false);
    expect(nextGhosts(g, [], view([[3, 'move']]), 2, ghostMs(false) + 1, false)).toEqual([]);
    expect(nextGhosts(g, [], view([[3, 'move']]), 2, 10, false)).toHaveLength(1);
    expect(nextGhosts(g, [], view([[1, 'move']]), 2, 10, false)).toEqual([]);
  });

  it('caps the number of ghosts on fast sequences', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...wolf, id: `c${i}` }));
    const g = nextGhosts([], many as never, view(many.map((c, i) => [i + 2, 'creatureDeath', c.id] as [number, string, string])), 1, 0, false);
    expect(g.length).toBeLessThanOrEqual(8);
  });
});
