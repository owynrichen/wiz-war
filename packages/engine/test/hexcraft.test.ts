// Hexcraft (Malefic Curses, specs/013-malefic-curses): a scenario test per card and the hex rules (rulings.md).
import { describe, expect, it } from 'vitest';
import { listActions } from '../src/legal.js';
import { baseSpeed } from '../src/rules.js';
import type { GameState } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

function game(): GameState {
  const s = setup();
  s.config.expansions = ['malefic-curses'];
  clearWalls(s);
  return s;
}
const endTurn = (s: GameState, pid: string) => {
  act(s, pid, { type: 'endMoveCast' });
  act(s, pid, { type: 'draw', count: 0 });
};
const castHex = (s: GameState, defId: string, pos: { x: number; y: number }) => {
  const c = give(s, 'p0', defId);
  act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'square', pos } });
  pass(s);
  return c;
};
const hexes = (s: GameState) => s.effects.filter((e) => e.data?.hex);

describe('hexes', () => {
  it("go only on empty, non-home squares in the caster's sector", () => {
    const s = game();
    const c = give(s, 'p0', 'hexcraft-hex-of-pain');
    const squares = listActions(s, 'p0')
      .filter((a) => a.action.type === 'cast' && a.action.cardId === c)
      .map((a) => (a.action as { target: { pos: { x: number; y: number } } }).target.pos);
    expect(squares.length).toBeGreaterThan(0);
    expect(squares.every((p) => p.x <= 4)).toBe(true);
    expect(squares.some((p) => p.x === 2 && p.y === 2)).toBe(false);
  });

  it('Hex of Pain hurts each wizard that enters, each time (MC-R8)', () => {
    const s = game();
    castHex(s, 'hexcraft-hex-of-pain', { x: 1, y: 2 });
    place(s, 'p1', { x: 0, y: 2 });
    s.dice = [2, 3];
    const life = P(s, 'p1').life;
    s.turn.active = 1;
    s.turn.movement = 3;
    act(s, 'p1', { type: 'move', dir: 'E' });
    expect(P(s, 'p1').life).toBe(life - 3);
    act(s, 'p1', { type: 'move', dir: 'W' });
    act(s, 'p1', { type: 'move', dir: 'E' });
    expect(P(s, 'p1').life).toBe(life - 3 - 4);
  });

  it('Hex of Amnesia discards a die roll of random cards', () => {
    const s = game();
    castHex(s, 'hexcraft-hex-of-amnesia', { x: 1, y: 2 });
    for (let i = 0; i < 4; i++) give(s, 'p1', 'cantrip-zot');
    place(s, 'p1', { x: 0, y: 2 });
    s.dice = [3];
    s.turn.active = 1;
    s.turn.movement = 3;
    act(s, 'p1', { type: 'move', dir: 'E' });
    expect(P(s, 'p1').hand.length).toBe(1);
  });

  it("Hex of Lethargy stuns (twice with a treasure) and ends the entering wizard's Move and Cast phase", () => {
    const s = game();
    castHex(s, 'hexcraft-hex-of-lethargy', { x: 1, y: 2 });
    place(s, 'p1', { x: 0, y: 2 });
    s.turn.active = 1;
    s.turn.movement = 3;
    act(s, 'p1', { type: 'move', dir: 'E' });
    expect(P(s, 'p1').stun).toBe(1);
    expect(s.turn.phase).not.toBe('moveCast');
  });

  it('Hex of Teleportation moves 3 squares in a random direction, through walls (MC-R9)', () => {
    const s = game();
    castHex(s, 'hexcraft-hex-of-teleportation', { x: 1, y: 2 });
    place(s, 'p1', { x: 0, y: 2 });
    s.turn.active = 1;
    s.turn.movement = 3;
    s.dice = [3]; // south
    act(s, 'p1', { type: 'move', dir: 'E' });
    // 3 squares south of (1,2) on a 5-high board wraps to (1,0)
    expect(P(s, 'p1').pos).toEqual({ x: 1, y: 0 });
  });

  it('teleporting onto a Stone Block costs 1 damage and goes one more square', () => {
    const s = game();
    castHex(s, 'hexcraft-hex-of-teleportation', { x: 1, y: 2 });
    s.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 4, y: 2 }, cracks: 0 });
    place(s, 'p1', { x: 0, y: 2 });
    s.turn.active = 1;
    s.turn.movement = 3;
    s.dice = [2]; // east
    const life = P(s, 'p1').life;
    act(s, 'p1', { type: 'move', dir: 'E' });
    expect(P(s, 'p1').pos).toEqual({ x: 5, y: 2 });
    expect(P(s, 'p1').life).toBe(life - 1);
  });

  it('a dispelled hex never triggers', () => {
    const s = game();
    castHex(s, 'hexcraft-hex-of-pain', { x: 1, y: 2 });
    const d = give(s, 'p0', 'cantrip-dispel');
    act(s, 'p0', { type: 'cast', cardId: d, target: { kind: 'effect', effectId: hexes(s)[0].id } });
    pass(s);
    expect(hexes(s)).toHaveLength(0);
  });

  it('do nothing in a base match (no expansion: the hook is off)', () => {
    const s = game();
    castHex(s, 'hexcraft-hex-of-pain', { x: 1, y: 2 });
    s.config.expansions = undefined;
    place(s, 'p1', { x: 0, y: 2 });
    const life = P(s, 'p1').life;
    s.turn.active = 1;
    s.turn.movement = 3;
    act(s, 'p1', { type: 'move', dir: 'E' });
    expect(P(s, 'p1').life).toBe(life);
  });
});

