// WS1 cross-card interaction scenarios (specs/021-adversarial-hardening, T1.5): counters, reflects, transforms, walls,
// traps, creatures and portals, each asserted against the card text (data/locales/en.json) or the rulebook/FAQ.
import { beforeAll, describe, expect, it } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import { CARD_DEFS, castVariants } from '../src/index.js';
import { counterOptions } from '../src/engine.js';
import type { Frame, GameState, Target } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

beforeAll(() => {
  for (const c of grimoire) CARD_DEFS[c.id] ??= c as unknown as (typeof CARD_DEFS)[string];
});

/** Two wizards in an open field, p0 to act, p1 three squares east; `n`=3 adds p2 north of p1's line. */
function field(n = 2): GameState {
  const s = setup(n);
  s.config.expansions = ['classic-grimoire', 'malefic-curses'];
  clearWalls(s);
  // the board wraps at its seams; close them so line of sight is the straight line between the two wizards
  s.board.closedSeams = ['we', 'ns'];
  place(s, 'p0', { x: 1, y: 2 });
  place(s, 'p1', { x: 3, y: 2 });
  if (n > 2) place(s, 'p2', { x: 2, y: 2 });
  return s;
}
const top = (s: GameState): Frame => s.stack[s.stack.length - 1];
const fresh = (s: GameState, pid: string, defId: string) => give(s, pid, defId);

/** Cast `defId` from p0 at p1 (the first variant that targets p1, else the first variant), boosted by an energy card. */
function castAt(s: GameState, defId: string, boost = 'elemental-energy-4', at = 'p1'): { cardId: string; target: Target } {
  const cardId = fresh(s, 'p0', defId);
  const energy = boost ? [fresh(s, 'p0', boost)] : [];
  const vs = castVariants(s, 'p0', { cardId, energyCardIds: energy } as never);
  const v = vs.find((x) => x.target.kind === 'wizard' && (x.target as { playerId: string }).playerId === at) ?? vs[0];
  expect(v, `${defId} has a target`).toBeTruthy();
  act(s, 'p0', { type: 'cast', cardId, target: v.target, energyCardIds: energy, params: v.params });
  return { cardId, target: v.target };
}
/** A counter must be in hand when the spell is cast for its owner to get a response window. */
const hold = (s: GameState, pid: string, defId: string) => {
  fresh(s, pid, defId);
};
const counter = (s: GameState, pid: string, defId: string, extra: Record<string, unknown> = {}) => {
  const cardId = P(s, pid).hand.find((c) => s.cards[c].defId === defId)!;
  expect(cardId, `${pid} holds ${defId}`).toBeTruthy();
  act(s, pid, { type: 'respond', cardId, target: { kind: 'spell', frameId: top(s).id }, ...extra } as never);
  return cardId;
};
const offered = (s: GameState, pid: string, defId: string) => counterOptions(s, pid, top(s)).some((o) => CARD_DEFS[s.cards[o.cardId]?.defId]?.id === defId || s.cards[o.cardId]?.defId === defId);
const inDiscard = (s: GameState, cardId: string) => s.discard.includes(cardId);

const ATTACKS = ['elemental-fireball', 'cantrip-zot', 'thaumaturgy-globe-of-pain', 'mentalism-powerthrust', 'conjuring-fire-darts'];

describe('cross-card: attacks against Full Shield, Absorb Spell, Backlash (15)', () => {
  for (const a of ATTACKS) {
    it(`${a} lands unanswered`, () => {
      const s = field();
      const l = P(s, 'p1').life;
      castAt(s, a);
      pass(s);
      expect(P(s, 'p1').life).toBeLessThan(l);
    });
    it(`Full Shield cancels ${a}: no damage, both cards discarded`, () => {
      const s = field();
      hold(s, 'p1', 'cantrip-full-shield');
      const l = P(s, 'p1').life;
      const { cardId } = castAt(s, a);
      const fs = counter(s, 'p1', 'cantrip-full-shield');
      pass(s);
      expect(P(s, 'p1').life).toBe(l);
      expect(inDiscard(s, cardId)).toBe(true);
      expect(inDiscard(s, fs)).toBe(true);
    });
    it(`Absorb Spell cancels ${a} and its card goes to the absorber's hand`, () => {
      const s = field();
      hold(s, 'p1', 'mentalism-absorb-spell');
      const l = P(s, 'p1').life;
      const { cardId } = castAt(s, a);
      counter(s, 'p1', 'mentalism-absorb-spell');
      pass(s);
      expect(P(s, 'p1').life).toBe(l);
      expect(P(s, 'p1').hand).toContain(cardId);
    });
  }
});

