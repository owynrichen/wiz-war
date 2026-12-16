// More tests for surviving mutants of rules.ts checkStep and moveOne (wiz-war-czh.19.1,
// docs/architecture/change-safety.md#mutation-testing): forms, big-man pushes, expansion hooks, creatures.
import { afterEach, describe, expect, it } from 'vitest';
import { edgeKeyOf } from '../src/index.js';
import { CREATURE_RULES, STEP_THROUGH } from '../src/hooks.js';
import { checkStep, moveOne } from '../src/rules.js';
import type { Dir, GameState, PlayerId } from '../src/types.js';
import { clearWalls, P, place, setup } from './helpers.js';

let n = 0;
function transform(s: GameState, pid: PlayerId, defId: string) {
  const id = `form${++n}`;
  s.effects.push({ id, cardId: `fc${n}`, defId, casterId: pid, target: { kind: 'wizard', playerId: pid }, energy: 0, tokens: null, maintained: false, data: {} });
  P(s, pid).transformation = id;
}
const open = () => {
  const s = setup();
  clearWalls(s);
  place(s, 'p0', { x: 4, y: 2 });
  place(s, 'p1', { x: 9, y: 9 });
  return s;
};
const east = (s: GameState) => s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')];
const logs = (s: GameState, type: string) => s.log.filter((e) => e.type === type);

afterEach(() => {
  STEP_THROUGH.length = 0;
  delete CREATURE_RULES.bigAt;
  delete CREATURE_RULES.entered;
});

describe('forms and doors', () => {
  it('Mist Body passes any closed door, even a sealed one and with noDoors, and opens nothing', () => {
    const s = open();
    transform(s, 'p0', 'mutation-mist-body');
    const e = east(s);
    e.kind = 'door';
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    expect(checkStep(s, P(s, 'p0'), 'E', { noDoors: true }).ok).toBe(true);
    e.sealed = true;
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    // mist does not open the door as it passes
    e.sealed = false;
    moveOne(s, P(s, 'p0'), 'E');
    expect(logs(s, 'door')).toEqual([]);
  });

  it('Slime Form passes a closed door like Mist Body but is stopped by noDoors; a sealed door stops it', () => {
    const s = open();
    transform(s, 'p0', 'mutation-slime-form');
    const e = east(s);
    e.kind = 'door';
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    expect(checkStep(s, P(s, 'p0'), 'E', { noDoors: true })).toEqual({ ok: false, reason: 'closed door' });
    e.sealed = true;
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: false, reason: 'locked door' });
  });

  it('a slime drops its treasure when it squeezes under a door that is closed to it, but not through an open one', () => {
    const s = open();
    transform(s, 'p0', 'mutation-slime-form');
    s.treasures.push({ id: 'tr', ownerId: 'p1', pos: null, carriedBy: 'p0' });
    P(s, 'p0').treasure = 'tr';
    const e = east(s);
    e.kind = 'door';
    e.heldBy = 'p1';
    moveOne(s, P(s, 'p0'), 'E');
    expect(P(s, 'p0').treasure).toBe('tr');
    place(s, 'p0', { x: 4, y: 2 });
    e.heldBy = undefined;
    moveOne(s, P(s, 'p0'), 'E');
    expect(P(s, 'p0').treasure).toBeNull();
    expect(s.treasures.find((x) => x.id === 'tr')).toMatchObject({ carriedBy: null, pos: { x: 4, y: 2 } });
  });

  it('a held door lets a plain wizard pass and is not logged as opened; a plain wizard opens a home door', () => {
    const s = open();
    const e = east(s);
    e.kind = 'door';
    e.homeOf = 'p0';
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(true);
    expect(logs(s, 'door')).toHaveLength(1);
    expect(logs(s, 'door')[0].msg).toEqual({ key: 'log.passesDoor', params: { name: 'P0' } });
    // ignoring walls the door is walked through without ceremony
    place(s, 'p0', { x: 4, y: 2 });
    e.homeOf = undefined;
    expect(moveOne(s, P(s, 'p0'), 'E', { ignoreWalls: true })).toBe(true);
    expect(logs(s, 'door')).toHaveLength(1);
    // a sealed door is never "passed"
    place(s, 'p0', { x: 4, y: 2 });
    e.sealed = true;
    e.homeOf = 'p0';
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(false);
  });
});

describe('expansion hooks', () => {
  it('a step-through hook lets a wizard through a wall, but only in an expansion match and never an outer wall', () => {
    const s = open();
    const e = east(s);
    e.kind = 'wall';
    STEP_THROUGH.push((_s, p, edge) => p.id === 'p0' && edge.key === e.key);
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(false);
    s.config.expansions = ['malefic-curses'];
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    e.outer = true;
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(false);
    e.outer = false;
    STEP_THROUGH.length = 0;
    STEP_THROUGH.push(() => false);
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: false, reason: 'wall' });
  });

  it('a creature that is a big man blocks the square, but only when creatures exist', () => {
    const s = open();
    CREATURE_RULES.bigAt = (_s, pos) => pos.x === 5 && pos.y === 2;
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    s.creatures = [{ id: 'k1', kind: 'minotaur', controller: 'p1', summoner: 'p1', pos: { x: 9, y: 9 }, life: 5, stun: 0, effectId: '' } as never];
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: false, reason: 'big man' });
    expect(checkStep(s, P(s, 'p0'), 'W').ok).toBe(true);
  });

  it('the creature rules hear a wizard enter a square', () => {
    const s = open();
    const seen: string[] = [];
    CREATURE_RULES.entered = (_s, p) => void seen.push(p.id);
    moveOne(s, P(s, 'p0'), 'E');
    expect(seen).toEqual([]);
    s.creatures = [{ id: 'k1', kind: 'minotaur', controller: 'p1', summoner: 'p1', pos: { x: 9, y: 9 }, life: 5, stun: 0, effectId: '' } as never];
    moveOne(s, P(s, 'p0'), 'E');
    expect(seen).toEqual(['p0']);
  });
});

