import { describe, expect, it } from 'vitest';
import { hasLos, step } from '../src/board.js';
import { listActions } from '../src/legal.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

describe('3-player portals', () => {
  it('connect the openings around the missing quadrant', () => {
    const s = setup(3);
    expect(s.board.portals).toHaveLength(2);
    const a = step(s.board, { x: 4, y: 7 }, 'E');
    expect(a).toMatchObject({ to: { x: 7, y: 4 }, dir: 'N', wrapped: true });
    const back = step(s.board, { x: 7, y: 4 }, 'S');
    expect(back).toMatchObject({ to: { x: 4, y: 7 }, dir: 'W' });
    const outer = step(s.board, { x: 0, y: 7 }, 'W');
    expect(outer).toMatchObject({ to: { x: 7, y: 0 }, dir: 'S' });
    // ordinary wrap-around elsewhere is unchanged
    expect(step(s.board, { x: 9, y: 2 }, 'E')).toMatchObject({ to: { x: 0, y: 2 }, dir: 'E' });
  });

  it('carry line of sight and lightning around the corner', () => {
    const s = setup(3);
    clearWalls(s);
    expect(hasLos(s.board, { x: 3, y: 7 }, { x: 7, y: 3 })).toBe(true);
    place(s, 'p0', { x: 3, y: 7 });
    place(s, 'p1', { x: 7, y: 3 });
    place(s, 'p2', { x: 0, y: 0 });
    const lb = give(s, 'p0', 'elemental-lightning-bolt');
    const e = give(s, 'p0', 'elemental-energy-4');
    act(s, 'p0', { type: 'cast', cardId: lb, target: { kind: 'none' }, params: { dir: 'E' }, energyCardIds: [e] });
    pass(s);
    // (4,7) -> portal -> (7,4) -> (7,3): p1 is hit
    expect(P(s, 'p1').life).toBe(12);
  });

  it('do not exist in 2- or 4-player games', () => {
    expect(setup(2).board.portals).toBeUndefined();
    expect(setup(4).board.portals).toBeUndefined();
  });
});

describe('holding doors open (FAQ)', () => {
  function doorScene() {
    const s = setup();
    clearWalls(s);
    Object.assign(s.board.edges['v:2,1'], { kind: 'door', homeOf: 'p0', maxCracks: 3 });
    place(s, 'p0', { x: 1, y: 1 });
    place(s, 'p1', { x: 3, y: 1 });
    return s;
  }

  it('lets others through and does not block LOS while held', () => {
    const s = doorScene();
    expect(hasLos(s.board, { x: 1, y: 1 }, { x: 3, y: 1 })).toBe(false);
    const hold = listActions(s, 'p0').find((a) => a.action.type === 'holdDoor');
    expect(hold?.label).toMatch(/Hold the door/);
    act(s, 'p0', hold!.action);
    expect(s.board.edges['v:2,1'].heldBy).toBe('p0');
    expect(hasLos(s.board, { x: 1, y: 1 }, { x: 3, y: 1 })).toBe(true);
    // end p0's turn; p1 walks through the held door
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    act(s, 'p1', { type: 'move', dir: 'W' });
    act(s, 'p1', { type: 'move', dir: 'W' });
    expect(P(s, 'p1').pos).toEqual({ x: 1, y: 1 });
  });

  it('swings shut when the holder walks away, and at the start of their next turn', () => {
    const s = doorScene();
    act(s, 'p0', { type: 'holdDoor', key: 'v:2,1', hold: true });
    act(s, 'p0', { type: 'move', dir: 'N' });
    expect(s.board.edges['v:2,1'].heldBy).toBeUndefined();
    act(s, 'p0', { type: 'move', dir: 'S' });
    act(s, 'p0', { type: 'holdDoor', key: 'v:2,1', hold: true });
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    expect(s.board.edges['v:2,1'].heldBy).toBe('p0');
    act(s, 'p1', { type: 'endMoveCast' });
    act(s, 'p1', { type: 'draw', count: 0 });
    expect(s.board.edges['v:2,1'].heldBy).toBeUndefined();
  });

  it("cannot hold a door you can't open", () => {
    const s = doorScene();
    s.board.edges['v:2,1'].homeOf = 'p1';
    expect(listActions(s, 'p0').some((a) => a.action.type === 'holdDoor')).toBe(false);
    expect(() => act(s, 'p0', { type: 'holdDoor', key: 'v:2,1', hold: true })).toThrow(/cannot hold/);
  });
});

describe('Extra Arms', () => {
  it('picks up all items and a treasure for 1 movement point without ending the turn', () => {
    const s = setup();
    clearWalls(s);
    const t = s.treasures.find((x) => x.ownerId === 'p1')!;
    place(s, 'p0', t.pos!);
    for (const d of ['cantrip-large-rock', 'alchemy-lifestone']) {
      const c = give(s, 'p0', d);
      P(s, 'p0').hand.splice(P(s, 'p0').hand.indexOf(c), 1);
      s.objects.push({ id: `o-${c}`, kind: 'item', pos: { ...t.pos! }, cardId: c, cracks: 0 });
    }
    const ea = give(s, 'p0', 'mutation-extra-arms');
    act(s, 'p0', { type: 'cast', cardId: ea, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    const all = listActions(s, 'p0').find((a) => a.action.type === 'pickUp' && (a.action as any).all);
    expect(all?.label).toMatch(/2 item\(s\) \+ treasure/);
    const mv = s.turn.movement;
    act(s, 'p0', all!.action);
    pass(s);
    expect(P(s, 'p0').items).toHaveLength(2);
    expect(P(s, 'p0').treasure).toBe(t.id);
    expect(s.turn.movement).toBe(mv - 1);
    expect(s.turn.phase).toBe('moveCast');
  });
});