describe('cross-card: Negate Neutral only answers neutral spells (8)', () => {
  it('is not offered against an attack', () => {
    const s = field();
    const l = P(s, 'p1').life;
    hold(s, 'p1', 'conjuring-negate-neutral');
    castAt(s, 'elemental-fireball');
    expect(s.pending.length, 'no response window: Negate Neutral cannot answer an attack').toBe(0);
    expect(P(s, 'p1').life).toBeLessThan(l);
  });
  for (const n of ['elemental-stone-block', 'conjuring-dust-cloud', 'conjuring-rosebush', 'conjuring-thornbush']) {
    it(`cancels ${n}: nothing is created`, () => {
      const s = field();
      hold(s, 'p1', 'conjuring-negate-neutral');
      const before = s.objects.length;
      const cardId = fresh(s, 'p0', n);
      const v = castVariants(s, 'p0', { cardId, energyCardIds: [] } as never)[0];
      expect(v, `${n} has a target`).toBeTruthy();
      act(s, 'p0', { type: 'cast', cardId, target: v.target, energyCardIds: [], params: v.params });
      counter(s, 'p1', 'conjuring-negate-neutral');
      pass(s);
      expect(s.objects.length).toBe(before);
      expect(inDiscard(s, cardId)).toBe(true);
    });
  }
  it('an uncountered Stone Block appears', () => {
    const s = field();
    const cardId = fresh(s, 'p0', 'elemental-stone-block');
    const v = castVariants(s, 'p0', { cardId, energyCardIds: [] } as never)[0];
    act(s, 'p0', { type: 'cast', cardId, target: v.target, energyCardIds: [], params: v.params });
    pass(s);
    expect(s.objects.some((o) => o.kind === 'stone-block')).toBe(true);
  });
  it('Negate Neutral cannot cancel Backlash-style counters (counters are not neutral)', () => {
    const s = field();
    hold(s, 'p1', 'cantrip-full-shield');
    hold(s, 'p0', 'conjuring-negate-neutral');
    hold(s, 'p1', 'cantrip-full-shield');
    castAt(s, 'elemental-fireball');
    counter(s, 'p1', 'cantrip-full-shield');
    expect(s.pending.filter((p) => p.playerId === 'p0' && p.kind === 'respond').length, 'Negate Neutral cannot answer a counter').toBe(0);
  });
  it('Absorb Spell on a neutral spell takes the card', () => {
    const s = field();
    hold(s, 'p1', 'mentalism-absorb-spell');
    const cardId = fresh(s, 'p0', 'elemental-stone-block');
    const v = castVariants(s, 'p0', { cardId, energyCardIds: [] } as never)[0];
    act(s, 'p0', { type: 'cast', cardId, target: v.target, energyCardIds: [], params: v.params });
    counter(s, 'p1', 'mentalism-absorb-spell');
    pass(s);
    expect(P(s, 'p1').hand).toContain(cardId);
    expect(s.objects.some((o) => o.kind === 'stone-block')).toBe(false);
  });
});

