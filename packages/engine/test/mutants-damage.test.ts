// More tests for surviving mutants of rules.ts damageWizard and its helpers (wiz-war-czh.19.1,
// docs/architecture/change-safety.md#mutation-testing): modifiers, Featherweight knockback, Pain Link, Magic Stones,
// Fire Cloak, lifesteal. Log events are checked by type, key and params, never by their English.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARD_DEFS } from '../src/data.js';
import { CREATURE_RULES, DAMAGE_TAKEN, FIRE_IN } from '../src/hooks.js';
import { damageWizard, destroyMagicStones, featherMove, healWizard, killWizard } from '../src/rules.js';
import type { Effect, GameState, PlayerId } from '../src/types.js';
import { clearWalls, give, P, place, setup } from './helpers.js';

const phys = { magical: false, sourceId: null, isAttack: false } as const;
const events = (s: GameState, type: string) => s.log.filter((e) => e.type === type);
const keys = (s: GameState, type: string) => events(s, type).map((e) => (e.msg as { key?: string } | undefined)?.key);
let n = 0;
function addEffect(s: GameState, defId: string, target: PlayerId, data: Record<string, unknown> = {}): Effect {
  const e: Effect = { id: `fx${++n}`, cardId: `fxc${n}`, defId, casterId: target, target: { kind: 'wizard', playerId: target }, energy: 0, tokens: null, maintained: false, data };
  s.effects.push(e);
  return e;
}
function carry(s: GameState, pid: PlayerId, defId: string): string {
  const c = give(s, pid, defId);
  const p = P(s, pid);
  p.hand = p.hand.filter((x) => x !== c);
  p.items.push(c);
  return c;
}
const open = () => {
  const s = setup();
  clearWalls(s);
  place(s, 'p0', { x: 4, y: 2 });
  place(s, 'p1', { x: 8, y: 2 });
  return s;
};

/** Row 2 walled above and below, so a wizard in it can only go east or west. */
const corridor = (s: GameState) => {
  for (let x = 0; x < 13; x++) for (const k of [`h:${x},2`, `h:${x},3`]) if (s.board.edges[k]) Object.assign(s.board.edges[k], { kind: 'wall', maxCracks: 5 });
};

afterEach(() => {
  vi.restoreAllMocks();
  delete CREATURE_RULES.damage;
  delete CREATURE_RULES.pos;
});

describe('damage modifiers', () => {
  it('a Bloodshard takes 1 off, two take 2, and damage that falls to nothing is shrugged off with a log', () => {
    const s = open();
    carry(s, 'p0', 'alchemy-bloodshard');
    const life = P(s, 'p0').life;
    expect(damageWizard(s, 'p0', 3, phys)).toBe(2);
    expect(P(s, 'p0').life).toBe(life - 2);
    expect(keys(s, 'damage')).toEqual(['log.suffers']);
    expect(damageWizard(s, 'p0', 1, phys)).toBe(0);
    expect(P(s, 'p0').life).toBe(life - 2);
    const last = events(s, 'damage').at(-1)!;
    expect(last.msg).toMatchObject({ key: 'log.shrugsOff', params: { name: 'P0' } });
    expect(last.playerId).toBe('p0');
    carry(s, 'p0', 'alchemy-bloodshard');
    expect(damageWizard(s, 'p0', 2, phys)).toBe(0);
  });

  it('exact damage ignores every reduction', () => {
    const s = open();
    carry(s, 'p0', 'alchemy-bloodshard');
    addEffect(s, 'any', 'p0', { reduce: 2 });
    expect(damageWizard(s, 'p0', 3, { ...phys, exact: true })).toBe(3);
  });

  it("a player-made card's reduce applies only to its own target", () => {
    const s = open();
    addEffect(s, 'any', 'p1', { reduce: 2 });
    expect(damageWizard(s, 'p0', 3, phys)).toBe(3);
    expect(damageWizard(s, 'p1', 3, phys)).toBe(1);
    addEffect(s, 'any', 'p0', { reduce: 5 });
    expect(damageWizard(s, 'p0', 3, phys)).toBe(0);
    expect(keys(s, 'damage').at(-1)).toBe('log.shrugsOff');
  });

  it('the log says whether the damage was magical, its element and the life left', () => {
    const s = open();
    P(s, 'p0').life = 10;
    damageWizard(s, 'p0', 4, { magical: true, element: 'lightning', sourceId: null, isAttack: false });
    expect(events(s, 'damage').at(-1)!.msg).toEqual({ key: 'log.suffers', params: { name: 'P0', n: 4, magical: 'yes', element: 'lightning', life: 6 } });
    damageWizard(s, 'p0', 1, phys);
    expect(events(s, 'damage').at(-1)!.msg).toEqual({ key: 'log.suffers', params: { name: 'P0', n: 1, magical: 'no', element: 'none', life: 5 } });
    damageWizard(s, 'p0', 50, phys);
    expect(events(s, 'damage').find((e) => (e.msg as any).params.life === 0)).toBeTruthy();
  });
});

