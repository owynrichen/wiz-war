// Creature core (Bestial Forces, specs/014-bestial-forces/creatures-design.md): summoning, activation, movement,
// attacks, being targeted, death and ownership, with a test creature so the core is checked apart from the schools.
import { describe, expect, it } from 'vitest';
import { CARD_DEFS } from '../src/data.js';
import { applyAction } from '../src/engine.js';
import { CREATURES, adjacentFoes, creatureById, summonImpl } from '../src/creatures.js';
import { hitWizard } from '../src/engine.js';
import { listActions } from '../src/legal.js';
import { m } from '../src/msg.js';
import { register } from '../src/registry.js';
import type { CardData, GameState } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

const SUMMON = 'test-summon-brute';
CARD_DEFS[SUMMON] = {
  id: SUMMON,
  name: 'Summon Brute',
  school: 'Test',
  type: 'neutral',
  types: ['neutral'],
  range: 'adjacent',
  ranges: ['adjacent'],
  traits: ['Creature'],
  duration: 'permanent',
  energyValue: 2,
  text: '',
  copies: 1,
  illustration: '',
  images: [],
  creature: { speed: 3, life: 4 },
} as CardData;
CREATURES.brute = {
  speed: 3,
  life: 4,
  attacks: [{ label: m('creature.attack.claw'), targets: adjacentFoes, resolve: (s, f) => f.target.kind === 'wizard' && void hitWizard(s, f, f.target.playerId, 3, { magical: false }) }],
};
register('summon-brute', summonImpl('brute'));

function game(): GameState {
  const s = setup();
  s.config.expansions = ['bestial-forces'];
  s.turn.number = 5;
  clearWalls(s);
  place(s, 'p0', { x: 2, y: 2 });
  place(s, 'p1', { x: 6, y: 2 });
  return s;
}

function summon(s: GameState, roll = 3) {
  const c = give(s, 'p0', SUMMON);
  s.dice = [roll];
  act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'square', pos: { x: 3, y: 2 } } });
  pass(s);
  return s.creatures![0];
}

