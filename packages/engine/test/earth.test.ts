import { describe, expect, it } from 'vitest';
import { counterOptions } from '../src/engine.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

function respondWithEarth(s: any, edge: string) {
  const d = s.pending[0];
  expect(d).toMatchObject({ kind: 'respond', playerId: 'p1' });
  const frame = s.stack.find((f: any) => f.id === d.frameId);
  const opt = counterOptions(s, 'p1', frame).find((o) => s.cards[o.cardId].defId.endsWith('wall-of-earth'))!;
  const v = opt.variants.find((x) => x.params?.edge === edge)!;
  expect(v, `earth wall option at ${edge}`).toBeDefined();
  act(s, 'p1', { type: 'respond', cardId: opt.cardId, target: v.target, params: v.params });
  pass(s);
}

describe('Wall of Earth blocks movement (FAQ)', () => {
  it('bounces a Lightning Bolt back before it reaches the defender, then collapses', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 3, y: 2 });
    give(s, 'p1', 'conjuring-wall-of-earth');
    const lb = give(s, 'p0', 'elemental-lightning-bolt');
    const e = give(s, 'p0', 'elemental-energy-4');
    act(s, 'p0', { type: 'cast', cardId: lb, target: { kind: 'none' }, params: { dir: 'E' }, energyCardIds: [e] });
    respondWithEarth(s, 'v:3,2');
    // path: (2,2), wall -> re-enter (2,2), (1,2) hits the caster, (0,2)
    expect(P(s, 'p1').life).toBe(15);
    expect(P(s, 'p0').life).toBe(12);
    expect(s.board.edges['v:3,2'].kind).toBe('open');
    expect(s.log.some((l) => l.text === 'The Wall of Earth collapses.')).toBe(true);
  });

  it('stops Waterbolt knockback', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 3, y: 2 });
    give(s, 'p1', 'conjuring-wall-of-earth');
    const wb = give(s, 'p0', 'elemental-waterbolt');
    const e = give(s, 'p0', 'elemental-energy-4');
    act(s, 'p0', { type: 'cast', cardId: wb, target: { kind: 'wizard', playerId: 'p1' }, params: { damage: 0, dir: 'E' }, energyCardIds: [e] });
    respondWithEarth(s, 'v:5,2');
    // knocked back only to (4,2): the earth wall stands between (4,2) and (5,2)
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 2 });
    expect(s.board.edges['v:5,2'].kind).toBe('open');
  });
});

describe('player-chosen push directions', () => {
  function featherSetup() {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const fw = give(s, 'p1', 'mutation-featherweight');
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    const frameId = (s.pending[0] as any).frameId;
    act(s, 'p1', { type: 'respond', cardId: fw, target: { kind: 'wizard', playerId: 'p1' } });
    while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
    void frameId;
    return s;
  }

  it('Featherweight: the defender chooses at intersections and takes no damage', () => {
    const s = featherSetup();
    let choices = 0;
    while (s.pending[0]?.kind === 'choice') {
      const d = s.pending[0];
      expect(d.playerId).toBe('p1');
      if (choices === 0) expect(d.options.map((o) => o.id).sort()).toEqual(['E', 'N', 'S']); // never back toward the attacker
      act(s, 'p1', { type: 'choose', optionIds: [d.options.some((o) => o.id === 'E') ? 'E' : d.options[0].id] });
      choices++;
    }
    expect(choices).toBeGreaterThan(0);
    expect(P(s, 'p1').life).toBe(15);
    expect(P(s, 'p1').pos.x).toBeGreaterThan(4);
  });

  it('Featherweight: when boxed in, the rest is suffered as damage from the attacker', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    for (const k of ['h:5,2', 'h:5,3', 'v:6,2']) Object.assign(s.board.edges[k], { kind: 'wall', maxCracks: 5 });
    const fw = give(s, 'p1', 'mutation-featherweight');
    const fb = give(s, 'p0', 'elemental-fireball');
    P(s, 'p1').life = 3;
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    act(s, 'p1', { type: 'respond', cardId: fw, target: { kind: 'wizard', playerId: 'p1' } });
    while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
    // first step offers E/N/S; go east into the dead end at (5,2)
    act(s, 'p1', { type: 'choose', optionIds: ['E'] });
    expect(P(s, 'p1').pos).toEqual({ x: 5, y: 2 });
    expect(P(s, 'p1').alive).toBe(false); // 4 damage left, 3 life
    expect(P(s, 'p0').killVP).toBe(1); // still credited to the attack
  });

  it('Big Man: the pushed wizard chooses which way to go', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 3, y: 2 });
    const bm = give(s, 'p0', 'mutation-big-man-form');
    act(s, 'p0', { type: 'cast', cardId: bm, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    act(s, 'p0', { type: 'move', dir: 'E' });
    expect(s.pending[0]).toMatchObject({ kind: 'choice', playerId: 'p1', handler: 'pushed' });
    expect((s.pending[0] as any).options.map((o: any) => o.id).sort()).toEqual(['E', 'N', 'S']);
    act(s, 'p1', { type: 'choose', optionIds: ['S'] });
    expect(P(s, 'p1').pos).toEqual({ x: 3, y: 3 });
    expect(P(s, 'p0').pos).toEqual({ x: 3, y: 2 });
  });
});