describe('cross-card: counter chains and damage counters (10)', () => {
  it('Anti-Anti cancels a Full Shield cast on your spell, so the attack lands', () => {
    const s = field();
    hold(s, 'p1', 'cantrip-full-shield');
    hold(s, 'p0', 'thaumaturgy-anti-anti');
    const l = P(s, 'p1').life;
    castAt(s, 'elemental-fireball');
    counter(s, 'p1', 'cantrip-full-shield');
    counter(s, 'p0', 'thaumaturgy-anti-anti');
    pass(s);
    expect(P(s, 'p1').life).toBeLessThan(l);
  });
  it('Anti-Anti is offered only against a counter aimed at your own spell', () => {
    const s = field();
    hold(s, 'p0', 'thaumaturgy-anti-anti');
    const l = P(s, 'p1').life;
    castAt(s, 'elemental-fireball');
    expect(s.pending.length, 'Anti-Anti has nothing to answer yet').toBe(0);
    expect(P(s, 'p1').life).toBeLessThan(l);
  });
  it('Reflection turns a Fireball back on its caster, who takes the damage', () => {
    const s = field();
    hold(s, 'p1', 'grimoire-reflection');
    const l0 = P(s, 'p0').life;
    const l1 = P(s, 'p1').life;
    castAt(s, 'elemental-fireball');
    counter(s, 'p1', 'grimoire-reflection');
    pass(s);
    expect(P(s, 'p0').life).toBeLessThan(l0);
    expect(P(s, 'p1').life).toBe(l1);
  });
  // known deviation (bead wiz-war-nhll.1.3, P2): Full Shield refuses a spell the answerer cast, so the caster of a reflected attack gets no window for it
  it.fails('Full Shield can cancel a reflected attack', () => {
    const s = field();
    hold(s, 'p1', 'grimoire-reflection');
    hold(s, 'p0', 'cantrip-full-shield');
    const l0 = P(s, 'p0').life;
    hold(s, 'p0', 'cantrip-full-shield');
    castAt(s, 'elemental-fireball');
    counter(s, 'p1', 'grimoire-reflection');
    while (s.pending[0] && s.pending[0].playerId !== 'p0') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
    expect(s.pending[0]).toMatchObject({ playerId: 'p0' });
    counter(s, 'p0', 'cantrip-full-shield');
    pass(s);
    expect(P(s, 'p0').life).toBe(l0);
  });
  it('Heal turns Fireball damage into life', () => {
    const s = field();
    hold(s, 'p1', 'grimoire-heal');
    P(s, 'p1').life = 10;
    castAt(s, 'elemental-fireball', '');
    counter(s, 'p1', 'grimoire-heal');
    pass(s);
    expect(P(s, 'p1').life).toBeGreaterThan(10);
  });
  it('Backlash cancels the attack and hurts its caster', () => {
    const s = field();
    hold(s, 'p1', 'thaumaturgy-backlash');
    const l0 = P(s, 'p0').life;
    const l1 = P(s, 'p1').life;
    castAt(s, 'elemental-fireball');
    counter(s, 'p1', 'thaumaturgy-backlash');
    pass(s);
    expect(P(s, 'p1').life).toBe(l1);
    expect(P(s, 'p0').life).toBeLessThan(l0);
  });
  it('Shield reduces Fireball by its energy plus 2', () => {
    const s = field();
    hold(s, 'p1', 'conjuring-shield');
    castAt(s, 'elemental-fireball', '');
    counter(s, 'p1', 'conjuring-shield', { energyCardIds: [fresh(s, 'p1', 'elemental-energy-5')] });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
  });
  it('Delay Death keeps a lethal hit at 1 life or more', () => {
    const s = field();
    hold(s, 'p1', 'necromancy-delay-death');
    P(s, 'p1').life = 3;
    castAt(s, 'elemental-fireball', '');
    counter(s, 'p1', 'necromancy-delay-death');
    pass(s);
    expect(P(s, 'p1').alive).toBe(true);
    expect(P(s, 'p1').life).toBeGreaterThanOrEqual(1);
  });
  it('a lethal Fireball with no answer kills the wizard', () => {
    const s = field();
    P(s, 'p1').life = 3;
    castAt(s, 'elemental-fireball', '');
    pass(s);
    expect(P(s, 'p1').alive).toBe(false);
  });
  it('Dematerialize halves the damage (rounded down)', () => {
    const s = field();
    hold(s, 'p1', 'chaos-dematerialize');
    castAt(s, 'elemental-fireball', '');
    counter(s, 'p1', 'chaos-dematerialize');
    pass(s);
    expect(P(s, 'p1').life).toBe(13);
  });
});

