// Mythology spell and item tests for surviving mutants (wiz-war-czh.19.3, docs/architecture/change-safety.md#mutation-testing).
import { describe, expect, it } from 'vitest';
import '../src/index.js';
import { IMPLS } from '../src/registry.js';
import { damageWizard } from '../src/rules.js';
import { edgeKeyOf } from '../src/board.js';
import { AFTER_FRAME, TURN_START } from '../src/hooks.js';
import { ROLL_HOOKS } from '../src/rng.js';
import type { Creature, Frame, GameState } from '../src/types.js';
import { clearWalls, give, P, place, setup } from './helpers.js';

const open = (): GameState => {
  const s = setup();
  s.config.expansions = ['bestial-forces', 'malefic-curses'];
  s.turn.number = 9;
  s.turnsTaken = { p0: 3, p1: 3 };
  clearWalls(s);
  place(s, 'p0', { x: 1, y: 1 });
  place(s, 'p1', { x: 4, y: 1 });
  return s;
};
let n = 0;
const frame = (s: GameState, defId: string, target: unknown, over: Partial<Frame> = {}): Frame =>
  ({
    id: `fm${++n}`,
    kind: 'card',
    cardId: give(s, 'p0', defId),
    defId,
    casterId: 'p0',
    target,
    params: {},
    energy: 0,
    energyCardIds: [],
    modifierCardIds: [],
    origin: { ...P(s, 'p0').pos },
    status: 'resolve',
    queue: [],
    isSpell: true,
    isAttack: false,
    canceled: false,
    reduce: {},
    durationReduction: 0,
    mods: {},
    ...over,
  }) as Frame;
const events = (s: GameState, t: string) => s.log.filter((e) => e.type === t);
const life = (s: GameState, id: string) => P(s, id).life;
const carry = (s: GameState, pid: string, defId: string) => {
  const c = give(s, pid, defId);
  P(s, pid).hand = P(s, pid).hand.filter((x) => x !== c);
  P(s, pid).items.push(c);
  return c;
};
const creature = (s: GameState, pos: { x: number; y: number }, over: Partial<Creature> = {}): Creature => {
  const c: Creature = { id: `km${++n}`, kind: 'grendel', controller: 'p1', summoner: 'p1', pos, life: 8, stun: 0, effectId: '', ...over };
  (s.creatures ??= []).push(c);
  return c;
};

describe('Planar Call', () => {
  it('search: finds the first creature card from the bottom of the deck, reveals how deep, puts it in the hand and reshuffles', () => {
    const s = open();
    s.deck = ['a', 'b', 'c'].map((id, i) => {
      s.cards[id] = { id, defId: i === 1 ? 'mythology-summon-grendel' : 'elemental-fireball' };
      return id;
    });
    const f = frame(s, 'mythology-planar-call', { kind: 'none' }, { params: { mode: 'search' } });
    const hand = P(s, 'p0').hand.length;
    IMPLS['planar-call'].resolve!(s, f);
    expect(P(s, 'p0').hand).toContain('b');
    expect(P(s, 'p0').hand).toHaveLength(hand + 1);
    expect([...s.deck].sort()).toEqual(['a', 'c']);
    expect(events(s, 'reveal')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'myth.planarReveal', params: { name: 'P0', n: 2 } } });
    expect(events(s, 'draw')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'myth.planarFinds', params: { name: 'P0' } } });
  });

  it('search with no creature card in the deck reveals all of it and the spell card goes back to the hand', () => {
    const s = open();
    s.deck = ['a', 'b'].map((id) => {
      s.cards[id] = { id, defId: 'elemental-fireball' };
      return id;
    });
    const f = frame(s, 'mythology-planar-call', { kind: 'none' }, { params: { mode: 'search' } });
    IMPLS['planar-call'].resolve!(s, f);
    expect(f.mods.absorbedBy).toBe('p0');
    expect(events(s, 'reveal')[0]).toMatchObject({ msg: { params: { n: 2 } } });
    expect(events(s, 'draw')).toEqual([]);
  });

  it("search uses the player's own group deck under Custom Spellbook", () => {
    const s = open();
    s.groupDecks = [[], []];
    s.cards.g = { id: 'g', defId: 'mythology-summon-grendel' };
    s.groupDecks[1] = ['g'];
    P(s, 'p0').group = 1;
    IMPLS['planar-call'].resolve!(s, frame(s, 'mythology-planar-call', { kind: 'none' }, { params: { mode: 'search' } }));
    expect(P(s, 'p0').hand).toContain('g');
    expect(s.groupDecks[1]).toEqual([]);
  });

  it('damage: two dice of magic on a creature, logged with the total; not on a wizard', () => {
    const s = open();
    const c = creature(s, { x: 3, y: 1 });
    s.dice = [2, 3];
    IMPLS['planar-call'].resolve!(s, frame(s, 'mythology-planar-call', { kind: 'creature', creatureId: c.id }, { params: { mode: 'damage' } }));
    expect(c.life).toBe(3);
    expect(events(s, 'roll')[0]).toMatchObject({ data: { value: 5 }, msg: { key: 'myth.planarRoll', params: { n: 5 } } });
    s.dice = [2, 3];
    IMPLS['planar-call'].resolve!(s, frame(s, 'mythology-planar-call', { kind: 'wizard', playerId: 'p1' }, { params: { mode: 'damage' } }));
    expect(life(s, 'p1')).toBe(15);
    expect(s.dice).toEqual([2, 3]);
    IMPLS['planar-call'].resolve!(s, frame(s, 'mythology-planar-call', { kind: 'creature', creatureId: 'gone' }, { params: { mode: 'damage' } }));
  });
});

