import { describe, expect, it } from 'vitest';
import { edgeKeyOf } from '../src/board.js';
import { cracksFor, damageEdge } from '../src/rules.js';
import { ctxFor, objectTargets } from '../src/targeting.js';
import { clearWalls, give, place, setup } from './helpers.js';

function wall(s: ReturnType<typeof setup>, key: string) {
  Object.assign(s.board.edges[key], { kind: 'wall', cracks: 0, maxCracks: 5 });
}

function edgeKeys(s: ReturnType<typeof setup>, range: 'los' | 'adjacent') {
  return objectTargets(ctxFor(s, 'p0', give(s, 'p0', 'elemental-fireball'), 0), range).flatMap((t) => (t.kind === 'edge' ? [t.key] : []));
}

describe('walls (rulebook p.13: 1 crack per 3 damage, walls 5, doors 3)', () => {
  it('turns damage into cracks per full 3 points of a single attack', () => {
    const s = setup();
    expect(cracksFor(s, 'p0', 2)).toBe(0);
    expect(cracksFor(s, 'p0', 5)).toBe(1);
    expect(cracksFor(s, 'p0', 7)).toBe(2);
    expect(cracksFor(s, 'p0', 9)).toBe(3);
  });

  it('a stone wall survives four Fireballs and falls to the fifth', () => {
    const s = setup();
    clearWalls(s);
    const key = edgeKeyOf({ x: 2, y: 2 }, 'E');
    wall(s, key);
    for (let i = 0; i < 4; i++) damageEdge(s, key, 5, 'p0');
    expect(s.board.edges[key].kind).toBe('wall');
    expect(s.board.edges[key].cracks).toBe(4);
    damageEdge(s, key, 2, 'p0');
    expect(s.board.edges[key].cracks).toBe(4);
    damageEdge(s, key, 5, 'p0');
    expect(s.board.edges[key].kind).toBe('open');
  });

  it('only walls alongside your corridor up to 3 squares away are in line of sight (FAQ v1.1)', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 1 });
    place(s, 'p1', { x: 8, y: 8 });
    const keys = [2, 3, 4, 5, 6].map((x) => edgeKeyOf({ x, y: 1 }, 'S'));
    for (const k of keys) wall(s, k);
    const seen = edgeKeys(s, 'los');
    expect(keys.filter((k) => seen.includes(k))).toEqual(keys.slice(0, 3));
  });

  it('an adjacent wall is one bordering your own square', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 8, y: 8 });
    const own = edgeKeyOf({ x: 2, y: 2 }, 'E');
    const next = edgeKeyOf({ x: 3, y: 2 }, 'E');
    wall(s, own);
    wall(s, next);
    const adj = edgeKeys(s, 'adjacent');
    expect(adj).toContain(own);
    expect(adj).not.toContain(next);
  });
});