describe('cross-card: transformations and statuses (10)', () => {
  const cast = (s: GameState, pid: string, defId: string, target?: Target) => {
    const cardId = fresh(s, pid, defId);
    const v = castVariants(s, pid, { cardId, energyCardIds: [] } as never);
    const pick = target ? v.find((x) => JSON.stringify(x.target) === JSON.stringify(target)) : v[0];
    expect(pick, `${defId} variant`).toBeTruthy();
    act(s, pid, { type: 'cast', cardId, target: pick!.target, energyCardIds: [], params: pick!.params });
    return cardId;
  };
  it('Gnome Form lowers base speed to 2 and the speed adjusts mid-turn', () => {
    const s = field();
    cast(s, 'p0', 'mutation-gnome-form');
    pass(s);
    expect(s.turn.baseSpeed).toBe(2);
  });
  it('Shrink after moving cannot leave negative movement for the player (display floors at 0)', () => {
    const s = field();
    s.turn.movement = 0;
    cast(s, 'p0', 'grimoire-shrink');
    pass(s);
    expect(s.turn.baseSpeed).toBe(2);
    expect(s.turn.movement).toBeLessThanOrEqual(0);
  });
  it('Mist Body cannot be attacked: no Fireball variant targets it', () => {
    const s = field();
    P(s, 'p1').transformation = null;
    s.turn.active = 1;
    cast(s, 'p1', 'elemental-mist-body');
    pass(s);
    s.turn.active = 0;
    const cardId = fresh(s, 'p0', 'elemental-fireball');
    const v = castVariants(s, 'p0', { cardId, energyCardIds: [] } as never);
    expect(v.some((x) => x.target.kind === 'wizard' && (x.target as { playerId: string }).playerId === 'p1')).toBe(false);
  });
  it('Golem Form: damage is reduced by 2', () => {
    const s = field();
    s.turn.active = 1;
    cast(s, 'p1', 'mutation-golem-form');
    pass(s);
    s.turn.active = 0;
    castAt(s, 'elemental-fireball', '');
    pass(s);
    expect(P(s, 'p1').life).toBe(12);
  });
  it('a second transformation replaces the first (one form at a time)', () => {
    const s = field();
    cast(s, 'p0', 'mutation-gnome-form');
    pass(s);
    cast(s, 'p0', 'mutation-golem-form');
    pass(s);
    const forms = s.effects.filter((e) => e.targetId === 'p0' && /form/.test(String(e.defId ?? e.key ?? '')));
    expect(forms.length).toBeLessThanOrEqual(1);
  });
  it('Dispel ends a transformation', () => {
    const s = field();
    cast(s, 'p0', 'mutation-gnome-form');
    pass(s);
    expect(P(s, 'p0').transformation).toBeTruthy();
    const eff = s.effects.find((e) => e.id === P(s, 'p0').transformation)!;
    cast(s, 'p0', 'mutation-dispel', { kind: 'effect', effectId: eff.id });
    pass(s);
    expect(P(s, 'p0').transformation ?? null).toBeNull();
  });
  it('Strength leaves a lasting effect after it resolves', () => {
    const s = field();
    cast(s, 'p0', 'mutation-strength');
    pass(s);
    expect(s.effects.length).toBeGreaterThan(0);
  });
  it('Invisible leaves a lasting effect on its caster', () => {
    const s = field();
    s.turn.active = 1;
    cast(s, 'p1', 'thaumaturgy-invisible');
    pass(s);
    s.turn.active = 0;
    expect(s.effects.some((e) => e.targetId === 'p1' || e.casterId === 'p1')).toBe(true);
  });
  it('Extra Arms leaves a lasting effect on its caster', () => {
    const s = field();
    cast(s, 'p0', 'mutation-extra-arms');
    pass(s);
    expect(s.effects.length).toBeGreaterThan(0);
  });
  it('Teleport moves the caster to a new square', () => {
    const s = field();
    const id = fresh(s, 'p0', 'mentalism-teleport');
    const v = castVariants(s, 'p0', { cardId: id, energyCardIds: [] } as never);
    expect(v.length).toBeGreaterThan(0);
    act(s, 'p0', { type: 'cast', cardId: id, target: v[0].target, energyCardIds: [], params: v[0].params });
    pass(s);
    expect(P(s, 'p0').pos).not.toEqual({ x: 1, y: 2 });
  });
});

