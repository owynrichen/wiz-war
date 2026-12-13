import { describe, expect, it } from 'vitest';
import { buildBoard, edgeKeyOf, hasLos, layoutOrigins, step } from '../src/board.js';
import { SECTORS } from '../src/data.js';
import { listActions } from '../src/legal.js';
import { checkWin } from '../src/engine.js';
import { checkStep, killWizard, victoryPoints } from '../src/rules.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

describe('board', () => {
  it('builds 2/3/4 player boards', () => {
    for (const n of [2, 3, 4]) {
      const placements = layoutOrigins(n).map((origin, i) => ({ sectorId: `${['red', 'blue', 'green', 'yellow'][i]}-A`, ownerId: `p${i}`, origin, rotation: 0 }));
      const { board, treasureStarts } = buildBoard(placements, SECTORS);
      expect(Object.keys(board.squares).length).toBe(25 * n);
      expect(board.homes.p0).toEqual({ x: 2, y: 2 });
      expect(treasureStarts.p0).toHaveLength(2);
    }
  });

  it('wraps around the edge of the board', () => {
    const s = setup();
    const st = step(s.board, { x: 0, y: 2 }, 'W');
    expect(st?.to).toEqual({ x: 9, y: 2 });
    expect(st?.wrapped).toBe(true);
    expect(st?.edges).toHaveLength(2);
  });

  it('walls block line of sight', () => {
    const s = setup();
    clearWalls(s);
    expect(hasLos(s.board, { x: 1, y: 1 }, { x: 3, y: 1 })).toBe(true);
    s.board.edges[edgeKeyOf({ x: 2, y: 1 }, 'E')].kind = 'wall';
    expect(hasLos(s.board, { x: 1, y: 1 }, { x: 3, y: 1 })).toBe(false);
  });
});

describe('movement', () => {
  it('spends movement points and stops at walls', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 1 });
    act(s, 'p0', { type: 'move', dir: 'E' });
    expect(P(s, 'p0').pos).toEqual({ x: 2, y: 1 });
    expect(s.turn.movement).toBe(2);
    s.board.edges[edgeKeyOf({ x: 2, y: 1 }, 'E')].kind = 'wall';
    expect(() => act(s, 'p0', { type: 'move', dir: 'E' })).toThrow(/wall/);
  });

  it('doors are locked except in your home sector', () => {
    const s = setup();
    clearWalls(s);
    const key = edgeKeyOf({ x: 1, y: 1 }, 'E');
    Object.assign(s.board.edges[key], { kind: 'door', homeOf: 'p1', maxCracks: 3 });
    place(s, 'p0', { x: 1, y: 1 });
    expect(() => act(s, 'p0', { type: 'move', dir: 'E' })).toThrow(/locked/);
    s.board.edges[key].homeOf = 'p0';
    act(s, 'p0', { type: 'move', dir: 'E' });
    expect(P(s, 'p0').pos).toEqual({ x: 2, y: 1 });
    const pass = s.log.filter((e) => e.type === 'door').at(-1);
    expect(pass?.data).toMatchObject({ key, action: 'pass', from: { x: 1, y: 1 }, to: { x: 2, y: 1 } });
    expect(pass?.playerId).toBe('p0');
  });

  it('door holds and releases carry the door key', () => {
    const s = setup();
    clearWalls(s);
    const key = edgeKeyOf({ x: 1, y: 1 }, 'E');
    Object.assign(s.board.edges[key], { kind: 'door', homeOf: 'p0', maxCracks: 3 });
    place(s, 'p0', { x: 1, y: 1 });
    act(s, 'p0', { type: 'holdDoor', key, hold: true });
    expect(s.log.at(-1)?.data).toEqual({ key, action: 'hold' });
    act(s, 'p0', { type: 'holdDoor', key, hold: false });
    expect(s.log.at(-1)?.data).toEqual({ key, action: 'release' });
  });

  it('speed boost adds the energy value once per turn', () => {
    const s = setup();
    const e = give(s, 'p0', 'elemental-energy-5');
    give(s, 'p0', 'elemental-energy-4');
    act(s, 'p0', { type: 'boost', cardId: e });
    expect(s.turn.movement).toBe(8);
    expect(listActions(s, 'p0').some((a) => a.kind === 'boost')).toBe(false);
  });
});

