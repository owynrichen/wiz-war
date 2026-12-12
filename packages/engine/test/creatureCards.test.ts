// Base and Malefic Curses cards that name creatures (wiz-war-pjh.1.19): a scenario per card or helper family.
import { describe, expect, it } from 'vitest';
import { edgeKeyOf, edgeSquares } from '../src/board.js';
import { CREATURES, adjacentFoes, creatureById, creatureForm, creatureSpeed, attacksOf } from '../src/creatures.js';
import { hitWizard } from '../src/engine.js';
import { listActions } from '../src/legal.js';
import { m } from '../src/msg.js';
import type { Creature, GameState, Target } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

CREATURES['test-brute'] = {
  speed: 3,
  life: 6,
  attacks: [{ label: m('creature.attack.claw'), targets: adjacentFoes, resolve: (s, f) => f.target.kind === 'wizard' && void hitWizard(s, f, f.target.playerId, 1, { magical: false }) }],
};

function game(expansions: ('bestial-forces' | 'malefic-curses')[] = ['bestial-forces', 'malefic-curses']): GameState {
  const s = setup();
  s.config.expansions = expansions;
  s.turn.number = 9;
  clearWalls(s);
  place(s, 'p0', { x: 2, y: 2 });
  place(s, 'p1', { x: 2, y: 6 });
  return s;
}
let n = 0;
function brute(s: GameState, pos = { x: 4, y: 2 }, controller = 'p1', life = 10): Creature {
  const c: Creature = { id: `kb${++n}`, kind: 'test-brute', controller, summoner: controller, pos, life, stun: 0, effectId: `none${n}` };
  (s.creatures ??= []).push(c);
  return c;
}
const ct = (c: Creature): Target => ({ kind: 'creature', creatureId: c.id });
function cast(s: GameState, defId: string, target: Target, extra: Record<string, unknown> = {}) {
  const id = give(s, 'p0', defId);
  s.turn.attacks = 0;
  s.turn.attacked = false;
  act(s, 'p0', { type: 'cast', cardId: id, target, ...extra } as never);
  pass(s);
  return id;
}
const life = (s: GameState, c: Creature) => creatureById(s, c.id)?.life ?? 0;
const variantsOf = (s: GameState, defId: string) => {
  const id = give(s, 'p0', defId);
  return listActions(s, 'p0').filter((a) => a.cardId === id);
};

describe('single-target cards on creatures', () => {
  it('Acid Bath: burns 2 each time its caster’s turn begins', () => {
    const s = game();
    const c = brute(s);
    cast(s, 'alchemy-acid-bath', ct(c));
    expect(s.effects.some((e) => e.target.kind === 'creature')).toBe(true);
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    act(s, 'p1', { type: 'endMoveCast' });
    act(s, 'p1', { type: 'draw', count: 0 });
    expect(life(s, c)).toBe(8);
  });

  it('Ka-Bong!: 4 physical and a stun', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 });
    cast(s, 'conjuring-ka-bong', ct(c));
    expect(life(s, c)).toBe(6);
    expect(creatureById(s, c.id)!.stun).toBe(1);
  });

  it('Prismatic Bolt, Waterbolt, Globe of Pain, Spectral Grasp and Screaming Skull damage a creature', () => {
    for (const [defId, extra, lost] of [
      ['chaos-prismatic-bolt', {}, 3],
      ['elemental-waterbolt', { params: { damage: 1, dir: 'E' } }, 1],
      ['thaumaturgy-globe-of-pain', {}, 1],
      ['necromancy-spectral-grasp', {}, 1],
      ['necromancy-screaming-skull', {}, 2],
    ] as const) {
      const s = game();
      const c = brute(s, { x: 3, y: 2 });
      s.dice = [2];
      cast(s, defId, ct(c), extra);
      expect(life(s, c), defId).toBe(10 - lost);
    }
  });

  it('Terrify: the Boggart drops its treasure', () => {
    const s = game();
    const c = brute(s, { x: 4, y: 2 });
    c.kind = 'boggart';
    const t = s.treasures[0];
    t.carriedBy = c.id;
    t.pos = null;
    c.carrying = t.id;
    s.dice = [4];
    cast(s, 'hexcraft-terrify', ct(c));
    expect(t.pos).toEqual({ x: 4, y: 2 });
  });

  it('Heave-Ho: the treasure thrown at a creature hits it for the distance', () => {
    const s = game();
    const c = brute(s, { x: 5, y: 2 });
    const t = s.treasures[0];
    t.carriedBy = 'p0';
    t.pos = null;
    P(s, 'p0').treasure = t.id;
    cast(s, 'mutation-heave-ho', ct(c));
    expect(life(s, c)).toBe(7);
    expect(t.pos).toEqual({ x: 5, y: 2 });
  });
});