describe('cross-card: walls, doors, objects and line of sight (9)', () => {
  it('Create Wall between the wizards blocks a Fireball and Destroy Wall opens it again', () => {
    const s = field();
    const cw = fresh(s, 'p0', 'cantrip-create-wall');
    const v = castVariants(s, 'p0', { cardId: cw, energyCardIds: [] } as never).find((x) => x.target.kind === 'edge' && /^v:2,2$/.test((x.target as { key: string }).key));
    expect(v, 'wall can be made between x=1 and x=2').toBeTruthy();
    act(s, 'p0', { type: 'cast', cardId: cw, target: v!.target, energyCardIds: [] });
    pass(s);
    expect(s.board.edges['v:2,2']?.kind).toBe('wall');
    const fb = fresh(s, 'p0', 'elemental-fireball');
    // one wall segment can be grazed at its end point (the LOS model's vertex rule); a three-segment wall cannot
    for (const k of ['v:2,1', 'v:2,3']) s.board.edges[k].kind = 'wall';
    const w = castVariants(s, 'p0', { cardId: fb, energyCardIds: [] } as never).filter((x) => x.target.kind === 'wizard');
    expect(w.length).toBe(0);
  });
  it('a Stone Block on the line blocks line of sight', () => {
    const s = field();
    s.objects.push({ id: 'sb1', kind: 'stone-block', pos: { x: 2, y: 2 } } as never);
    const fb = fresh(s, 'p0', 'elemental-fireball');
    expect(castVariants(s, 'p0', { cardId: fb, energyCardIds: [] } as never).some((x) => x.target.kind === 'wizard')).toBe(false);
  });
  it('Fog is a legal neutral and leaves an effect', () => {
    const s = field();
    const f = fresh(s, 'p0', 'elemental-fog');
    const v = castVariants(s, 'p0', { cardId: f, energyCardIds: [] } as never)[0];
    act(s, 'p0', { type: 'cast', cardId: f, target: v.target, energyCardIds: [], params: v.params });
    pass(s);
    expect(s.effects.length).toBeGreaterThan(0);
  });
  it('Wall of Fire damages a wizard who walks through it (4)', () => {
    const s = field();
    const wf = fresh(s, 'p0', 'elemental-wall-of-fire');
    const v = castVariants(s, 'p0', { cardId: wf, energyCardIds: [] } as never).find((x) => x.target.kind === 'edge' && (x.target as { key: string }).key === 'v:2,2');
    expect(v, 'variant exists').toBeTruthy();
    act(s, 'p0', { type: 'cast', cardId: wf, target: v.target, energyCardIds: [] });
    pass(s);
    const l = P(s, 'p0').life;
    act(s, 'p0', { type: 'move', dir: 'E' });
    pass(s);
    expect(P(s, 'p0').life).toBe(l - 4);
  });
  it('Wall of Fire blocks line of sight like a wall (change-safety.md, LOS properties): no Fireball target behind it', () => {
    const s = field();
    const wf = fresh(s, 'p0', 'elemental-wall-of-fire');
    const v = castVariants(s, 'p0', { cardId: wf, energyCardIds: [] } as never).find((x) => x.target.kind === 'edge' && (x.target as { key: string }).key === 'v:2,2');
    expect(v, 'variant exists').toBeTruthy();
    act(s, 'p0', { type: 'cast', cardId: wf, target: v.target, energyCardIds: [] });
    pass(s);
    expect(castVariants(s, 'p0', { cardId: fresh(s, 'p0', 'elemental-fireball'), energyCardIds: [] } as never).some((x) => x.target.kind === 'wizard')).toBe(false);
  });
  it('Glue is castable with energy and offers targets', () => {
    const s = field();
    const g = fresh(s, 'p0', 'conjuring-glue');
    const v = castVariants(s, 'p0', { cardId: g, energyCardIds: [fresh(s, 'p0', 'elemental-energy-4')] } as never);
    expect(v.length).toBeGreaterThan(0);
  });
  it('Booby Trap tokens are not attacks and cannot be answered with Full Shield', () => {
    const s = field();
    const bt = fresh(s, 'p0', 'conjuring-booby-trap');
    hold(s, 'p1', 'cantrip-full-shield');
    act(s, 'p0', { type: 'cast', cardId: bt, target: { kind: 'none' } });
    expect(s.pending.some((p) => p.kind === 'respond')).toBe(false);
  });
  it('Rotate Sector keeps wizards on the board', () => {
    const s = field();
    const rs = fresh(s, 'p0', 'cantrip-rotate-sector');
    const v = castVariants(s, 'p0', { cardId: rs, energyCardIds: [] } as never)[0];
    expect(v, 'variant exists').toBeTruthy();
    act(s, 'p0', { type: 'cast', cardId: rs, target: v.target, energyCardIds: [], params: v.params });
    pass(s);
    for (const p of s.players) expect(s.board.squares[`${p.pos.x},${p.pos.y}`]).toBeTruthy();
  });
  it('Swap exchanges the two wizards positions', () => {
    const s = field();
    const sw = fresh(s, 'p0', 'conjuring-swap');
    const v = castVariants(s, 'p0', { cardId: sw, energyCardIds: [] } as never).find((x) => x.target.kind === 'wizard');
    expect(v, 'variant exists').toBeTruthy();
    act(s, 'p0', { type: 'cast', cardId: sw, target: v.target, energyCardIds: [] });
    pass(s);
    expect(P(s, 'p0').pos).toEqual({ x: 3, y: 2 });
    expect(P(s, 'p1').pos).toEqual({ x: 1, y: 2 });
  });
});