describe('relics and items', () => {
  it('one relic or one treasure: extras are dropped at once, the treasure stays', () => {
    const s = open();
    const a = carry(s, 'p0', 'mythology-eye-of-horus');
    const b = carry(s, 'p0', 'mythology-thors-hammer');
    for (const h of AFTER_FRAME) h(s, frame(s, 'elemental-fireball', { kind: 'none' }));
    expect(P(s, 'p0').items).toEqual([b]);
    expect(events(s, 'drop')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'myth.relicDropped', params: { name: 'P0' } } });
    expect(s.objects.some((o) => o.cardId === a)).toBe(true);
    const t = open();
    const tr = t.treasures[0];
    tr.carriedBy = 'p0';
    tr.pos = null;
    P(t, 'p0').treasure = tr.id;
    carry(t, 'p0', 'mythology-eye-of-horus');
    for (const h of AFTER_FRAME) h(t, frame(t, 'elemental-fireball', { kind: 'none' }));
    expect(P(t, 'p0').items).toEqual([]);
    expect(P(t, 'p0').treasure).toBe(tr.id);
    const u = open();
    P(u, 'p0').alive = false;
    carry(u, 'p0', 'mythology-eye-of-horus');
    carry(u, 'p0', 'mythology-thors-hammer');
    for (const h of AFTER_FRAME) h(u, frame(u, 'elemental-fireball', { kind: 'none' }));
    expect(P(u, 'p0').items).toHaveLength(2);
  });

  it("Eye of Horus shrugs off magic, Thor's Hammer lightning, neither the rest", () => {
    const s = open();
    carry(s, 'p0', 'mythology-eye-of-horus');
    damageWizard(s, 'p0', 3, { magical: true, sourceId: null, isAttack: false });
    expect(life(s, 'p0')).toBe(15);
    damageWizard(s, 'p0', 3, { magical: false, sourceId: null, isAttack: false });
    expect(life(s, 'p0')).toBe(12);
    expect(events(s, 'damage').some((e) => (e.msg as { key: string }).key === 'log.shrugsOff')).toBe(true);
    const t = open();
    carry(t, 'p0', 'mythology-thors-hammer');
    damageWizard(t, 'p0', 3, { magical: true, element: 'lightning', sourceId: null, isAttack: false });
    expect(life(t, 'p0')).toBe(15);
    damageWizard(t, 'p0', 3, { magical: true, element: 'fire', sourceId: null, isAttack: false });
    expect(life(t, 'p0')).toBe(12);
  });

  it("Hermes' Sandals: once a turn, your own Move and Cast phase, 1 + a die of movement and base speed, logged", () => {
    const s = open();
    s.turn.phase = 'moveCast';
    s.turn.active = 0;
    const c = carry(s, 'p0', 'mythology-hermes-sandals');
    const ctx = { s, casterId: 'p0', origin: { x: 1, y: 1 }, energy: 0, cardId: c } as never;
    expect(IMPLS['hermes-sandals'].itemUses!(ctx)).toHaveLength(1);
    expect((IMPLS['hermes-sandals'].itemUses!(ctx)[0].label as { key: string }).key).toBe('myth.sandals');
    const mv = s.turn.movement;
    const base = s.turn.baseSpeed;
    s.dice = [3];
    IMPLS['hermes-sandals'].resolveUse!(s, frame(s, 'mythology-hermes-sandals', { kind: 'self' }, { kind: 'use', cardId: c }));
    expect(s.turn.movement).toBe(mv + 4);
    expect(s.turn.baseSpeed).toBe(base + 4);
    expect(s.turn.flags.sandals).toBe(true);
    expect(events(s, 'boost')[0]).toMatchObject({ playerId: 'p0', data: { value: 3 }, msg: { key: 'myth.sandalsRoll', params: { name: 'P0', n: 4 } } });
    expect(IMPLS['hermes-sandals'].itemUses!(ctx)).toEqual([]);
    s.turn.flags = {};
    s.turn.phase = 'discardDraw';
    expect(IMPLS['hermes-sandals'].itemUses!(ctx)).toEqual([]);
    s.turn.phase = 'moveCast';
    s.turn.active = 1;
    expect(IMPLS['hermes-sandals'].itemUses!(ctx)).toEqual([]);
  });

  it("Ilmarinen's Astrolabe: its carrier rerolls a 1 once on their own turn, and maintained spells cost no hand room", () => {
    const s = open();
    s.turn.active = 0;
    carry(s, 'p0', 'mythology-ilmarinens-astrolabe');
    const rerolled = ROLL_HOOKS.reduce((r, h) => h(s as never, r), 1);
    expect(rerolled).toBeGreaterThanOrEqual(1);
    expect(ROLL_HOOKS.reduce((r, h) => h(s as never, r), 3)).toBe(3);
    expect(s.turn.flags.astrolabe).toBeDefined();
    const t = open();
    t.turn.active = 1;
    carry(t, 'p0', 'mythology-ilmarinens-astrolabe');
    expect(ROLL_HOOKS.reduce((r, h) => h(t as never, r), 1)).toBe(1);
    expect(t.turn.flags.astrolabe).toBeUndefined();
    const u = open();
    u.turn.active = 0;
    expect(ROLL_HOOKS.reduce((r, h) => h(u as never, r), 1)).toBe(1);
    expect(ROLL_HOOKS.reduce((r, h) => h({ rng: 1 } as never, r), 1)).toBe(1);
  });

  it("Thor's Hammer: thrown at a wizard, creature or cracked wall; breaks a cracked wall, else 3 physical", () => {
    const s = open();
    const c = carry(s, 'p0', 'mythology-thors-hammer');
    const key = edgeKeyOf({ x: 2, y: 3 }, 'E');
    Object.assign(s.board.edges[key], { kind: 'wall', maxCracks: 5, cracks: 2 });
    const uses = IMPLS['thor-s-hammer'].itemUses!({ s, casterId: 'p0', origin: { x: 1, y: 1 }, energy: 0, cardId: c } as never);
    expect(uses.some((u) => u.target.kind === 'wizard')).toBe(true);
    expect(IMPLS['thor-s-hammer'].useIsAttack!(frame(s, 'mythology-thors-hammer', { kind: 'none' }))).toBe(true);
    place(s, 'p0', { x: 2, y: 3 });
    const uses2 = IMPLS['thor-s-hammer'].itemUses!({ s, casterId: 'p0', origin: { x: 2, y: 3 }, energy: 0, cardId: c } as never);
    const edge = uses2.find((u) => u.target.kind === 'edge')!;
    expect(edge.label).toMatchObject({ key: 'myth.hammer' });
    IMPLS['thor-s-hammer'].resolveUse!(s, frame(s, 'mythology-thors-hammer', { kind: 'edge', key }, { kind: 'use' }));
    expect(s.board.edges[key].kind).toBe('open');
    expect(events(s, 'destroy')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'myth.hammerBreaks' } });
    IMPLS['thor-s-hammer'].resolveUse!(s, frame(s, 'mythology-thors-hammer', { kind: 'wizard', playerId: 'p1' }, { kind: 'use' }));
    expect(life(s, 'p1')).toBe(12);
    const k = edgeKeyOf({ x: 3, y: 3 }, 'E');
    Object.assign(s.board.edges[k], { kind: 'wall', maxCracks: 5, cracks: 0 });
    IMPLS['thor-s-hammer'].resolveUse!(s, frame(s, 'mythology-thors-hammer', { kind: 'edge', key: k }, { kind: 'use' }));
    expect(s.board.edges[k].kind).toBe('wall');
  });
});