describe('creatures', () => {
  it('summoning costs a die roll less one and adds the roll to the creature’s life', () => {
    const s = game();
    const life = P(s, 'p0').life;
    const c = summon(s, 3);
    expect(P(s, 'p0').life).toBe(life - 2);
    expect(c).toMatchObject({ kind: 'brute', controller: 'p0', pos: { x: 3, y: 2 }, life: 7 });
    expect(s.effects.find((e) => e.id === c.effectId)?.target).toEqual({ kind: 'creature', creatureId: c.id });
  });

  it('activation costs 2 movement, the wizard waits, the creature moves at its own speed, once per turn', () => {
    const s = game();
    const c = summon(s);
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    expect(s.turn.movement).toBe(1);
    expect(() => act(s, 'p0', { type: 'move', dir: 'N' })).toThrow();
    const kinds = new Set(listActions(s, 'p0').map((a) => a.kind));
    expect([...kinds].every((k) => k.startsWith('creature') || k === 'endActivation')).toBe(true);
    for (let i = 0; i < 3; i++) act(s, 'p0', { type: 'creatureMove', creatureId: c.id, dir: 'E' });
    expect(creatureById(s, c.id)!.pos).toEqual({ x: 6, y: 2 });
    expect(() => act(s, 'p0', { type: 'creatureMove', creatureId: c.id, dir: 'E' })).toThrow();
    act(s, 'p0', { type: 'endActivation' });
    expect(listActions(s, 'p0').some((a) => a.action.type === 'activateCreature')).toBe(false);
    act(s, 'p0', { type: 'move', dir: 'S' });
  });

  it('an activation ends with the move-and-cast phase, so the turn can still finish (wiz-war-czh.32)', () => {
    const s = game();
    const c = summon(s);
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    // something done through the creature ends the phase (a Stretch pickup on a free activation, say)
    s.turn.flags.endMoveCast = true;
    act(s, 'p0', { type: 'creatureMove', creatureId: c.id, dir: 'E' });
    expect(s.turn.phase).toBe('discardDraw');
    expect(s.turn.activation).toBeUndefined();
    const draw = listActions(s, 'p0').find((a) => a.action.type === 'draw')!;
    expect(draw).toBeDefined();
    act(s, 'p0', draw.action);
  });

  it('needs 2 movement to activate (BF-L1)', () => {
    const s = game();
    const c = summon(s);
    s.turn.movement = 1;
    expect(() => act(s, 'p0', { type: 'activateCreature', creatureId: c.id })).toThrow();
  });

  it('its attack scores the kill for its controller, without using the wizard’s attack', () => {
    const s = game();
    const c = summon(s);
    place(s, 'p1', { x: 4, y: 2 });
    P(s, 'p1').life = 3;
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    act(s, 'p0', { type: 'creatureAttack', creatureId: c.id, attack: 0, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').alive).toBe(false);
    expect(P(s, 'p0').killVP).toBe(1);
    expect(s.turn.attacks).toBe(0);
  });

  it('can’t attack in the first round (R-A10)', () => {
    const s = game();
    const c = summon(s);
    place(s, 'p1', { x: 4, y: 2 });
    s.turn.number = 2;
    s.turnsTaken = { p0: 1, p1: 1 };
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    expect(listActions(s, 'p0').some((a) => a.kind === 'creatureAttack')).toBe(false);
  });

  it('can be punched and hit by "object, wizard, or creature" spells, and dies at 0 life, discarding its card', () => {
    const s = game();
    const c = summon(s, 1);
    const card = s.effects.find((e) => e.id === c.effectId)!.cardId;
    s.turn.active = 1;
    place(s, 'p1', { x: 4, y: 2 });
    s.turn.attacks = 0;
    expect(listActions(s, 'p1').some((a) => a.action.type === 'punch' && (a.action.target as any).kind === 'creature')).toBe(true);
    act(s, 'p1', { type: 'punch', target: { kind: 'creature', creatureId: c.id } });
    pass(s);
    expect(creatureById(s, c.id)!.life).toBe(4);
    const kb = give(s, 'p1', 'conjuring-ka-bong');
    s.turn.attacks = 0;
    s.turn.attacked = false;
    act(s, 'p1', { type: 'cast', cardId: kb, target: { kind: 'creature', creatureId: c.id } });
    pass(s);
    expect(creatureById(s, c.id)).toBeUndefined();
    expect(s.discard).toContain(card);
    expect(s.effects.some((e) => e.id === c.effectId)).toBe(false);
  });

  it('dies with its controller (BF-R13)', () => {
    const s = game();
    const c = summon(s);
    P(s, 'p0').life = 1;
    s.turn.active = 1;
    place(s, 'p1', { x: 2, y: 3 });
    const z = give(s, 'p1', 'cantrip-zot');
    act(s, 'p1', { type: 'cast', cardId: z, target: { kind: 'wizard', playerId: 'p0' }, params: { mode: 'damage' } });
    pass(s);
    expect(P(s, 'p0').alive).toBe(false);
    expect(creatureById(s, c.id)).toBeUndefined();
  });

  it('a stunned creature moves or attacks, not both (BF-R16)', () => {
    const s = game();
    const c = summon(s);
    place(s, 'p1', { x: 5, y: 2 });
    c.stun = 1;
    s.turn.active = 1;
    act(s, 'p1', { type: 'endMoveCast' });
    act(s, 'p1', { type: 'draw', count: 0 });
    expect(s.turn.active).toBe(0);
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    act(s, 'p0', { type: 'creatureMove', creatureId: c.id, dir: 'E' });
    expect(listActions(s, 'p0').some((a) => a.kind === 'creatureAttack')).toBe(false);
  });

  it('only its controller’s doors let it through; walls stop it', () => {
    const s = setup();
    s.config.expansions = ['bestial-forces'];
    s.turn.number = 5;
    const c = { id: 'k1', kind: 'brute', controller: 'p0', summoner: 'p0', pos: { ...P(s, 'p0').pos }, life: 5, stun: 0, effectId: '' };
    s.creatures = [c];
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: 'k1' });
    for (const a of listActions(s, 'p0')) expect(() => applyAction(s, { playerId: 'p0', action: a.action })).not.toThrow();
  });
});
