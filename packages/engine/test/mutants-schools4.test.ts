// Fourth round for the school files (wiz-war-czh.19.4, docs/architecture/change-safety.md#mutation-testing):
// Winged Strike, Magic Resistance, Phoenix Flames, Siren Song, Wrath of Quetzalcoatl, Zeus' Fury.
import { describe, expect, it } from 'vitest';
import '../src/index.js';
import { applyActionMut, counterOptions, castVariants } from '../src/index.js';
import { creatureById } from '../src/creatures.js';
import { edgeKeyOf } from '../src/board.js';
import { IMPLS } from '../src/registry.js';
import { killWizard } from '../src/rules.js';
import type { Creature, Frame, GameState } from '../src/types.js';
import { clearWalls, give, P, place, setup } from './helpers.js';

const open = (): GameState => {
  const s = setup();
  s.config.expansions = ['bestial-forces', 'malefic-curses'];
  s.turn.number = 9;
  s.turnsTaken = { p0: 3, p1: 3 };
  clearWalls(s);
  s.board.closedSeams = ['we', 'ns'];
  place(s, 'p0', { x: 1, y: 1 });
  place(s, 'p1', { x: 4, y: 1 });
  return s;
};
let n = 0;
const frame = (s: GameState, defId: string, target: unknown, over: Partial<Frame> = {}): Frame =>
  ({
    id: `fw${++n}`,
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
const creature = (s: GameState, pos: { x: number; y: number }, over: Partial<Creature> = {}): Creature => {
  const c: Creature = { id: `kw${++n}`, kind: 'grendel', controller: 'p1', summoner: 'p1', pos, life: 8, stun: 0, effectId: '', ...over };
  (s.creatures ??= []).push(c);
  return c;
};
const choose = (s: GameState, pid: string, id: string | string[]) => applyActionMut(s, { playerId: pid, action: { type: 'choose', optionIds: Array.isArray(id) ? id : [id] } });
const optionIds = (s: GameState) => (s.pending[0] as { options: { id: string }[] }).options.map((o) => o.id);
const variants = (s: GameState, pid: string, cardId: string) => castVariants(s, pid, { cardId, energyCardIds: [] } as never);

describe('Winged Strike', () => {
  it("flies into the target's square by the shortest walkable path, then 3 physical; walls make a detour, a creature stops beside a creature", () => {
    const s = open();
    IMPLS['winged-strike'].resolve!(s, frame(s, 'draconic-winged-strike', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    expect(P(s, 'p0').pos).toEqual({ x: 4, y: 1 });
    expect(life(s, 'p1')).toBe(12);
    const t = open();
    t.board.edges[edgeKeyOf({ x: 1, y: 1 }, 'E')].kind = 'wall';
    IMPLS['winged-strike'].resolve!(t, frame(t, 'draconic-winged-strike', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    expect(P(t, 'p0').pos).toEqual({ x: 4, y: 1 });
    const u = open();
    for (const d of ['N', 'E', 'S', 'W'] as const) u.board.edges[edgeKeyOf({ x: 4, y: 1 }, d)].kind = 'wall';
    IMPLS['winged-strike'].resolve!(u, frame(u, 'draconic-winged-strike', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    expect(P(u, 'p0').pos).toEqual({ x: 1, y: 1 });
    expect(life(u, 'p1')).toBe(15);
    const v = open();
    const c = creature(v, { x: 4, y: 1 });
    IMPLS['winged-strike'].resolve!(v, frame(v, 'draconic-winged-strike', { kind: 'creature', creatureId: c.id }, { isAttack: true }));
    expect(P(v, 'p0').pos).toEqual({ x: 4, y: 1 }); // a wizard shares the square
    expect(c.life).toBe(5);
    IMPLS['winged-strike'].resolve!(v, frame(v, 'draconic-winged-strike', { kind: 'creature', creatureId: 'gone' }, { isAttack: true }));
    IMPLS['winged-strike'].resolve!(v, frame(v, 'draconic-winged-strike', { kind: 'none' }));
  });

  it('through a drake the drake flies and logs; a stone block is flown around', () => {
    const s = open();
    const d = creature(s, { x: 1, y: 2 }, { kind: 'drake', controller: 'p0' });
    IMPLS['winged-strike'].resolve!(s, frame(s, 'draconic-winged-strike', { kind: 'wizard', playerId: 'p1' }, { isAttack: true, params: { via: d.id } }));
    expect(d.pos).toEqual({ x: 4, y: 1 });
    expect(P(s, 'p0').pos).toEqual({ x: 1, y: 1 });
    expect(life(s, 'p1')).toBe(12);
    expect(events(s, 'creatureMove').at(-1)).toMatchObject({ playerId: 'p0', data: { creatureId: d.id, to: { x: 4, y: 1 } }, msg: { key: 'creature.moves' } });
    const t = open();
    t.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 2, y: 1 }, cracks: 0 });
    IMPLS['winged-strike'].resolve!(t, frame(t, 'draconic-winged-strike', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    expect(P(t, 'p0').pos).toEqual({ x: 4, y: 1 });
  });

  it('is offered for targets in view that can be walked to, not your own square', () => {
    const s = open();
    const c = give(s, 'p0', 'draconic-winged-strike');
    expect(variants(s, 'p0', c).map((v) => v.target)).toEqual([{ kind: 'wizard', playerId: 'p1' }]);
    for (const d of ['N', 'E', 'S', 'W'] as const) s.board.edges[edgeKeyOf({ x: 4, y: 1 }, d)].kind = 'wall';
    expect(variants(s, 'p0', c)).toEqual([]);
  });
});

describe('Magic Resistance', () => {
  const attack = (s: GameState) => {
    const f = frame(s, 'elemental-fireball', { kind: 'wizard', playerId: 'p1' }, { isAttack: true });
    s.stack.push(f);
    return f;
  };
  const offered = (s: GameState, f: Frame, pid = 'p1') => counterOptions(s, pid, f).some((o) => s.cards[o.cardId].defId === 'draconic-magic-resistance');

  it('is offered against an uncanceled attack spell from someone else aimed at you or your creature', () => {
    const s = open();
    give(s, 'p1', 'draconic-magic-resistance');
    const f = attack(s);
    expect(offered(s, f)).toBe(true);
    const lab = counterOptions(s, 'p1', f).find((o) => s.cards[o.cardId].defId === 'draconic-magic-resistance')!.variants[0].label as { key: string };
    expect(lab.key).toBe('draco.resist');
    f.canceled = true;
    expect(offered(s, f)).toBe(false);
    f.canceled = false;
    f.isSpell = false;
    expect(offered(s, f)).toBe(false);
    f.isSpell = true;
    f.isAttack = false;
    expect(offered(s, f)).toBe(false);
    f.isAttack = true;
    f.casterId = 'p1';
    expect(offered(s, f)).toBe(false);
    f.casterId = 'p0';
    f.target = { kind: 'wizard', playerId: 'p0' };
    expect(offered(s, f)).toBe(false);
    const k = creature(s, { x: 3, y: 1 }, { controller: 'p1' });
    f.target = { kind: 'creature', creatureId: k.id };
    expect(offered(s, f)).toBe(true);
    k.controller = 'p0';
    expect(offered(s, f)).toBe(false);
    f.target = { kind: 'square', pos: { x: 1, y: 1 } };
    expect(offered(s, f)).toBe(false);
  });

  it('an attacker with no energy in hand is cancelled at once, logged; with energy they choose to pay it or be cancelled', () => {
    const s = open();
    P(s, 'p0').hand = [];
    const f = attack(s);
    IMPLS['magic-resistance'].resolve!(s, frame(s, 'draconic-magic-resistance', { kind: 'spell', frameId: f.id }, { casterId: 'p1' }));
    expect(f.canceled).toBe(true);
    expect(events(s, 'cancel').find((e) => (e.msg as { key: string }).key === 'draco.resisted')).toMatchObject({ playerId: 'p1' });
    const t = open();
    const e1 = give(t, 'p0', 'elemental-energy-4');
    give(t, 'p0', 'elemental-fireball');
    const g = attack(t);
    IMPLS['magic-resistance'].resolve!(t, frame(t, 'draconic-magic-resistance', { kind: 'spell', frameId: g.id }, { casterId: 'p1' }));
    expect(g.canceled).toBe(false);
    expect(t.pending[0]).toMatchObject({ kind: 'choice', playerId: 'p0', handler: 'magic-resistance', data: { frameId: g.id, to: 'p1' } });
    expect(optionIds(t)).toEqual([e1, 'cancel']);
    const h1 = P(t, 'p1').hand.length;
    choose(t, 'p0', e1);
    expect(P(t, 'p0').hand).not.toContain(e1);
    expect(P(t, 'p1').hand).toContain(e1);
    expect(P(t, 'p1').hand.length).toBe(h1 + 1);
    expect(g.canceled).toBe(false);
    expect(events(t, 'steal').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'draco.resistPaid', params: { name: 'P0', other: 'P1' } } });
    const u = open();
    give(u, 'p0', 'elemental-energy-4');
    const w = attack(u);
    IMPLS['magic-resistance'].resolve!(u, frame(u, 'draconic-magic-resistance', { kind: 'spell', frameId: w.id }, { casterId: 'p1' }));
    choose(u, 'p0', 'cancel');
    expect(w.canceled).toBe(true);
    expect(events(u, 'cancel').find((e) => (e.msg as { key: string }).key === 'draco.resisted')).toMatchObject({ playerId: 'p1' });
  });

  it("does nothing for a spell that is gone or already cancelled, and a dead attacker's attack is just cancelled", () => {
    const s = open();
    IMPLS['magic-resistance'].resolve!(s, frame(s, 'draconic-magic-resistance', { kind: 'spell', frameId: 'gone' }, { casterId: 'p1' }));
    IMPLS['magic-resistance'].resolve!(s, frame(s, 'draconic-magic-resistance', { kind: 'none' }, { casterId: 'p1' }));
    const f = attack(s);
    f.canceled = true;
    IMPLS['magic-resistance'].resolve!(s, frame(s, 'draconic-magic-resistance', { kind: 'spell', frameId: f.id }, { casterId: 'p1' }));
    expect(events(s, 'cancel')).toEqual([]);
    const t = open();
    give(t, 'p0', 'elemental-energy-4');
    P(t, 'p0').alive = false;
    const g = attack(t);
    IMPLS['magic-resistance'].resolve!(t, frame(t, 'draconic-magic-resistance', { kind: 'spell', frameId: g.id }, { casterId: 'p1' }));
    expect(g.canceled).toBe(true);
    expect(t.pending).toEqual([]);
  });
});

describe('Phoenix Flames', () => {
  const holder = (s: GameState, pid = 'p1') => {
    const c = give(s, pid, 'mythology-phoenix-flames');
    return c;
  };

  it('a dying wizard with a Phoenix holder in view is held at 0 and the holder is asked: pass, or cast with 1 or an energy card', () => {
    const s = open();
    const card = holder(s);
    const e = give(s, 'p1', 'elemental-energy-4');
    P(s, 'p0').life = 0;
    killWizard(s, 'p0', 'p1');
    expect(P(s, 'p0').alive).toBe(true);
    expect(s.pending[0]).toMatchObject({ kind: 'choice', playerId: 'p1', handler: 'phoenix', data: { wizard: 'p0', killerId: 'p1', card, holder: 'p1' } });
    expect(optionIds(s)).toEqual(['pass', 'cast:', `cast:${e}`]);
    expect((s.pending[0] as { options: { msg: { key: string; params: { n: number } } }[] }).options[2].msg).toMatchObject({ key: 'myth.phoenixCast', params: { n: 4 } });
    killWizard(s, 'p0', 'p1');
    expect(s.pending).toHaveLength(1);
  });

  it('casting raises the wizard at their home with the energy as life, discards the card and the energy, drops a treasure', () => {
    const s = open();
    const card = holder(s);
    const e = give(s, 'p1', 'elemental-energy-4');
    const tr = s.treasures[0];
    tr.carriedBy = 'p0';
    tr.pos = null;
    P(s, 'p0').treasure = tr.id;
    P(s, 'p0').life = 0;
    killWizard(s, 'p0', 'p1');
    choose(s, 'p1', `cast:${e}`);
    expect(P(s, 'p0')).toMatchObject({ alive: true, life: 4, pos: s.board.homes.p0, treasure: null });
    expect(tr.carriedBy).toBeNull();
    expect(P(s, 'p1').hand).not.toContain(card);
    expect(P(s, 'p1').hand).not.toContain(e);
    expect(s.discard).toEqual(expect.arrayContaining([card, e]));
    expect(events(s, 'cast').at(-1)).toMatchObject({ playerId: 'p1', data: { cardId: card, defId: 'mythology-phoenix-flames' }, msg: { key: 'log.casts' } });
    expect(events(s, 'heal').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'myth.phoenixRises', params: { name: 'P0', n: 4 } } });
  });

  it("passing, or a holder who cannot see them, lets them die; a holder in the dead wizard's own hand may save themselves", () => {
    const s = open();
    holder(s);
    P(s, 'p0').life = 0;
    killWizard(s, 'p0', 'p1');
    choose(s, 'p1', 'pass');
    expect(P(s, 'p0').alive).toBe(false);
    expect(P(s, 'p1').killVP).toBe(1);
    const t = open();
    holder(t);
    for (const d of ['N', 'E', 'S', 'W'] as const) t.board.edges[edgeKeyOf({ x: 1, y: 1 }, d)].kind = 'wall';
    P(t, 'p0').life = 0;
    killWizard(t, 'p0', 'p1');
    expect(P(t, 'p0').alive).toBe(false);
    expect(t.pending).toEqual([]);
    const u = open();
    holder(u, 'p0');
    P(u, 'p0').life = 0;
    killWizard(u, 'p0', 'p1');
    expect(u.pending[0]).toMatchObject({ playerId: 'p0', handler: 'phoenix' });
    choose(u, 'p0', 'cast:');
    expect(P(u, 'p0')).toMatchObject({ alive: true, life: 1 });
    const v = open();
    P(v, 'p1').alive = false;
    holder(v);
    P(v, 'p0').life = 0;
    killWizard(v, 'p0', null);
    expect(P(v, 'p0').alive).toBe(false);
  });

  it('a wizard above 0 life is not asked about', () => {
    const s = open();
    holder(s);
    P(s, 'p0').life = 3;
    killWizard(s, 'p0', 'p1');
    expect(s.pending).toEqual([]);
  });

  it('a dying creature may be taken: it moves to the holder if free, takes the energy as life and the holder as controller', () => {
    const s = open();
    const card = holder(s, 'p0');
    const e = give(s, 'p0', 'elemental-energy-4');
    const c = creature(s, { x: 3, y: 1 }, { life: 1 });
    c.effectId = 'ce1';
    s.cards.cz = { id: 'cz', defId: 'elemental-fireball' };
    s.effects.push({ id: 'ce1', cardId: 'cz', defId: 'elemental-fireball', casterId: 'p1', target: { kind: 'creature', creatureId: c.id }, energy: 0, tokens: null, maintained: false, data: {} });
    const { damageCreature } = creaturesMod();
    damageCreature(s, c, 5, { magical: true, sourceId: 'p1' });
    expect(creatureById(s, c.id)).toBeDefined();
    expect(s.pending[0]).toMatchObject({ playerId: 'p0', handler: 'phoenix', data: { creature: c.id, card, holder: 'p0' } });
    choose(s, 'p0', `cast:${e}`);
    expect(c).toMatchObject({ life: 4, controller: 'p0', pos: { x: 1, y: 1 } });
    expect(s.effects.find((x) => x.id === 'ce1')!.casterId).toBe('p0');
    expect(events(s, 'creatureTreasure').at(-1)).toMatchObject({ playerId: 'p0', data: { creatureId: c.id }, msg: { key: 'myth.phoenixTakes', params: { name: 'P0' } } });
    const t = open();
    holder(t, 'p0');
    const d = creature(t, { x: 3, y: 1 }, { life: 1 });
    creaturesMod().damageCreature(t, d, 5, { magical: true, sourceId: 'p1' });
    choose(t, 'p0', 'pass');
    expect(creatureById(t, d.id)).toBeUndefined();
  });
});

import * as creaturesImport from '../src/creatures.js';
function creaturesMod() {
  return creaturesImport;
}

describe('Siren Song', () => {
  it('a target with no cards takes 4 exact; otherwise they choose how many to give (0 to 4 or their hand), and take the rest', () => {
    const s = open();
    P(s, 'p1').hand = [];
    IMPLS['siren-song'].resolve!(s, frame(s, 'mythology-siren-song', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    expect(life(s, 'p1')).toBe(11);
    const t = open();
    P(t, 'p1').hand = [];
    for (let i = 0; i < 6; i++) give(t, 'p1', 'elemental-fireball');
    IMPLS['siren-song'].resolve!(t, frame(t, 'mythology-siren-song', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    expect(optionIds(t)).toEqual(['0', '1', '2', '3', '4']);
    expect(t.pending[0]).toMatchObject({ playerId: 'p1', handler: 'siren-song', data: { caster: 'p0', target: 'p1' } });
    const mine = P(t, 'p0').hand.length;
    choose(t, 'p1', '3');
    expect(P(t, 'p1').hand).toHaveLength(3);
    expect(P(t, 'p0').hand.length).toBe(mine + 3);
    expect(life(t, 'p1')).toBe(14);
    expect(events(t, 'steal').at(-1)).toMatchObject({ playerId: 'p1', msg: { key: 'myth.sirenGiven', params: { name: 'P1', other: 'P0', n: 3 } } });
    const u = open();
    P(u, 'p1').hand = [];
    give(u, 'p1', 'elemental-fireball');
    give(u, 'p1', 'elemental-fireball');
    IMPLS['siren-song'].resolve!(u, frame(u, 'mythology-siren-song', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    expect(optionIds(u)).toEqual(['0', '1', '2']);
    choose(u, 'p1', '2');
    expect(P(u, 'p1').hand).toHaveLength(0);
    expect(life(u, 'p1')).toBe(13);
    const v = open();
    P(v, 'p1').hand = [];
    give(v, 'p1', 'elemental-fireball');
    IMPLS['siren-song'].resolve!(v, frame(v, 'mythology-siren-song', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    choose(v, 'p1', '0');
    expect(life(v, 'p1')).toBe(11);
    expect(events(v, 'steal')).toEqual([]);
  });

  it("a dead caster's cards go to the discard; a dead or non-wizard target is ignored; the damage is exact and magical", () => {
    const s = open();
    P(s, 'p1').hand = [];
    const c1 = give(s, 'p1', 'elemental-fireball');
    IMPLS['siren-song'].resolve!(s, frame(s, 'mythology-siren-song', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    P(s, 'p0').alive = false;
    choose(s, 'p1', '1');
    expect(s.discard).toContain(c1);
    const t = open();
    P(t, 'p1').alive = false;
    IMPLS['siren-song'].resolve!(t, frame(t, 'mythology-siren-song', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    IMPLS['siren-song'].resolve!(t, frame(t, 'mythology-siren-song', { kind: 'none' }, { isAttack: true }));
    expect(t.pending).toEqual([]);
    const u = open();
    P(u, 'p1').hand = [];
    IMPLS['siren-song'].resolve!(u, frame(u, 'mythology-siren-song', { kind: 'wizard', playerId: 'p1' }, { isAttack: true }));
    const hit = events(u, 'damage').find((e) => (e.msg as { key: string }).key === 'log.suffers')!;
    expect(hit.msg).toMatchObject({ params: { n: 4, magical: 'yes' } });
    const vs = variants(u, 'p0', give(u, 'p0', 'mythology-siren-song'));
    expect(vs.map((x) => x.target)).toEqual([{ kind: 'wizard', playerId: 'p1' }]);
  });
});

describe('Wrath of Quetzalcoatl', () => {
  const instant = (s: GameState) => {
    const f = frame(s, 'elemental-fireball', { kind: 'wizard', playerId: 'p1' }, { isAttack: true, energy: 4, params: { x: 1 } });
    s.stack.push(f);
    return f;
  };
  const offered = (s: GameState, f: Frame) => counterOptions(s, 'p1', f).some((o) => s.cards[o.cardId].defId === 'mythology-wrath-of-quetzalcoatl');

  it('is offered against an instant attack spell aimed at you, from someone else, not cancelled', () => {
    const s = open();
    give(s, 'p1', 'mythology-wrath-of-quetzalcoatl');
    const f = instant(s);
    expect(offered(s, f)).toBe(true);
    expect((counterOptions(s, 'p1', f).find((o) => s.cards[o.cardId].defId === 'mythology-wrath-of-quetzalcoatl')!.variants[0].label as { key: string }).key).toBe('myth.wrath');
    f.canceled = true;
    expect(offered(s, f)).toBe(false);
    f.canceled = false;
    f.isSpell = false;
    expect(offered(s, f)).toBe(false);
    f.isSpell = true;
    f.isAttack = false;
    expect(offered(s, f)).toBe(false);
    f.isAttack = true;
    f.casterId = 'p1';
    expect(offered(s, f)).toBe(false);
    f.casterId = 'p0';
    f.target = { kind: 'wizard', playerId: 'p0' };
    expect(offered(s, f)).toBe(false);
    f.target = { kind: 'creature', creatureId: 'k' };
    expect(offered(s, f)).toBe(false);
    f.target = { kind: 'wizard', playerId: 'p1' };
    f.cardId = '';
    expect(offered(s, f)).toBe(false);
  });

  it('sends an exact copy back at the caster from the countering wizard, uncancelable as a card of its own, logged', () => {
    const s = open();
    const f = instant(s);
    IMPLS['wrath-of-quetzalcoatl'].resolve!(s, frame(s, 'mythology-wrath-of-quetzalcoatl', { kind: 'spell', frameId: f.id }, { casterId: 'p1' }));
    const copy = s.stack.find((x) => x.mods.reflected)!;
    expect(copy).toMatchObject({
      kind: 'card',
      cardId: f.cardId,
      defId: f.defId,
      casterId: 'p1',
      target: { kind: 'wizard', playerId: 'p0' },
      params: { x: 1 },
      energy: 4,
      origin: { x: 4, y: 1 },
      isSpell: true,
      isAttack: true,
      kept: true,
    });
    expect(events(s, 'reflect').at(-1)).toMatchObject({ playerId: 'p1', msg: { key: 'myth.wrathCopy', params: { name: 'P0' } } });
    const t = open();
    IMPLS['wrath-of-quetzalcoatl'].resolve!(t, frame(t, 'mythology-wrath-of-quetzalcoatl', { kind: 'spell', frameId: 'gone' }, { casterId: 'p1' }));
    IMPLS['wrath-of-quetzalcoatl'].resolve!(t, frame(t, 'mythology-wrath-of-quetzalcoatl', { kind: 'none' }, { casterId: 'p1' }));
    expect(t.stack.some((x) => x.mods.reflected)).toBe(false);
    const u = open();
    const g = instant(u);
    P(u, 'p0').alive = false;
    IMPLS['wrath-of-quetzalcoatl'].resolve!(u, frame(u, 'mythology-wrath-of-quetzalcoatl', { kind: 'spell', frameId: g.id }, { casterId: 'p1' }));
    expect(u.stack.some((x) => x.mods.reflected)).toBe(false);
  });
});

describe("Zeus' Fury", () => {
  it('lets the caster pick up to energy targets from every wizard and creature; each takes 1 lightning, 2 if carrying treasure or a relic', () => {
    const s = open();
    const k = creature(s, { x: 3, y: 3 }, { life: 8 });
    const f = frame(s, 'mythology-zeus-fury', { kind: 'none' }, { energy: 4, isAttack: true });
    s.stack.push(f);
    IMPLS['zeus-fury'].onCast!(s, f);
    expect(s.pending[0]).toMatchObject({ kind: 'choice', playerId: 'p0', handler: 'zeus-fury', pick: 2, min: 1, data: { frameId: f.id } });
    const targets = (s.pending[0] as { data: { targets: unknown[] } }).data.targets;
    for (const want of [
      { kind: 'wizard', playerId: 'p1' },
      { kind: 'creature', creatureId: k.id },
    ])
      expect(JSON.stringify(targets)).toContain(JSON.stringify(want));
    expect(targets).toHaveLength(2);
    const tr = s.treasures[0];
    tr.carriedBy = 'p1';
    tr.pos = null;
    P(s, 'p1').treasure = tr.id;
    const ids = targets.map((t, i) => [JSON.stringify(t), String(i)] as const);
    const pick = (t: unknown) => ids.find(([j]) => j === JSON.stringify(t))![1];
    choose(s, 'p0', [pick({ kind: 'wizard', playerId: 'p1' }), pick({ kind: 'creature', creatureId: k.id })]);
    expect(f.mods.targets).toEqual(['p1']);
    expect(life(s, 'p1')).toBe(13);
    expect(k.life).toBe(7);
    k.carrying = 'x';
    IMPLS['zeus-fury'].resolve!(s, f);
    expect(k.life).toBe(5);
    const hit = events(s, 'damage').find((e) => (e.msg as { key: string }).key === 'log.suffers')!;
    expect(hit.msg).toMatchObject({ params: { magical: 'yes', element: 'lightning' } });
  });

  it('is offered only when there is something to strike; a pick of fewer than the energy is allowed by the pick count', () => {
    const s = open();
    const c = give(s, 'p0', 'mythology-zeus-fury');
    expect(variants(s, 'p0', c).length).toBeGreaterThan(0);
    expect((variants(s, 'p0', c)[0].label as { key: string; params: { n: number } }).key).toBe('myth.zeusPick');
    const f = frame(s, 'mythology-zeus-fury', { kind: 'none' }, { energy: 1, isAttack: true });
    s.stack.push(f);
    IMPLS['zeus-fury'].onCast!(s, f);
    expect(s.pending[0]).toMatchObject({ pick: 1 });
    choose(s, 'p0', ['0']);
    expect(f.mods.zeus).toHaveLength(1);
    IMPLS['zeus-fury'].resolve!(s, { ...f, mods: { zeus: [{ kind: 'none' }] } } as Frame);
    const t = open();
    t.stack.push(frame(t, 'mythology-zeus-fury', { kind: 'none' }, { energy: 2, isAttack: true }));
    expect(() => choose(t, 'p0', '0')).toThrow();
  });
});