describe('Big Man', () => {
  const big = (s: GameState) => transform(s, 'p0', 'mutation-big-man-form');

  it('cannot walk onto another big man, but a mist body can be walked through', () => {
    const s = open();
    place(s, 'p1', { x: 5, y: 2 });
    transform(s, 'p1', 'mutation-big-man-form');
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: false, reason: 'big man' });
    P(s, 'p1').transformation = null;
    transform(s, 'p1', 'mutation-mist-body');
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
  });

  it('is refused when whoever is in front of him has nowhere to go', () => {
    const s = open();
    big(s);
    place(s, 'p1', { x: 5, y: 2 });
    for (const dir of ['N', 'S', 'E'] as Dir[]) s.board.edges[edgeKeyOf({ x: 5, y: 2 }, dir)].kind = 'wall';
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: false, reason: 'cannot push' });
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(false);
    expect(P(s, 'p0').pos).toEqual({ x: 4, y: 2 });
  });

  it('pushes a wizard who has only one way to go onward without asking, and asks one who has several', () => {
    const s = open();
    big(s);
    place(s, 'p1', { x: 5, y: 2 });
    for (const dir of ['N', 'S'] as Dir[]) s.board.edges[edgeKeyOf({ x: 5, y: 2 }, dir)].kind = 'wall';
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(true);
    expect(P(s, 'p0').pos).toEqual({ x: 5, y: 2 });
    expect(P(s, 'p1').pos).toEqual({ x: 6, y: 2 });
    expect(s.pending).toEqual([]);

    const t = open();
    big(t);
    place(t, 'p1', { x: 5, y: 2 });
    moveOne(t, P(t, 'p0'), 'E');
    const d = t.pending[0] as any;
    expect(d).toMatchObject({ kind: 'choice', playerId: 'p1', handler: 'pushed' });
    expect(d.options.map((o: any) => o.id)).toEqual(['N', 'E', 'S']);
    expect(d.promptMsg).toEqual({ key: 'prompt.bigManShove', params: { name: 'P0' } });
    expect(d.options[0].msg).toMatchObject({ key: 'option.go', params: { dir: 'N', row: 2, col: 6 } });
    expect(P(t, 'p1').pos).toEqual({ x: 5, y: 2 });
  });

  it('a wizard who is not a big man shares a square without pushing anyone', () => {
    const s = open();
    place(s, 'p1', { x: 5, y: 2 });
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(true);
    expect(P(s, 'p1').pos).toEqual({ x: 5, y: 2 });
    expect(s.pending).toEqual([]);
  });
});

describe('Wall of Fire', () => {
  it('burns a mist body not at all, a wizard once per fire edge', () => {
    const s = open();
    transform(s, 'p0', 'mutation-mist-body');
    s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')].overlay = 'fire';
    const life = P(s, 'p0').life;
    moveOne(s, P(s, 'p0'), 'E');
    expect(P(s, 'p0').life).toBe(life);
    const t = open();
    t.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')].overlay = 'fire';
    moveOne(t, P(t, 'p0'), 'E');
    expect(P(t, 'p0').life).toBe(life - 4);
    const hit = logs(t, 'damage');
    expect(hit[0].msg).toEqual({ key: 'log.wallOfFire', params: { name: 'P0' } });
    expect(hit[0].playerId).toBe('p0');
    expect(hit[1].msg).toMatchObject({ key: 'log.suffers', params: { magical: 'yes', element: 'fire' } });
  });
});

describe('moveOne bookkeeping', () => {
  it('relocks only the doors passed: other unlocked doors stay unlocked', () => {
    const s = open();
    s.turn.flags.unlocked = ['v:9,9', 'h:1,1'];
    moveOne(s, P(s, 'p0'), 'E');
    expect(s.turn.flags.unlocked).toEqual(['v:9,9', 'h:1,1']);
  });

  it('skipEnter leaves the square entered alone; otherwise what is there applies', () => {
    const s = open();
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 5, y: 2 }, cracks: 0 });
    const life = P(s, 'p0').life;
    moveOne(s, P(s, 'p0'), 'E', { skipEnter: true });
    expect(P(s, 'p0').life).toBe(life);
    place(s, 'p0', { x: 4, y: 2 });
    moveOne(s, P(s, 'p0'), 'E');
    expect(P(s, 'p0').life).toBe(life - 3);
  });

  it('a Wall of Fire burn is magical fire damage from no one', () => {
    const s = open();
    s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')].overlay = 'fire';
    moveOne(s, P(s, 'p0'), 'E');
    const burn = logs(s, 'damage').find((e) => (e.msg as { key: string }).key === 'log.suffers')!;
    expect(burn.msg).toMatchObject({ params: { n: 4, magical: 'yes', element: 'fire' } });
  });

  it('a wizard killed by the fire does not go on to trigger the square', () => {
    const s = open();
    s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')].overlay = 'fire';
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 5, y: 2 }, cracks: 0 });
    P(s, 'p0').life = 4;
    moveOne(s, P(s, 'p0'), 'E');
    expect(P(s, 'p0').alive).toBe(false);
    expect(logs(s, 'damage').filter((e) => (e.msg as { key: string }).key === 'log.rosebush')).toEqual([]);
  });
});