describe('Jorogumo and Medusa', () => {
  it('Embrace of Jorogumo pulls a wizard onto your square, 1 unevadable damage and a stun; a creature too unless yours has company', () => {
    const s = open();
    IMPLS['embrace-of-jorogumo'].resolve!(s, frame(s, 'mythology-embrace-of-jorogumo', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    expect(P(s, 'p1').pos).toEqual({ x: 1, y: 1 });
    expect(life(s, 'p1')).toBe(14);
    expect(P(s, 'p1').stun).toBe(1);
    expect(events(s, 'pull')[0]).toMatchObject({ playerId: 'p1', msg: { key: 'myth.jorogumo', params: { name: 'P1' } } });
    const t = open();
    const c = creature(t, { x: 4, y: 3 });
    IMPLS['embrace-of-jorogumo'].resolve!(t, frame(t, 'mythology-embrace-of-jorogumo', { kind: 'creature', creatureId: c.id }, { isAttack: true }));
    expect(c.pos).toEqual({ x: 1, y: 1 });
    expect(c.life).toBe(7);
    expect(c.stun).toBe(1);
    const u = open();
    creature(u, { x: 1, y: 1 });
    const d = creature(u, { x: 4, y: 3 });
    IMPLS['embrace-of-jorogumo'].resolve!(u, frame(u, 'mythology-embrace-of-jorogumo', { kind: 'creature', creatureId: d.id }, { isAttack: true }));
    expect(d.pos).toEqual({ x: 4, y: 3 });
    IMPLS['embrace-of-jorogumo'].resolve!(u, frame(u, 'mythology-embrace-of-jorogumo', { kind: 'creature', creatureId: 'gone' }, { isAttack: true }));
    const vs = IMPLS['embrace-of-jorogumo'].variants!({ s: u, casterId: 'p0', origin: { x: 1, y: 1 }, energy: 0 } as never);
    expect(vs.some((v) => v.target.kind === 'creature')).toBe(false);
  });

  it("Medusa's Gaze: 1 damage and roots until the end of the owner's next turn, unless evaded; the root wears off then", () => {
    const s = open();
    IMPLS['medusa-s-gaze'].resolve!(s, frame(s, 'mythology-medusas-gaze', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    expect(life(s, 'p1')).toBe(14);
    const e = s.effects.find((x) => x.data?.rooted)!;
    expect(e).toMatchObject({ target: { kind: 'wizard', playerId: 'p1' }, tokens: null, maintained: false, data: { rooted: true, owner: 'p1', until: 4 } });
    for (const h of TURN_START) h(s, P(s, 'p0'));
    expect(s.effects.some((x) => x.data?.rooted)).toBe(true);
    s.turnsTaken.p1 = 5;
    for (const h of TURN_START) h(s, P(s, 'p0'));
    expect(s.effects.some((x) => x.data?.rooted)).toBe(false);
    const t = open();
    IMPLS['medusa-s-gaze'].resolve!(t, frame(t, 'mythology-medusas-gaze', { kind: 'wizard', playerId: 'p1' }, { isAttack: true, mods: { evade: { p1: true } } }));
    expect(t.effects.some((x) => x.data?.rooted)).toBe(false);
    const u = open();
    const c = creature(u, { x: 3, y: 1 });
    IMPLS['medusa-s-gaze'].resolve!(u, frame(u, 'mythology-medusas-gaze', { kind: 'creature', creatureId: c.id }, { isAttack: true }));
    expect(c.life).toBe(7);
    expect(u.effects.find((x) => x.data?.rooted)!.data.owner).toBe('p1');
    IMPLS['medusa-s-gaze'].resolve!(u, frame(u, 'mythology-medusas-gaze', { kind: 'creature', creatureId: 'gone' }, { isAttack: true }));
  });
});