describe('attacks', () => {
  it('punches for 1 but not on the first turn', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 4, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    s.turnsTaken.p0 = 1;
    expect(() => act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } })).toThrow();
    s.turnsTaken.p0 = 2;
    act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(14);
    // only one attack per turn
    expect(() => act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } })).toThrow();
  });

  it('Fireball deals 5; Shield reduces by energy+2 (default energy 1)', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 6, y: 2 });
    const fb = give(s, 'p0', 'elemental-fireball');
    const sh = give(s, 'p1', 'conjuring-shield');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    expect(s.pending[0]).toMatchObject({ kind: 'respond', playerId: 'p1' });
    const frameId = (s.pending[0] as any).frameId;
    act(s, 'p1', { type: 'respond', cardId: sh, target: { kind: 'spell', frameId } });
    pass(s);
    expect(P(s, 'p1').life).toBe(13);
    expect(s.discard).toContain(fb);
    expect(s.discard).toContain(sh);
    // the counter's log entry says what answered what, for its effect (wiz-war-txh.6)
    expect(s.log.find((e) => e.type === 'counter')?.data).toMatchObject({ cardId: sh, defId: 'conjuring-shield', target: { kind: 'spell', frameId }, against: 'p0' });
  });

  it('Full Shield cancels a spell, which still counts as the attack', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p1', { x: 6, y: 2 });
    const fb = give(s, 'p0', 'elemental-fireball');
    const fs = give(s, 'p1', 'cantrip-full-shield');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    const frameId = (s.pending[0] as any).frameId;
    act(s, 'p1', { type: 'respond', cardId: fs, target: { kind: 'spell', frameId } });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
    expect(s.turn.attacks).toBe(1);
  });

  it('killing a wizard scores a victory point and takes his hand', () => {
    const s = setup(3);
    clearWalls(s);
    place(s, 'p1', { x: 6, y: 2 });
    P(s, 'p1').life = 3;
    const c1 = give(s, 'p1', 'elemental-energy-4');
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').alive).toBe(false);
    expect(P(s, 'p0').killVP).toBe(1);
    expect(P(s, 'p0').hand).toContain(c1);
    expect(s.winner).toBeNull();
  });

  it('last wizard standing wins', () => {
    const s = setup(2);
    clearWalls(s);
    place(s, 'p1', { x: 6, y: 2 });
    P(s, 'p1').life = 1;
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(s.winner).toBe('p0');
  });

  it('a double kill with two left: the active wizard dies first and the other wins (R-17a)', () => {
    const s = setup(2);
    killWizard(s, 'p1', 'p0');
    killWizard(s, 'p0', null);
    checkWin(s);
    expect(s.winner).toBe('p1');
  });

  it('a double kill with several left: the first of the others in turn order wins (R-17a)', () => {
    const s = setup(3);
    s.turn.active = 1;
    for (const id of ['p0', 'p2', 'p1']) killWizard(s, id, null);
    checkWin(s);
    expect(s.winner).toBe('p2');
  });
});

describe('treasures', () => {
  it('picking up a treasure ends Move and Cast; dropping it at home scores', () => {
    const s = setup();
    const enemy = s.treasures.find((t) => t.ownerId === 'p1')!;
    place(s, 'p0', enemy.pos!);
    act(s, 'p0', { type: 'pickUp', treasureId: enemy.id });
    pass(s);
    expect(P(s, 'p0').treasure).toBe(enemy.id);
    expect(s.turn.phase).toBe('discardDraw');
    // teleport home and drop
    s.turn.phase = 'moveCast';
    s.turn.flags = {};
    place(s, 'p0', s.board.homes.p0);
    act(s, 'p0', { type: 'drop', treasure: true });
    expect(victoryPoints(s, P(s, 'p0'))).toBe(1);
  });
});

