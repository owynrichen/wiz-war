// Tests added for surviving mutants of hexes.ts (wiz-war-czh.19.1, docs/architecture/change-safety.md#mutation-testing):
// teleporting, hexes triggered on entry, random discards, counter curse, beguile.
import { describe, expect, it } from 'vitest';
import { beguiledFrom, canHexAt, counterCursed, discardRandom, teleportWizard, triggerHexes } from '../src/hexes.js';
import type { GameState } from '../src/types.js';
import { clearWalls, give, P, place, setup } from './helpers.js';

const open = (): GameState => {
  const s = setup();
  s.config.expansions = ['malefic-curses'];
  clearWalls(s);
  place(s, 'p0', { x: 2, y: 2 });
  place(s, 'p1', { x: 9, y: 4 });
  return s;
};
const logs = (s: GameState, t: string) => s.log.filter((e) => e.type === t);

describe('teleportWizard', () => {
  it('moves n squares along the line, ignoring walls, wrapping, and logs where it landed', () => {
    const s = open();
    s.board.edges['v:4,2'].kind = 'wall';
    teleportWizard(s, P(s, 'p0'), 'E', 3);
    expect(P(s, 'p0').pos).toEqual({ x: 5, y: 2 });
    expect(logs(s, 'move')[0]).toMatchObject({
      playerId: 'p0',
      data: { teleport: true, from: { x: 2, y: 2 }, to: { x: 5, y: 2 } },
      msg: { key: 'hex.teleported', params: { name: 'P0', pos: '5,2' } },
    });
    teleportWizard(s, P(s, 'p0'), 'E', 6);
    expect(P(s, 'p0').pos).toEqual({ x: 1, y: 2 });
    teleportWizard(s, P(s, 'p0'), 'N', 3);
    expect(P(s, 'p0').pos).toEqual({ x: 1, y: 4 });
    teleportWizard(s, P(s, 'p0'), 'W', 0);
    expect(P(s, 'p0').pos).toEqual({ x: 1, y: 4 });
  });

  it('a dead wizard is not moved', () => {
    const s = open();
    P(s, 'p0').alive = false;
    teleportWizard(s, P(s, 'p0'), 'E', 3);
    expect(P(s, 'p0').pos).toEqual({ x: 2, y: 2 });
    expect(logs(s, 'move')).toEqual([]);
  });

  it('a Stone Block on the end square costs 1 physical damage and one more square each time', () => {
    const s = open();
    s.objects.push({ id: 'a', kind: 'stone-block', pos: { x: 5, y: 2 }, cracks: 0 }, { id: 'b', kind: 'stone-block', pos: { x: 6, y: 2 }, cracks: 0 });
    const life = P(s, 'p0').life;
    teleportWizard(s, P(s, 'p0'), 'E', 3);
    expect(P(s, 'p0').pos).toEqual({ x: 7, y: 2 });
    expect(P(s, 'p0').life).toBe(life - 2);
    const bumps = logs(s, 'damage').filter((e) => (e.msg as { key: string }).key === 'hex.teleportBlocked');
    expect(bumps).toHaveLength(2);
    expect(bumps[0]).toMatchObject({ playerId: 'p0', msg: { params: { name: 'P0' } } });
    const hit = logs(s, 'damage').find((e) => (e.msg as { key: string }).key === 'log.suffers')!;
    expect(hit.msg).toMatchObject({ params: { magical: 'no', element: 'none' } });
  });

  it('dying on a block ends the teleport where it stood', () => {
    const s = open();
    P(s, 'p0').life = 1;
    s.objects.push({ id: 'a', kind: 'stone-block', pos: { x: 5, y: 2 }, cracks: 0 });
    teleportWizard(s, P(s, 'p0'), 'E', 3);
    expect(P(s, 'p0').alive).toBe(false);
    expect(P(s, 'p0').pos).toEqual({ x: 2, y: 2 });
  });
});

describe('hexes on entry', () => {
  const hex = (s: GameState, pos: { x: number; y: number }, kind: string) => {
    s.cards.hxc = { id: 'hxc', defId: 'hexcraft-hex-of-pain' };
    s.effects.push({ id: `hx${kind}`, cardId: 'hxc', defId: 'hexcraft-hex-of-pain', casterId: 'p1', target: { kind: 'square', pos }, energy: 0, tokens: null, maintained: false, data: { hex: kind } });
  };

  it('a hex springs each time a wizard enters its square, with a log naming the hex; a dead wizard sets nothing off', () => {
    const s = open();
    hex(s, { x: 2, y: 2 }, 'hex-of-lethargy');
    triggerHexes(s, P(s, 'p0'));
    expect(P(s, 'p0').stun).toBe(1);
    triggerHexes(s, P(s, 'p0'));
    expect(P(s, 'p0').stun).toBe(2);
    expect(logs(s, 'hex')[0]).toMatchObject({ playerId: 'p0', data: { hex: 'hex-of-lethargy', pos: { x: 2, y: 2 } }, msg: { key: 'hex.triggered', params: { name: 'P0' } } });
    P(s, 'p0').alive = false;
    triggerHexes(s, P(s, 'p0'));
    expect(P(s, 'p0').stun).toBe(2);
  });

  it('only the hex on the square entered springs', () => {
    const s = open();
    hex(s, { x: 3, y: 2 }, 'hex-of-lethargy');
    triggerHexes(s, P(s, 'p0'));
    expect(P(s, 'p0').stun).toBe(0);
    expect(canHexAt(s, { x: 3, y: 2 })).toBe(false);
    expect(canHexAt(s, { x: 4, y: 4 })).toBe(true);
    expect(canHexAt(s, { x: 2, y: 2 })).toBe(false);
    expect(canHexAt(s, s.board.homes.p0)).toBe(false);
    s.objects.push({ id: 'o', kind: 'item', pos: { x: 4, y: 4 }, cracks: 0 });
    expect(canHexAt(s, { x: 4, y: 4 })).toBe(false);
  });
});