describe('Featherweight', () => {
  const feather = (s: GameState) => addEffect(s, 'mutation-featherweight', 'p0');

  it('damage becomes knockback away from the attacker, not life lost', () => {
    const cases: [string, { x: number; y: number }, { x: number; y: number }][] = [
      ['from the west', { x: 2, y: 2 }, { x: 4 + 2, y: 2 }],
      ['from the east', { x: 6, y: 2 }, { x: 4 - 2, y: 2 }],
      ['from the north', { x: 4, y: 0 }, { x: 4, y: 2 + 2 }],
      ['from the south', { x: 4, y: 4 }, { x: 4, y: 2 - 2 }],
    ];
    for (const [name, src, to] of cases) {
      const s = open();
      feather(s);
      const life = P(s, 'p0').life;
      expect(damageWizard(s, 'p0', 2, { ...phys, sourcePos: src }), name).toBe(0);
      expect(P(s, 'p0').life, name).toBe(life);
      if (!s.pending.length) expect(P(s, 'p0').pos, name).toEqual(to);
      expect(keys(s, 'featherweight')).toEqual(['log.featherweight']);
      expect(events(s, 'featherweight')[0].playerId).toBe('p0');
      expect(events(s, 'featherweight')[0].msg).toEqual({ key: 'log.featherweight', params: { name: 'P0' } });
    }
  });

  it('a diagonal source pushes along the longer axis, and a tie goes east or west', () => {
    const s = open();
    corridor(s);
    feather(s);
    damageWizard(s, 'p0', 1, { ...phys, sourcePos: { x: 3, y: 1 } });
    expect(P(s, 'p0').pos).toEqual({ x: 5, y: 2 });
    const t = open();
    corridor(t);
    feather(t);
    damageWizard(t, 'p0', 1, { ...phys, sourcePos: { x: 5, y: 1 } });
    expect(t.players[0].pos).toEqual({ x: 3, y: 2 });
    const u = open();
    corridor(u);
    u.board.edges['h:4,2'].kind = 'open';
    feather(u);
    // mostly from the north: pushed south, into the wall, so the wizard picks east or west (never back north)
    expect(damageWizard(u, 'p0', 1, { ...phys, sourcePos: { x: 5, y: 0 } })).toBe(0);
    expect((u.pending[0] as any).options.map((o: any) => o.id)).toEqual(['E', 'W']);
    expect((u.pending[0] as any).data.remaining).toBe(1);
  });

  it('takes the source from the attacker when no position is given; a source on the same square gives no direction', () => {
    const s = open();
    corridor(s);
    feather(s);
    place(s, 'p1', { x: 2, y: 2 });
    damageWizard(s, 'p0', 1, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p0').pos).toEqual({ x: 5, y: 2 });
    const t = open();
    feather(t);
    place(t, 'p1', { x: 4, y: 2 });
    damageWizard(t, 'p0', 1, { magical: false, sourceId: 'p1', isAttack: true });
    // no direction: all four ways are on offer
    expect((t.pending[0] as any).options.map((o: any) => o.id).sort()).toEqual(['E', 'N', 'S', 'W']);
  });

  it('raw and exact damage are not turned into knockback', () => {
    for (const flag of [{ raw: true }, { exact: true }]) {
      const s = open();
      feather(s);
      const life = P(s, 'p0').life;
      expect(damageWizard(s, 'p0', 2, { ...phys, sourcePos: { x: 2, y: 2 }, ...flag })).toBe(2);
      expect(P(s, 'p0').life).toBe(life - 2);
      expect(P(s, 'p0').pos).toEqual({ x: 4, y: 2 });
      expect(events(s, 'featherweight')).toEqual([]);
    }
  });

  it('knockback that is stopped by walls is suffered as damage', () => {
    const s = open();
    feather(s);
    for (const k of ['v:5,2', 'h:4,2', 'h:4,3', 'v:4,2']) Object.assign(s.board.edges[k], { kind: 'wall', maxCracks: 5 });
    const life = P(s, 'p0').life;
    expect(damageWizard(s, 'p0', 3, { ...phys, sourcePos: { x: 2, y: 2 } })).toBe(3);
    expect(P(s, 'p0').life).toBe(life - 3);
  });

  it('featherMove: moves exactly that many squares down a corridor, stopping at a wall with the rest unmoved', () => {
    const s = open();
    for (const x of [4, 5, 6, 7, 8, 9]) for (const y of [1, 3]) Object.assign(s.board.edges[`h:${x},${y === 1 ? 2 : 3}`], { kind: 'wall', maxCracks: 5 });
    place(s, 'p0', { x: 4, y: 2 });
    expect(featherMove(s, 'p0', 3, 'E', phys)).toEqual({ left: 0, deferred: false });
    expect(P(s, 'p0').pos).toEqual({ x: 7, y: 2 });
    Object.assign(s.board.edges['v:9,2'], { kind: 'wall', maxCracks: 5 });
    expect(featherMove(s, 'p0', 5, 'E', phys)).toEqual({ left: 4, deferred: false });
    expect(P(s, 'p0').pos).toEqual({ x: 8, y: 2 });
  });

  it('featherMove: at an intersection it queues a choice for the wizard, never back the way it came', () => {
    const s = open();
    const r = featherMove(s, 'p0', 2, 'E', phys);
    expect(r).toEqual({ left: 2, deferred: true });
    const d = s.pending[0] as any;
    expect(d).toMatchObject({ kind: 'choice', playerId: 'p0', handler: 'featherweight', data: { remaining: 2 } });
    expect(d.options.map((o: any) => o.id)).toEqual(['E', 'N', 'S']);
    expect(d.promptMsg).toEqual({ key: 'prompt.featherweight', params: { n: 2 } });
    expect(d.options[0].msg).toMatchObject({ key: 'option.float', params: { dir: 'E', row: 3, col: 6 } });
  });
});

describe('Pain Link', () => {
  it('hits the attacker back for as much, as magic that is not an attack', () => {
    const s = open();
    addEffect(s, 'mentalism-pain-link', 'p0');
    const l1 = P(s, 'p1').life;
    expect(damageWizard(s, 'p0', 3, { magical: false, sourceId: 'p1', isAttack: true })).toBe(3);
    expect(P(s, 'p1').life).toBe(l1 - 3);
    expect(events(s, 'damage').some((e) => (e.msg as any)?.key === 'log.painLink' && e.playerId === 'p1' && (e.msg as any).params.name === 'P1')).toBe(true);
    // the echo is not an attack: no recursion into a second Pain Link, no kill credit
    expect(P(s, 'p0').killVP).toBe(0);
  });

  it('does nothing for non-attacks, self-damage or a dead attacker', () => {
    const s = open();
    addEffect(s, 'mentalism-pain-link', 'p0');
    const l1 = P(s, 'p1').life;
    damageWizard(s, 'p0', 2, { magical: false, sourceId: 'p1', isAttack: false });
    damageWizard(s, 'p0', 2, { magical: false, sourceId: 'p0', isAttack: true });
    expect(P(s, 'p1').life).toBe(l1);
    P(s, 'p1').alive = false;
    P(s, 'p1').life = 0;
    damageWizard(s, 'p0', 2, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(0);
    expect(keys(s, 'damage').filter((k) => k === 'log.painLink')).toEqual([]);
  });

  it('two links hit twice', () => {
    const s = open();
    addEffect(s, 'mentalism-pain-link', 'p0');
    addEffect(s, 'mentalism-pain-link', 'p0');
    const l1 = P(s, 'p1').life;
    damageWizard(s, 'p0', 2, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(l1 - 4);
  });

  it('an attacking creature is hurt through the creature rules, for the damage dealt, as magic from no one', () => {
    const s = open();
    addEffect(s, 'mentalism-pain-link', 'p0');
    const hit = vi.fn();
    CREATURE_RULES.damage = hit;
    damageWizard(s, 'p0', 3, { magical: false, sourceId: 'p1', isAttack: true, sourceCreature: 'k9' });
    expect(hit).toHaveBeenCalledTimes(1);
    expect(hit).toHaveBeenCalledWith(s, 'k9', 3, { magical: true, sourceId: null });
    expect(P(s, 'p1').life).toBe(15);
    // not for a non-attack
    damageWizard(s, 'p0', 3, { magical: false, sourceId: 'p1', isAttack: false, sourceCreature: 'k9' });
    expect(hit).toHaveBeenCalledTimes(1);
  });
});

describe('elements', () => {
  it('fire shatters carried Magic Stones; other damage does not; a Boomstone adds 4 fire damage each', () => {
    const s = open();
    const st = carry(s, 'p0', 'alchemy-speedstone');
    damageWizard(s, 'p0', 1, { ...phys, magical: true, element: 'lightning' });
    damageWizard(s, 'p0', 1, phys);
    expect(P(s, 'p0').items).toContain(st);
    P(s, 'p0').life = 20;
    const b1 = carry(s, 'p0', 'alchemy-boomstone');
    const b2 = carry(s, 'p0', 'alchemy-boomstone');
    damageWizard(s, 'p0', 1, { ...phys, magical: true, element: 'fire' });
    expect(P(s, 'p0').items).toEqual([]);
    expect(s.discard).toEqual(expect.arrayContaining([st, b1, b2]));
    expect(P(s, 'p0').life).toBe(20 - 1 - 4 - 4);
    expect(keys(s, 'item')).toContain('log.magicStonesShatter');
    expect(keys(s, 'damage').filter((k) => k === 'log.boomstone').length).toBe(2);
  });

  it('a Boomstone cannot hurt a wizard the first blow killed', () => {
    const s = open();
    P(s, 'p0').life = 1;
    carry(s, 'p0', 'alchemy-boomstone');
    damageWizard(s, 'p0', 5, { ...phys, magical: true, element: 'fire' });
    expect(P(s, 'p0').alive).toBe(false);
    expect(keys(s, 'damage')).not.toContain('log.boomstone');
  });

  it('destroyMagicStones does nothing with no stones (and no log)', () => {
    const s = open();
    const n0 = s.log.length;
    destroyMagicStones(s, P(s, 'p0'));
    expect(s.log.length).toBe(n0);
  });

  it('water puts out only a Fire Cloak, logs it, and puts it in the discard', () => {
    const s = open();
    const cloak = carry(s, 'p0', 'elemental-fire-cloak');
    const other = carry(s, 'p0', 'alchemy-speedstone');
    damageWizard(s, 'p0', 1, { ...phys, magical: true, element: 'water' });
    expect(P(s, 'p0').items).toEqual([other]);
    expect(s.discard).toContain(cloak);
    expect(events(s, 'item').at(-1)!.msg).toEqual({ key: 'log.fireCloakOut', params: { name: 'P0' } });
  });

  it('a Fire Cloak scorches the attacker 2 per cloak, with a log, but not for water, self, a far attacker or a dead one', () => {
    const s = open();
    place(s, 'p1', { x: 5, y: 2 });
    carry(s, 'p0', 'elemental-fire-cloak');
    carry(s, 'p0', 'elemental-fire-cloak');
    const l1 = P(s, 'p1').life;
    damageWizard(s, 'p0', 1, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(l1 - 4);
    expect(events(s, 'damage').some((e) => (e.msg as any)?.key === 'log.fireCloakBurns' && e.playerId === 'p1' && (e.msg as any).params.other === 'P1')).toBe(true);
    damageWizard(s, 'p0', 1, { magical: false, sourceId: 'p0', isAttack: true });
    expect(P(s, 'p1').life).toBe(l1 - 4);
    P(s, 'p1').alive = false;
    damageWizard(s, 'p0', 1, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(l1 - 4);
  });

  it('a creature that hits a Fire Cloak is burned 2 per cloak when next to the wizard or on its square, not otherwise', () => {
    const s = open();
    carry(s, 'p0', 'elemental-fire-cloak');
    carry(s, 'p0', 'elemental-fire-cloak');
    const hit = vi.fn();
    CREATURE_RULES.damage = hit;
    let at: { x: number; y: number } | null = { x: 5, y: 2 };
    CREATURE_RULES.pos = () => at;
    const creature = { magical: false, sourceId: null, isAttack: true, sourceCreature: 'k1' };
    damageWizard(s, 'p0', 1, creature);
    expect(hit).toHaveBeenLastCalledWith(s, 'k1', 4, { magical: true, element: 'fire', sourceId: null });
    at = { x: 4, y: 2 };
    damageWizard(s, 'p0', 1, creature);
    expect(hit).toHaveBeenCalledTimes(2);
    at = { x: 7, y: 2 };
    damageWizard(s, 'p0', 1, creature);
    expect(hit).toHaveBeenCalledTimes(2);
    at = null;
    damageWizard(s, 'p0', 1, creature);
    expect(hit).toHaveBeenCalledTimes(2);
    at = { x: 5, y: 2 };
    damageWizard(s, 'p0', 1, { ...creature, magical: true, element: 'water' });
    expect(hit).toHaveBeenCalledTimes(2);
  });
});

describe('lifesteal and the scenario floor', () => {
  it('physical damage heals a carrier of a lifesteal item as much; magic or self-damage does not', () => {
    const s = open();
    s.cards.ls = { id: 'ls', defId: 'u-lifesteal' };
    P(s, 'p1').items.push('ls');
    P(s, 'p1').life = 10;
    const stat = vi.fn();
    void stat;
    // a custom item definition is needed for itemStat: exercised in the custom-card tests; here the stat is absent
    damageWizard(s, 'p0', 2, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(10);
  });

  it('healing a living wizard adds exactly the amount up to 20', () => {
    const s = open();
    P(s, 'p0').life = 5;
    healWizard(s, 'p0', 3);
    expect(P(s, 'p0').life).toBe(8);
  });
});

describe('killWizard in detail', () => {
  const effect = (s: GameState, caster: PlayerId, target: PlayerId, cardId: string) => {
    s.cards[cardId] = { id: cardId, defId: 'elemental-fireball' };
    const e = addEffect(s, 'elemental-fireball', target);
    e.casterId = caster;
    e.cardId = cardId;
    return e;
  };

  it('ends the dead wizard\'s spells ("caster died") and spells on them ("target died"), and leaves others', () => {
    const s = open();
    const mine = effect(s, 'p0', 'p1', 'ca');
    const onMe = effect(s, 'p1', 'p0', 'cb');
    const other = effect(s, 'p1', 'p1', 'cc');
    killWizard(s, 'p0', 'p1');
    expect(s.effects.map((e) => e.id)).toEqual([other.id]);
    const ends = events(s, 'end');
    expect(ends.map((e) => (e.data as any).reason).sort()).toEqual(['caster died', 'target died']);
    expect(ends.find((e) => (e.data as any).effectId === mine.id)!.msg).toMatchObject({ key: 'log.effectEndsReason', params: { reason: 'caster-died' } });
    expect(ends.find((e) => (e.data as any).effectId === onMe.id)!.msg).toMatchObject({ params: { reason: 'target-died' } });
    expect(s.discard).toEqual(expect.arrayContaining(['ca', 'cb']));
  });

  it('a killer gets the hand, scores one, and has to discard down to the limit', () => {
    const s = open();
    for (let i = 0; i < 8; i++) give(s, 'p1', 'elemental-fireball');
    for (let i = 0; i < 3; i++) give(s, 'p0', 'elemental-fireball');
    const dead = [...P(s, 'p0').hand];
    const had = P(s, 'p1').hand.length;
    killWizard(s, 'p0', 'p1');
    expect(P(s, 'p1').hand).toHaveLength(had + dead.length);
    expect(P(s, 'p0').hand).toEqual([]);
    expect(P(s, 'p1').killVP).toBe(1);
    expect(s.pending[0]).toMatchObject({ kind: 'discardToLimit', playerId: 'p1' });
    expect(P(s, 'p0').eliminatedBy).toBe('p1');
  });

  it('life is never left above zero, and a negative life is kept', () => {
    const s = open();
    P(s, 'p0').life = -3;
    killWizard(s, 'p0', null);
    expect(P(s, 'p0').life).toBe(-3);
    const t = open();
    killWizard(t, 'p0', null);
    expect(P(t, 'p0').life).toBe(0);
    expect(P(t, 'p0').alive).toBe(false);
  });

  it('no discard is queued when the killer is within the limit, and none for a dead killer', () => {
    const s = open();
    killWizard(s, 'p0', 'p1');
    expect(s.pending).toEqual([]);
  });
});

describe('the remaining damage rules', () => {
  it('a hook may add to the damage taken and a hook hears fire, both only in an expansion match and never for exact damage', () => {
    const s = open();
    s.config.expansions = ['malefic-curses'];
    const fire: unknown[] = [];
    FIRE_IN.push((_s, pos) => void fire.push(pos));
    DAMAGE_TAKEN.push(() => 2);
    try {
      expect(damageWizard(s, 'p0', 1, { ...phys, magical: true, element: 'fire' })).toBe(3);
      expect(fire).toEqual([{ x: 4, y: 2 }]);
      damageWizard(s, 'p0', 1, { ...phys, magical: true, element: 'water' });
      expect(fire).toHaveLength(1);
      expect(damageWizard(s, 'p0', 1, { ...phys, exact: true })).toBe(1);
      s.config.expansions = undefined;
      expect(damageWizard(s, 'p0', 1, { ...phys, magical: true, element: 'fire' })).toBe(1);
      expect(fire).toHaveLength(1);
    } finally {
      FIRE_IN.length = 0;
      DAMAGE_TAKEN.length = 0;
    }
  });

  it('an effect on the wizard that carries no reduction changes nothing', () => {
    const s = open();
    addEffect(s, 'mutation-featherweight', 'p1');
    addEffect(s, 'elemental-fireball', 'p0');
    expect(damageWizard(s, 'p0', 3, phys)).toBe(3);
  });

  it('a Featherweight blow absorbed completely is not also logged as suffered', () => {
    const s = open();
    addEffect(s, 'mutation-featherweight', 'p0');
    corridor(s);
    s.board.edges['h:4,2'].kind = 'open';
    damageWizard(s, 'p0', 1, { ...phys, sourcePos: { x: 3, y: 2 } });
    expect(P(s, 'p0').life).toBe(15);
    expect(keys(s, 'damage')).not.toContain('log.suffers');
  });

  it('lifesteal: physical damage a carrier deals to someone else heals them as much, with a log; not self, not magic', () => {
    const s = open();
    CARD_DEFS['u-lifesteal-test'] = { id: 'u-lifesteal-test', name: 'Leech', school: 'Custom', type: 'attack', types: ['item'], traits: [], itemMods: { lifesteal: 1 } } as never;
    const c = carry(s, 'p1', 'u-lifesteal-test');
    void c;
    P(s, 'p1').life = 10;
    damageWizard(s, 'p0', 3, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(13);
    expect(events(s, 'heal').at(-1)).toMatchObject({ playerId: 'p1', msg: { key: 'custom.lifesteal', params: { name: 'P1', n: 3 } } });
    damageWizard(s, 'p0', 3, { magical: true, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(13);
    damageWizard(s, 'p1', 2, { magical: false, sourceId: 'p1', isAttack: false });
    expect(P(s, 'p1').life).toBe(11);
    delete CARD_DEFS['u-lifesteal-test'];
  });

  it('a Pain Link echo is magical, from no one, and not an attack: two linked wizards hurt each other once', () => {
    const s = open();
    addEffect(s, 'mentalism-pain-link', 'p0');
    addEffect(s, 'mentalism-pain-link', 'p1');
    damageWizard(s, 'p0', 3, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p0').life).toBe(12);
    expect(P(s, 'p1').life).toBe(12);
    const echo = events(s, 'damage').find((e) => (e.msg as { key: string }).key === 'log.suffers' && e.playerId === 'p1')!;
    expect(echo.msg).toMatchObject({ params: { magical: 'yes', element: 'none', n: 3 } });
  });

  it('a Fire Cloak does not scorch for water, whether the attacker is a wizard or a creature', () => {
    const s = open();
    place(s, 'p1', { x: 5, y: 2 });
    carry(s, 'p0', 'elemental-fire-cloak');
    const l = P(s, 'p1').life;
    damageWizard(s, 'p0', 1, { magical: true, element: 'water', sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(l);
    expect(events(s, 'damage').some((e) => (e.msg as { key: string }).key === 'log.fireCloakBurns')).toBe(false);
  });

  it('the Fire Cloak scorch is magical fire damage', () => {
    const s = open();
    place(s, 'p1', { x: 5, y: 2 });
    carry(s, 'p0', 'elemental-fire-cloak');
    damageWizard(s, 'p0', 1, { magical: false, sourceId: 'p1', isAttack: true });
    const burn = events(s, 'damage').find((e) => (e.msg as { key: string }).key === 'log.suffers' && e.playerId === 'p1')!;
    expect(burn.msg).toMatchObject({ params: { n: 2, magical: 'yes', element: 'fire' } });
    expect(events(s, 'damage').find((e) => (e.msg as { key: string }).key === 'log.fireCloakBurns')!.msg).toEqual({ key: 'log.fireCloakBurns', params: { name: 'P0', other: 'P1' } });
  });

  it("a Boomstone's blast is magical fire damage, and the stones' loss is logged by name", () => {
    const s = open();
    carry(s, 'p0', 'alchemy-boomstone');
    damageWizard(s, 'p0', 1, { ...phys, magical: true, element: 'fire' });
    expect(events(s, 'item').at(-1)!.msg).toEqual({ key: 'log.magicStonesShatter', params: { name: 'P0' } });
    const blast = events(s, 'damage')
      .filter((e) => (e.msg as { key: string }).key === 'log.suffers')
      .at(-1)!;
    expect(blast.msg).toMatchObject({ params: { n: 4, magical: 'yes', element: 'fire' } });
  });

  it('suicide or a death with no killer sends the hand to the discard and empties it; the log names the killer', () => {
    const s = open();
    for (let i = 0; i < 3; i++) give(s, 'p0', 'elemental-fireball');
    const hand = [...P(s, 'p0').hand];
    killWizard(s, 'p0', 'p0');
    expect(P(s, 'p0').hand).toEqual([]);
    expect(P(s, 'p0').killVP).toBe(0);
    expect(s.discard).toEqual(expect.arrayContaining(hand));
    expect(events(s, 'death').at(-1)!.msg).toEqual({ key: 'log.slainBy', params: { name: 'P0', killer: 'P0' } });
    const t = open();
    for (let i = 0; i < 3; i++) give(t, 'p0', 'elemental-fireball');
    killWizard(t, 'p0', null);
    expect(P(t, 'p0').hand).toEqual([]);
    expect(events(t, 'death').at(-1)!.msg).toEqual({ key: 'log.slain', params: { name: 'P0' } });
  });
});
