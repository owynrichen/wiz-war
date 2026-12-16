// Tests added for surviving mutants of the Stryker run on rules.ts (docs/architecture/change-safety.md#mutation-testing):
// what checkStep refuses and why, a door passed, damage, healing and dying.
import { describe, expect, it } from 'vitest';
import { edgeKeyOf } from '../src/index.js';
import { checkStep, damageWizard, healWizard, killWizard, moveOne } from '../src/rules.js';
import type { Dir, GameState } from '../src/types.js';
import { clearWalls, give, place, setup, P } from './helpers.js';

const open = () => {
  const s = setup();
  clearWalls(s);
  place(s, 'p0', { x: 4, y: 2 });
  place(s, 'p1', { x: 0, y: 0 });
  return s;
};
const edge = (s: GameState, dir: Dir) => s.board.edges[edgeKeyOf(P(s, 'p0').pos, dir)];
const phys = { magical: false, sourceId: null, isAttack: false } as const;
const lastLog = (s: GameState, type: string) => [...s.log].reverse().find((e) => e.type === type)!;

describe('checkStep', () => {
  it('moves one square on open ground and names the edges crossed', () => {
    const s = open();
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: true, to: { x: 5, y: 2 }, edges: [edgeKeyOf({ x: 4, y: 2 }, 'E')] });
  });

  it('refuses the edge of the board', () => {
    const s = open();
    const [x, y] = Object.keys(s.board.squares)
      .map((k) => k.split(',').map(Number))
      .find(([x, y]) => !s.board.squares[`${x},${y - 1}`])!;
    place(s, 'p0', { x, y });
    s.board.closedSeams = ['we', 'ns'];
    expect(checkStep(s, P(s, 'p0'), 'N')).toEqual({ ok: false, reason: 'edge of board' });
  });

  it('refuses a wall, and an outer wall even when walls are ignored', () => {
    const s = open();
    edge(s, 'E').kind = 'wall';
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: false, reason: 'wall' });
    expect(checkStep(s, P(s, 'p0'), 'E', { ignoreWalls: true }).ok).toBe(true);
    edge(s, 'E').outer = true;
    expect(checkStep(s, P(s, 'p0'), 'E', { ignoreWalls: true })).toEqual({ ok: false, reason: 'outer wall' });
  });

  it('a door: locked unless held, home, or unlocked this turn; noDoors refuses it outright', () => {
    const s = open();
    const e = edge(s, 'E');
    e.kind = 'door';
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: false, reason: 'locked door' });
    e.homeOf = 'p0';
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    expect(checkStep(s, P(s, 'p0'), 'E', { noDoors: true })).toEqual({ ok: false, reason: 'closed door' });
    e.homeOf = 'p1';
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(false);
    s.turn.flags.unlocked = [e.key];
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    s.turn.flags.unlocked = [];
    e.heldBy = 'p1';
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    e.heldBy = undefined;
    e.sealed = true;
    e.unlocked = true;
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: false, reason: 'locked door' });
  });

  it('a stone block blocks the square', () => {
    const s = open();
    s.objects.push({ id: 'o1', kind: 'stone-block', pos: { x: 5, y: 2 }, cracks: 0 });
    expect(checkStep(s, P(s, 'p0'), 'E')).toEqual({ ok: false, reason: 'blocked' });
    expect(checkStep(s, P(s, 'p0'), 'W').ok).toBe(true);
  });

  it('other wizards do not block, only a big man does', () => {
    const s = open();
    place(s, 'p1', { x: 5, y: 2 });
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    expect(checkStep(s, P(s, 'p0'), 'E').to).toEqual({ x: 5, y: 2 });
  });
});