describe('Hexcraft spells', () => {
  it("Curse of Fire: 1 + a die now, then 1 fire damage at the caster's Time Passes", () => {
    const s = game();
    place(s, 'p1', { x: 4, y: 2 });
    const life = P(s, 'p1').life;
    s.dice = [2];
    const c = give(s, 'p0', 'hexcraft-curse-of-fire');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 3);
    endTurn(s, 'p0');
    endTurn(s, 'p1');
    expect(P(s, 'p1').life).toBe(life - 4);
  });

  it('Curse of Ice: 2 damage, base speed 2, no speed boosts; a Fire spell ends it', () => {
    const s = game();
    place(s, 'p1', { x: 4, y: 2 });
    const c = give(s, 'p0', 'hexcraft-curse-of-ice');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(baseSpeed(s, P(s, 'p1'))).toBe(2);
    const e = give(s, 'p1', 'conjuring-energy-4');
    s.turn.active = 1;
    expect(listActions(s, 'p1').some((a) => a.action.type === 'boost' && a.action.cardId === e)).toBe(false);
    s.turn.active = 0;
    const fb = give(s, 'p0', 'elemental-fireball');
    s.turn.attacks = 0;
    s.turnsTaken.p0 = 3;
    s.turn.attacked = false;
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(baseSpeed(s, P(s, 'p1'))).toBe(3);
  });

  it('Counter Curse cancels an attack and stops its caster casting counters', () => {
    const s = game();
    place(s, 'p1', { x: 4, y: 2 });
    const cc = give(s, 'p1', 'hexcraft-counter-curse');
    const fb = give(s, 'p0', 'elemental-fireball');
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    const f = s.stack[s.stack.length - 1];
    act(s, 'p1', { type: 'respond', cardId: cc, target: { kind: 'spell', frameId: f.id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life);
    expect(s.effects.some((x) => x.data?.noCounters === 'p0')).toBe(true);
  });

  it('Scourge deals damage equal to the cards in hand', () => {
    const s = game();
    place(s, 'p1', { x: 4, y: 2 });
    for (let i = 0; i < 3; i++) give(s, 'p1', 'cantrip-zot');
    const life = P(s, 'p1').life;
    const c = give(s, 'p0', 'hexcraft-scourge');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 3);
  });

  it('Stunning Gaze deals 2 and gives 2 stun tokens', () => {
    const s = game();
    place(s, 'p1', { x: 4, y: 2 });
    const life = P(s, 'p1').life;
    const c = give(s, 'p0', 'hexcraft-stunning-gaze');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 2);
    expect(P(s, 'p1').stun).toBe(2);
  });

  it('Terrify: the caster moves the target up to 3 squares', () => {
    const s = game();
    place(s, 'p1', { x: 4, y: 2 });
    const c = give(s, 'p0', 'hexcraft-terrify');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    act(s, 'p0', { type: 'choose', optionIds: ['N'] });
    act(s, 'p0', { type: 'choose', optionIds: ['N'] });
    act(s, 'p0', { type: 'choose', optionIds: ['stop'] });
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 0 });
  });

  it("Flux Shield reduces one source's damage by a die roll", () => {
    const s = game();
    place(s, 'p1', { x: 4, y: 2 });
    const fs = give(s, 'p1', 'hexcraft-flux-shield');
    const fb = give(s, 'p0', 'elemental-fireball');
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    s.dice = [3];
    act(s, 'p1', { type: 'respond', cardId: fs, target: { kind: 'spell', frameId: s.stack[s.stack.length - 1].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 2);
  });

  it("Beguile: the next neutral or extra attack spell is cast from the target's square", () => {
    const s = game();
    place(s, 'p1', { x: 7, y: 0 });
    place(s, 'p0', { x: 2, y: 2 });
    const b = give(s, 'p0', 'hexcraft-beguile');
    act(s, 'p0', { type: 'cast', cardId: b, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    // an extra attack, from p1's own square
    const z = give(s, 'p0', 'cantrip-zot');
    const zot = listActions(s, 'p0').filter((a) => a.action.type === 'cast' && a.action.cardId === z);
    expect(zot.length).toBeGreaterThan(0);
  });

  it('flash energy boosts spells, never speed (MC-R2)', () => {
    const s = game();
    const fe = give(s, 'p0', 'hexcraft-flash-energy-6');
    expect(listActions(s, 'p0').some((a) => a.action.type === 'boost' && a.action.cardId === fe)).toBe(false);
    expect(() => act(s, 'p0', { type: 'boost', cardId: fe })).toThrow();
    place(s, 'p1', { x: 4, y: 2 });
    const pt = give(s, 'p0', 'thaumaturgy-powerthrust');
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'cast', cardId: pt, target: { kind: 'wizard', playerId: 'p1' }, energyCardIds: [fe] });
    pass(s);
    expect(P(s, 'p1').life).toBeLessThan(life - 6);
  });
});