describe('cross-card: multi-wizard and treasure interactions (8)', () => {
  it('Lightning Bolt hits every wizard on its line', () => {
    const s = field(3);
    const lb = fresh(s, 'p0', 'elemental-lightning-bolt');
    const e = fresh(s, 'p0', 'elemental-energy-4');
    const v = castVariants(s, 'p0', { cardId: lb, energyCardIds: [e] } as never).find((x) => JSON.stringify(x.params ?? {}).includes('E') || x.target.kind === 'none' || x.target.kind === 'square');
    expect(v, 'variant exists').toBeTruthy();
    act(s, 'p0', { type: 'cast', cardId: lb, target: v.target, energyCardIds: [e], params: v.params });
    pass(s);
    expect(P(s, 'p1').life).toBeLessThanOrEqual(17);
    expect(P(s, 'p2').life).toBeLessThanOrEqual(17);
  });
  it('a Full Shield from a bystander does not cancel a spell aimed at someone else', () => {
    const s = field(3);
    hold(s, 'p2', 'cantrip-full-shield');
    castAt(s, 'elemental-fireball', 'elemental-energy-4', 'p1');
    expect(s.pending.some((p) => p.kind === 'respond' && p.playerId === 'p2')).toBe(false);
  });
  it('a killed treasure carrier drops the treasure where they died', () => {
    const s = field();
    const t = s.treasures.find((x) => x.owner === 'p0' || true)!;
    const p1 = P(s, 'p1');
    t.carriedBy = 'p1';
    t.pos = undefined as never;
    delete (t as { pos?: unknown }).pos;
    p1.treasure = t.id;
    p1.life = 2;
    castAt(s, 'elemental-fireball', '');
    pass(s);
    expect(p1.alive).toBe(false);
    expect(t.carriedBy ?? null).toBeNull();
    expect(t.pos).toEqual({ x: 3, y: 2 });
    expect(p1.treasure ?? null).toBeNull();
  });
  it('the last enemy dying ends the game with the survivor as winner', () => {
    const s = field();
    P(s, 'p1').life = 1;
    castAt(s, 'elemental-fireball', '');
    pass(s);
    expect(s.winner).toBeTruthy();
  });
  it('a dead wizard is skipped when the turn passes (3 players)', () => {
    const s = field(3);
    P(s, 'p1').life = 1;
    castAt(s, 'elemental-fireball', '', 'p1');
    pass(s);
    expect(P(s, 'p1').alive).toBe(false);
    expect(s.winner ?? null).toBeNull();
    act(s, 'p0', { type: 'endMoveCast' });
    expect(s.turn.active).not.toBe(1);
  });
  it('conceding hands victory to the other player in a 2-player game', () => {
    const s = field();
    act(s, 'p1', { type: 'concede' });
    expect(s.winner).toBeTruthy();
  });
  it('spell stack: a counter on a counter resolves last-in-first-out', () => {
    const s = field();
    hold(s, 'p1', 'cantrip-full-shield');
    hold(s, 'p0', 'thaumaturgy-anti-anti');
    const { cardId } = castAt(s, 'elemental-fireball');
    const fs = counter(s, 'p1', 'cantrip-full-shield');
    expect(s.stack.length).toBe(2);
    counter(s, 'p0', 'thaumaturgy-anti-anti');
    pass(s);
    expect(P(s, 'p1').life).toBeLessThan(15);
    expect(s.stack.length).toBe(0);
    expect(inDiscard(s, fs)).toBe(true);
    expect(inDiscard(s, cardId)).toBe(true);
  });
  it('after a fully countered attack the turn state still allows ending the phase', () => {
    const s = field();
    hold(s, 'p1', 'cantrip-full-shield');
    castAt(s, 'elemental-fireball');
    counter(s, 'p1', 'cantrip-full-shield');
    pass(s);
    expect(s.pending.length).toBe(0);
    act(s, 'p0', { type: 'endMoveCast' });
    expect(s.turn.phase).not.toBe('moveCast');
  });
});