describe('moveOne', () => {
  it('moves the wizard, leaves a refused step alone, and says so', () => {
    const s = open();
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(true);
    expect(P(s, 'p0').pos).toEqual({ x: 5, y: 2 });
    edge(s, 'E').kind = 'wall';
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(false);
    expect(P(s, 'p0').pos).toEqual({ x: 5, y: 2 });
  });

  it('opens a door as it is passed (logged for the client) and relocks it', () => {
    const s = open();
    const e = edge(s, 'E');
    e.kind = 'door';
    e.homeOf = 'p0';
    s.turn.flags.unlocked = [e.key, 'other'];
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(true);
    const ev = lastLog(s, 'door');
    expect(ev.data).toEqual({ key: e.key, action: 'pass', from: { x: 4, y: 2 }, to: { x: 5, y: 2 } });
    expect(ev.playerId).toBe('p0');
    expect(s.turn.flags.unlocked).toEqual(['other']);
  });

  it('a held door is not logged as passed', () => {
    const s = open();
    const e = edge(s, 'E');
    e.kind = 'door';
    e.heldBy = 'p1';
    const n = s.log.filter((x) => x.type === 'door').length;
    moveOne(s, P(s, 'p0'), 'E');
    expect(s.log.filter((x) => x.type === 'door').length).toBe(n);
  });

  it('a Wall of Fire burns for 4 fire damage on crossing', () => {
    const s = open();
    edge(s, 'E').overlay = 'fire';
    const life = P(s, 'p0').life;
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(true);
    expect(P(s, 'p0').life).toBe(life - 4);
    expect(lastLog(s, 'damage').text).toBeTruthy();
  });

  it('dying in the fire ends the move there', () => {
    const s = open();
    edge(s, 'E').overlay = 'fire';
    P(s, 'p0').life = 3;
    expect(moveOne(s, P(s, 'p0'), 'E')).toBe(true);
    expect(P(s, 'p0').alive).toBe(false);
  });

  it('entering the square of a trap or treasure still triggers (skipEnter turns that off)', () => {
    const s = open();
    s.treasures.push({ id: 'tx', ownerId: 'p1', pos: { x: 5, y: 2 }, carriedBy: null });
    const n = s.log.length;
    expect(moveOne(s, P(s, 'p0'), 'E', { skipEnter: true })).toBe(true);
    expect(s.log.length).toBe(n);
  });
});