describe('movement cards on creatures', () => {
  it('Swap: the wizard and the creature trade squares', () => {
    const s = game();
    const c = brute(s, { x: 6, y: 2 });
    cast(s, 'conjuring-swap', ct(c));
    expect(P(s, 'p0').pos).toEqual({ x: 6, y: 2 });
    expect(creatureById(s, c.id)!.pos).toEqual({ x: 2, y: 2 });
  });

  it('Mental Force: pushes a creature along a path, into a Rosebush', () => {
    const s = game();
    const c = brute(s, { x: 5, y: 2 });
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 7, y: 2 }, cracks: 0 });
    const opt = variantsOf(s, 'mentalism-mental-force').find((a) => (a.action as any).target.kind === 'creature' && JSON.stringify((a.action as any).params.path) === '["E","E"]');
    expect(opt).toBeTruthy();
    act(s, 'p0', opt!.action);
    pass(s);
    expect(creatureById(s, c.id)!.pos).toEqual({ x: 7, y: 2 });
    expect(life(s, c)).toBe(7);
  });
});

describe('areas and lines', () => {
  it('Psychic Storm: hits creatures in the storm', () => {
    const s = game();
    const c = brute(s, { x: 5, y: 3 });
    cast(s, 'mentalism-psychic-storm', { kind: 'square', pos: { x: 5, y: 2 } });
    expect(life(s, c)).toBe(9);
  });

  it('Lightning Bolt: 3 lightning and a stun to creatures in its path', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 });
    cast(s, 'elemental-lightning-bolt', { kind: 'none' }, { params: { dir: 'E' }, energyCardIds: [] });
    expect(life(s, c)).toBe(7);
    expect(creatureById(s, c.id)!.stun).toBe(1);
  });

  it('Chaos Shards: 3 to creatures in sight', () => {
    const s = game();
    const c = brute(s, { x: 5, y: 2 });
    cast(s, 'chaos-chaos-shards', { kind: 'none' });
    expect(life(s, c)).toBe(7);
  });

  it('Prismatic Storm: the roll to creatures in the sector', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 3 });
    s.dice = [1, 2];
    cast(s, 'chaos-prismatic-storm', { kind: 'none' });
    expect(life(s, c)).toBe(7);
  });

  it('Destroy Wall: 2 to creatures beside the wall', () => {
    const s = setup();
    s.config.expansions = ['bestial-forces'];
    const e = Object.values(s.board.edges).find((x) => x.kind === 'wall' && !x.outer && x.maxCracks !== null)!;
    // a creature on one side of a breakable wall, the caster in sight of it
    const sides = edgeSquares(e.key);
    const c = brute(s, sides[0]);
    P(s, 'p0').pos = { ...sides[0] };
    const id = give(s, 'p0', 'cantrip-destroy-wall');
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'edge', key: e.key } });
    pass(s);
    expect(life(s, c)).toBe(8);
  });

  it('Gravity: creatures drop what they carry', () => {
    const s = game();
    const c = brute(s, { x: 4, y: 2 });
    c.kind = 'boggart';
    const t = s.treasures[0];
    t.carriedBy = c.id;
    t.pos = null;
    c.carrying = t.id;
    cast(s, 'thaumaturgy-gravity', { kind: 'none' });
    expect(t.pos).toEqual({ x: 4, y: 2 });
  });
});