describe('discardRandom, counterCursed, beguiledFrom', () => {
  it('discards that many cards from the hand to the discard pile, never more than it holds, logging the count', () => {
    const s = open();
    for (let i = 0; i < 4; i++) give(s, 'p0', 'elemental-fireball');
    const had = [...P(s, 'p0').hand];
    const pile = s.discard.length;
    discardRandom(s, P(s, 'p0'), 2);
    expect(P(s, 'p0').hand).toHaveLength(had.length - 2);
    expect(s.discard).toHaveLength(pile + 2);
    expect(logs(s, 'discard').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'hex.discards', params: { name: 'P0', n: 2 } } });
    discardRandom(s, P(s, 'p0'), 99);
    expect(P(s, 'p0').hand).toEqual([]);
    const n = s.log.length;
    discardRandom(s, P(s, 'p0'), 3);
    expect(s.log.length).toBe(n);
  });

  it("counter curse bars one wizard's counters, only in a match with curses", () => {
    const s = open();
    s.effects.push({ id: 'cc', cardId: 'z', defId: 'd', casterId: 'p1', target: { kind: 'wizard', playerId: 'p0' }, energy: 0, tokens: null, maintained: false, data: { noCounters: 'p0' } });
    expect(counterCursed(s, 'p0')).toBe(true);
    expect(counterCursed(s, 'p1')).toBe(false);
    s.config.expansions = undefined;
    expect(counterCursed(s, 'p0')).toBe(false);
  });

  it('a Beguile square belongs to the wizard who made it', () => {
    const s = open();
    s.turn.flags.beguile = { pos: { x: 1, y: 1 }, by: 'p0' };
    expect(beguiledFrom(s, 'p0')).toEqual({ x: 1, y: 1 });
    expect(beguiledFrom(s, 'p1')).toBeNull();
    delete s.turn.flags.beguile;
    expect(beguiledFrom(s, 'p0')).toBeNull();
  });
});

describe('hex lookups and the teleport chain', () => {
  const fx = (s: GameState, id: string, target: unknown, data: Record<string, unknown>) => {
    s.cards.hxc = { id: 'hxc', defId: 'hexcraft-hex-of-pain' };
    s.effects.push({ id, cardId: 'hxc', defId: 'hexcraft-hex-of-pain', casterId: 'p1', target: target as never, energy: 0, tokens: null, maintained: false, data });
  };

  it('only a hex or mist effect on a square counts: not on a wizard, not without its flag', () => {
    const s = open();
    fx(s, 'a', { kind: 'wizard', playerId: 'p0' }, { hex: 'hex-of-lethargy' });
    fx(s, 'b', { kind: 'square', pos: { x: 6, y: 3 } }, {});
    place(s, 'p0', { x: 6, y: 3 });
    expect(canHexAt(s, { x: 6, y: 3 })).toBe(false); // p0 stands there
    place(s, 'p0', { x: 0, y: 0 });
    expect(canHexAt(s, { x: 6, y: 3 })).toBe(true);
    triggerHexes(s, P(s, 'p0'));
    expect(P(s, 'p0').stun).toBe(0);
    s.effects = [];
    fx(s, 'm', { kind: 'none' }, { mist: 'prismatic-mist', squares: [{ x: 6, y: 3 }] });
    expect(canHexAt(s, { x: 6, y: 3 })).toBe(false);
    expect(canHexAt(s, { x: 7, y: 3 })).toBe(true);
  });

  it('an unknown hex or mist kind does nothing and does not log', () => {
    const s = open();
    fx(s, 'h', { kind: 'square', pos: { x: 2, y: 2 } }, { hex: 'no-such-hex' });
    fx(s, 'm', { kind: 'none' }, { mist: 'no-such-mist', squares: [{ x: 2, y: 2 }] });
    triggerHexes(s, P(s, 'p0'));
    expect(logs(s, 'hex')).toEqual([]);
  });

  it("a Prismatic Mist square logs with the mist's card, and a wizard in it feels it", () => {
    const s = open();
    fx(s, 'm', { kind: 'none' }, { mist: 'prismatic-mist', squares: [{ x: 2, y: 2 }] });
    triggerHexes(s, P(s, 'p0'));
    expect(logs(s, 'hex')[0]).toMatchObject({ playerId: 'p0', data: { mist: 'prismatic-mist', pos: { x: 2, y: 2 } }, msg: { key: 'hex.triggered', params: { name: 'P0' } } });
  });

  it('teleport chains stop after 8 further teleports', () => {
    const s = open();
    for (const k of Object.keys(s.board.squares)) {
      const [x, y] = k.split(',').map(Number);
      fx(s, `h${x}-${y}`, { kind: 'square', pos: { x, y } }, { hex: 'hex-of-teleportation' });
    }
    teleportWizard(s, P(s, 'p0'), 'E', 1);
    const moves = logs(s, 'move').filter((e) => (e.msg as { key: string }).key === 'hex.teleported');
    expect(moves).toHaveLength(9);
  });
});
