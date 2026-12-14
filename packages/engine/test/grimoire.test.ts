// Classic Grimoire (specs/019-classic-grimoire): the plumbing (420k.7) and, as they land, the cards.
import { describe, expect, it } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import { EXPANSIONS, newGame, PLAYABLE_EXPANSION_SCHOOLS, READY_EXPANSION_SCHOOLS, selectableSchools } from '../src/index.js';
import { edgeBlocksLos, edgeKeyOf, hasLos, seamOf, step } from '../src/board.js';
import { checkStep } from '../src/rules.js';
import { GRIMOIRE_MISSING } from '../src/cards/grimoire.js';
import { clearWalls, P, place, setup } from './helpers.js';

describe('Classic Grimoire plumbing', () => {
  it('is an expansion with one 24-copy school, not offered until every card is built', () => {
    expect(EXPANSIONS['classic-grimoire']).toEqual(['Grimoire']);
    expect(grimoire.reduce((n, c) => n + c.copies, 0)).toBe(24);
    if (GRIMOIRE_MISSING.length) {
      expect(READY_EXPANSION_SCHOOLS.has('Grimoire')).toBe(false);
      expect(PLAYABLE_EXPANSION_SCHOOLS).not.toContain('Grimoire');
      expect(selectableSchools(['classic-grimoire'])).not.toContain('Grimoire');
    }
  });

  it('a match with the expansion but no ready school is the base game', () => {
    const cfg = {
      seed: 5,
      side: 'A' as const,
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    };
    if (GRIMOIRE_MISSING.length) expect(newGame({ ...cfg, expansions: ['classic-grimoire'] }).deck).toEqual(newGame(cfg).deck);
  });

  it('closed seams stop steps and LOS across the wrap (Abolish Portals)', () => {
    const s = setup();
    clearWalls(s);
    const b = s.board;
    // a row whose two outer edges are open, so it wraps
    const y = [...Array(b.height).keys()].find((r) => [edgeKeyOf({ x: b.width - 1, y: r }, 'E'), edgeKeyOf({ x: 0, y: r }, 'W')].every((k) => !edgeBlocksLos(b.edges[k])))!;
    const east = { x: b.width - 1, y };
    const west = { x: 0, y };
    expect(step(b, east, 'E')?.to).toEqual(west);
    expect(seamOf(b, east, 'E')).toBe('we');
    // a wall between them: they see each other only round the wrap
    b.edges[edgeKeyOf(west, 'E')].kind = 'wall';
    expect(hasLos(b, east, west)).toBe(true);
    expect(seamOf(b, { x: 1, y: 0 }, 'N')).toBe('ns');
    b.closedSeams = ['we'];
    expect(step(b, east, 'E')).toBeNull();
    expect(hasLos(b, east, west)).toBe(false);
    place(s, 'p0', east);
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(false);
  });

  it('an unlocked door opens for anyone (Remove Lock)', () => {
    const s = setup();
    const door = Object.values(s.board.edges).find((e) => e.kind === 'door' && e.homeOf === 'p1')!;
    const [kind, xy] = door.key.split(':');
    const [x, y] = xy.split(',').map(Number);
    // stand on the square on the door's lower or right side and step through it
    place(s, 'p0', { x, y });
    const dir = kind === 'h' ? 'N' : 'W';
    expect(edgeKeyOf({ x, y }, dir)).toBe(door.key);
    expect(checkStep(s, P(s, 'p0'), dir).ok).toBe(false);
    door.unlocked = true;
    expect(checkStep(s, P(s, 'p0'), dir).ok).toBe(true);
    expect(edgeBlocksLos(door)).toBe(true);
  });

  it('a shadow overlay blocks LOS and burns nobody', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 1 });
    const e = s.board.edges[edgeKeyOf({ x: 1, y: 1 }, 'E')];
    e.overlay = 'shadow';
    expect(hasLos(s.board, { x: 1, y: 1 }, { x: 3, y: 1 })).toBe(false);
    const life = P(s, 'p0').life;
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    expect(P(s, 'p0').life).toBe(life);
  });
});