describe('turn structure', () => {
  it('discard and draw up to 2, then next player', () => {
    const s = setup();
    act(s, 'p0', { type: 'endMoveCast' });
    expect(s.turn.phase).toBe('discardDraw');
    act(s, 'p0', { type: 'draw', count: 2 });
    expect(P(s, 'p0').hand).toHaveLength(2);
    expect(s.players[s.turn.active].id).toBe('p1');
    expect(s.turn.phase).toBe('moveCast');
  });

  it('temporary spells lose a token each turn and Acid Bath burns', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p1', { x: 6, y: 2 });
    const ab = give(s, 'p0', 'alchemy-acid-bath');
    const e2 = give(s, 'p0', 'elemental-energy-4');
    act(s, 'p0', { type: 'cast', cardId: ab, target: { kind: 'wizard', playerId: 'p1' }, energyCardIds: [e2] });
    pass(s);
    expect(s.effects).toHaveLength(1);
    expect(s.effects[0].tokens).toBe(4);
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    act(s, 'p1', { type: 'endMoveCast' });
    act(s, 'p1', { type: 'draw', count: 0 });
    expect(P(s, 'p1').life).toBe(13);
    expect(s.effects[0].tokens).toBe(3);
  });

  it('stunned wizards cannot move after attacking', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 4, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    s.turn.stunned = true;
    act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(() => act(s, 'p0', { type: 'move', dir: 'N' })).toThrow(/Stunned/);
  });

  it('must discard down to the hand limit', () => {
    const s = setup();
    for (let i = 0; i < 9; i++) give(s, 'p0', 'elemental-energy-4');
    act(s, 'p0', { type: 'endMoveCast' });
    // 9 cards > 7: drawing is 0 and a discard decision is required at end of turn
    act(s, 'p0', { type: 'draw', count: 0 });
    expect(s.pending[0]).toMatchObject({ kind: 'discardToLimit', count: 2 });
    const hand = P(s, 'p0').hand;
    act(s, 'p0', { type: 'discard', cardIds: hand.slice(0, 2) });
    expect(P(s, 'p0').hand).toHaveLength(7);
    expect(s.players[s.turn.active].id).toBe('p1');
  });
});

describe('cards', () => {
  it('Create Wall blocks movement and Dispel removes it', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 1 });
    const cw = give(s, 'p0', 'cantrip-create-wall');
    const key = edgeKeyOf({ x: 1, y: 1 }, 'E');
    act(s, 'p0', { type: 'cast', cardId: cw, target: { kind: 'edge', key } });
    pass(s);
    expect(s.board.edges[key].kind).toBe('wall');
    expect(() => act(s, 'p0', { type: 'move', dir: 'E' })).toThrow();
    const d = give(s, 'p0', 'cantrip-dispel');
    act(s, 'p0', { type: 'cast', cardId: d, target: { kind: 'effect', effectId: s.effects[0].id } });
    pass(s);
    expect(s.board.edges[key].kind).toBe('open');
  });

  it('Lightning Bolt reverses off walls and stuns', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 3 });
    place(s, 'p1', { x: 2, y: 3 });
    s.board.edges[edgeKeyOf({ x: 2, y: 3 }, 'E')].kind = 'wall';
    const lb = give(s, 'p0', 'elemental-lightning-bolt');
    const e = give(s, 'p0', 'elemental-energy-4');
    act(s, 'p0', { type: 'cast', cardId: lb, target: { kind: 'none' }, params: { dir: 'E' }, energyCardIds: [e] });
    pass(s);
    // path: (2,3) hit, wall -> re-enter (2,3) hit, (1,3) hits caster, (0,3)
    expect(P(s, 'p1').life).toBe(9);
    expect(P(s, 'p0').life).toBe(12);
    expect(P(s, 'p1').stun).toBe(1);
  });

  it('Zot can stun for 2 turns', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p1', { x: 3, y: 2 });
    const z = give(s, 'p0', 'cantrip-zot');
    act(s, 'p0', { type: 'cast', cardId: z, target: { kind: 'wizard', playerId: 'p1' }, params: { mode: 'stun' } });
    pass(s);
    expect(P(s, 'p1').stun).toBe(2);
  });

  it('every base card has an implementation or is passive', async () => {
    const { ALL_CARDS, IMPLS, slug } = await import('../src/index.js');
    const passive = new Set(['bloodshard', 'lifestone', 'mightstone', 'powerstone', 'speedstone', 'spellstone', 'visionstone', 'fire-cloak', 'around-the-corner', 'add', 'astral-projection']);
    const missing = ALL_CARDS.filter((c) => c.type !== 'energy' && !IMPLS[slug(c.name)] && !passive.has(slug(c.name))).map((c) => c.name);
    expect(missing).toEqual([]);
  });
});

describe('checkStep', () => {
  it('stone blocks always block movement, even with ignoreWalls (wiz-war-to6)', () => {
    const s = setup();
    clearWalls(s);
    const p = s.players.find((q) => q.id === 'p0')!;
    place(s, 'p0', { x: 2, y: 2 });
    const st = step(s.board, p.pos, 'E')!;
    s.objects.push({ id: 'o-test', kind: 'stone-block', pos: { ...st.to }, cracks: 0 } as (typeof s.objects)[number]);
    expect(checkStep(s, p, 'E')).toMatchObject({ ok: false, reason: 'blocked' });
    expect(checkStep(s, p, 'E', { ignoreWalls: true })).toMatchObject({ ok: false, reason: 'blocked' });
    s.objects = [];
    expect(checkStep(s, p, 'E').ok).toBe(true);
  });
});