describe('entering squares (R-A7)', () => {
  function walk(s: GameState, c: Creature) {
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    act(s, 'p0', { type: 'creatureMove', creatureId: c.id, dir: 'E' });
  }
  for (const [kind, lost, stun] of [
    ['rosebush', 3, 0],
    ['tacks', 3, 0],
    ['thornbush', 1, 1],
  ] as const)
    it(`${kind}`, () => {
      const s = game();
      const c = brute(s, { x: 3, y: 2 }, 'p0');
      s.objects.push({ id: 'o1', kind, pos: { x: 4, y: 2 }, cracks: 0 });
      walk(s, c);
      expect(life(s, c)).toBe(10 - lost);
      expect(creatureById(s, c.id)!.stun).toBe(stun);
    });

  it('a real Booby Trap: 4 magical', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 }, 'p0');
    s.effects.push({
      id: 'et',
      cardId: give(s, 'p1', 'conjuring-booby-trap'),
      defId: 'conjuring-booby-trap',
      casterId: 'p1',
      target: { kind: 'none' },
      energy: 1,
      tokens: null,
      maintained: true,
      data: {},
    });
    s.objects.push({ id: 'tr', kind: 'trap', pos: { x: 4, y: 2 }, ownerId: 'p1', effectId: 'et', cracks: 0, data: { real: true } });
    walk(s, c);
    expect(life(s, c)).toBe(6);
  });

  it('Hex of Pain and Hex of Lethargy', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 }, 'p0');
    s.effects.push({
      id: 'hx',
      cardId: give(s, 'p1', 'hexcraft-hex-of-pain'),
      defId: 'hexcraft-hex-of-pain',
      casterId: 'p1',
      target: { kind: 'square', pos: { x: 4, y: 2 } },
      energy: 1,
      tokens: null,
      maintained: true,
      data: { hex: 'hex-of-pain' },
    });
    s.dice = [2];
    walk(s, c);
    expect(life(s, c)).toBe(7);
  });

  it('Wall of Fire: 4 fire crossing it', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 }, 'p0');
    s.board.edges[edgeKeyOf({ x: 3, y: 2 }, 'E')].overlay = 'fire';
    walk(s, c);
    expect(life(s, c)).toBe(6);
  });

  it('Disease: the carrier entering hurts creatures there', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 });
    cast(s, 'mutation-disease', { kind: 'wizard', playerId: 'p0' });
    act(s, 'p0', { type: 'move', dir: 'E' });
    expect(life(s, c)).toBe(7);
  });
});

describe('Mutation on creatures (BF-R15)', () => {
  it('a form on your creature: its speed, and a punch for Golem Form; damage less 2', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 }, 'p0');
    cast(s, 'mutation-golem-form', ct(c));
    expect(creatureForm(s, creatureById(s, c.id)!)).toBe('golem-form');
    expect(creatureSpeed(s, creatureById(s, c.id)!)).toBe(2);
    expect(attacksOf(s, creatureById(s, c.id)!)).toHaveLength(2);
  });

  it('Adrenaline: two attacks in one activation', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 }, 'p0');
    place(s, 'p1', { x: 4, y: 2 });
    cast(s, 'mutation-adrenaline', ct(c));
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    for (let i = 0; i < 2; i++) {
      act(s, 'p0', { type: 'creatureAttack', creatureId: c.id, attack: 0, target: { kind: 'wizard', playerId: 'p1' } });
      pass(s);
    }
    expect(listActions(s, 'p0').some((a) => a.kind === 'creatureAttack')).toBe(false);
  });

  it('Strength doubles its physical damage, not the wizard’s', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 }, 'p0');
    place(s, 'p1', { x: 4, y: 2 });
    cast(s, 'mutation-strength', ct(c));
    s.turn.movement = 3;
    const l = P(s, 'p1').life;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    act(s, 'p0', { type: 'creatureAttack', creatureId: c.id, attack: 0, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(l - 1);
  });

  it('Mad Dash: double movement on its next activation', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 }, 'p0');
    cast(s, 'mutation-mad-dash', ct(c));
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    expect(s.turn.activation!.movement).toBe(6);
  });
});

describe('striking back', () => {
  it('Fire Cloak burns the creature that hit, not its controller', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 2 }, 'p1');
    place(s, 'p1', { x: 3, y: 3 });
    const fc = give(s, 'p0', 'elemental-fire-cloak');
    act(s, 'p0', { type: 'cast', cardId: fc, target: { kind: 'none' } });
    s.turn.active = 1;
    s.turn.movement = 3;
    const l1 = P(s, 'p1').life;
    act(s, 'p1', { type: 'activateCreature', creatureId: c.id });
    act(s, 'p1', { type: 'creatureAttack', creatureId: c.id, attack: 0, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(life(s, c)).toBe(8);
    expect(P(s, 'p1').life).toBe(l1);
  });
});