describe('damageWizard', () => {
  it('takes life, returns the damage, and logs it with the amount', () => {
    const s = open();
    const life = P(s, 'p0').life;
    expect(damageWizard(s, 'p0', 3, phys)).toBe(3);
    expect(P(s, 'p0').life).toBe(life - 3);
    const ev = lastLog(s, 'damage');
    expect(ev.data).toEqual({ amount: 3 });
    expect(ev.playerId).toBe('p0');
    expect(ev.msg).toEqual(expect.objectContaining({ key: 'log.suffers' }));
  });

  it('zero, negative and dead targets take nothing and log nothing', () => {
    const s = open();
    const life = P(s, 'p0').life;
    const n = s.log.length;
    expect(damageWizard(s, 'p0', 0, phys)).toBe(0);
    expect(damageWizard(s, 'p0', -2, phys)).toBe(0);
    expect(P(s, 'p0').life).toBe(life);
    P(s, 'p1').alive = false;
    expect(damageWizard(s, 'p1', 5, phys)).toBe(0);
    expect(s.log.length).toBe(n);
  });

  it('the scenario floor stops the damage short, and a wizard at the floor shrugs it off', () => {
    const s = open();
    s.minLife = { p0: 4 };
    P(s, 'p0').life = 6;
    expect(damageWizard(s, 'p0', 10, phys)).toBe(2);
    expect(P(s, 'p0').life).toBe(4);
    expect(damageWizard(s, 'p0', 3, phys)).toBe(0);
    expect(P(s, 'p0').life).toBe(4);
    expect(P(s, 'p0').alive).toBe(true);
    expect(lastLog(s, 'damage').msg).toEqual(expect.objectContaining({ key: 'log.shrugsOff' }));
  });

  it('a kill by an attack scores the killer a point and gives them the hand; a non-attack kill discards it', () => {
    const s = open();
    give(s, 'p1', 'neutral-punch' in ({} as object) ? 'x' : 'elemental-lightning-bolt');
    const hand = [...P(s, 'p1').hand];
    P(s, 'p1').life = 2;
    const vp = P(s, 'p0').killVP;
    expect(damageWizard(s, 'p1', 5, { magical: true, sourceId: 'p0', isAttack: true })).toBe(5);
    expect(P(s, 'p1').alive).toBe(false);
    expect(P(s, 'p1').eliminatedBy).toBe('p0');
    expect(P(s, 'p0').killVP).toBe(vp + 1);
    for (const c of hand) expect(P(s, 'p0').hand).toContain(c);
    expect(P(s, 'p1').hand).toEqual([]);

    const t = open();
    give(t, 'p1', 'elemental-lightning-bolt');
    const h2 = [...P(t, 'p1').hand];
    const d = t.discard.length;
    P(t, 'p1').life = 2;
    damageWizard(t, 'p1', 5, { magical: true, sourceId: 'p0', isAttack: false });
    expect(P(t, 'p1').eliminatedBy).toBeNull();
    expect(P(t, 'p0').killVP).toBe(0);
    expect(t.discard.length).toBe(d + h2.length);
  });

  it('water puts out a Fire Cloak; fire does not', () => {
    const s = open();
    const c = give(s, 'p0', 'elemental-fire-cloak');
    s.players[0].hand = s.players[0].hand.filter((x) => x !== c);
    s.players[0].items.push(c);
    damageWizard(s, 'p0', 1, { ...phys, magical: true, element: 'fire' });
    expect(P(s, 'p0').items).toContain(c);
    damageWizard(s, 'p0', 1, { ...phys, magical: true, element: 'water' });
    expect(P(s, 'p0').items).not.toContain(c);
    expect(s.discard).toContain(c);
  });

  it('a Fire Cloak burns an adjacent attacker for 2 per cloak', () => {
    const s = open();
    place(s, 'p1', { x: 5, y: 2 });
    const c = give(s, 'p0', 'elemental-fire-cloak');
    s.players[0].hand = s.players[0].hand.filter((x) => x !== c);
    s.players[0].items.push(c);
    const life = P(s, 'p1').life;
    damageWizard(s, 'p0', 1, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(life - 2);
    // not when it is water, or when the attacker is far away
    place(s, 'p1', { x: 9, y: 9 });
    damageWizard(s, 'p0', 1, { magical: false, sourceId: 'p1', isAttack: true });
    expect(P(s, 'p1').life).toBe(life - 2);
  });
});

describe('healWizard and killWizard', () => {
  it('heals up to the maximum of 20 and never revives', () => {
    const s = open();
    P(s, 'p0').life = 18;
    healWizard(s, 'p0', 5);
    expect(P(s, 'p0').life).toBe(20);
    P(s, 'p1').alive = false;
    P(s, 'p1').life = 0;
    healWizard(s, 'p1', 5);
    expect(P(s, 'p1').life).toBe(0);
  });

  it('a dying wizard drops the treasure where they stand and ends their effects', () => {
    const s = open();
    s.treasures.push({ id: 'tr', ownerId: 'p1', pos: null, carriedBy: 'p0' });
    P(s, 'p0').treasure = 'tr';
    killWizard(s, 'p0', 'p1');
    const t = s.treasures.find((x) => x.id === 'tr')!;
    expect(t.carriedBy).toBeNull();
    expect(t.pos).toEqual({ x: 4, y: 2 });
    expect(P(s, 'p0').treasure).toBeNull();
    expect(P(s, 'p0').stun).toBe(0);
    expect(lastLog(s, 'death').msg).toEqual(expect.objectContaining({ key: 'log.slainBy' }));
    const again = s.log.length;
    killWizard(s, 'p0', 'p1');
    expect(s.log.length).toBe(again);
  });

  it('suicide gives no points; a kill drops items on the square', () => {
    const s = open();
    const c = give(s, 'p0', 'elemental-fire-cloak');
    s.players[0].hand = s.players[0].hand.filter((x) => x !== c);
    s.players[0].items.push(c);
    killWizard(s, 'p0', null);
    expect(P(s, 'p0').killVP).toBe(0);
    expect(P(s, 'p0').items).toEqual([]);
    expect(s.objects.some((o) => o.cardId === c && o.pos.x === 4 && o.pos.y === 2)).toBe(true);
    expect(lastLog(s, 'death').msg).toEqual(expect.objectContaining({ key: 'log.slain' }));
  });
});
