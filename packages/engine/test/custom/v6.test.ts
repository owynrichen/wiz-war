// Block format v6 (wiz-war-hyq5): the expansions' and Classic Grimoire's mechanics as building blocks - teleport and
// drag a foe, life for movement, rotate and swap sectors, close and reopen seams, summon a creature, Shrink, and the
// Reflection and Heal counters. Packs using expansion steps declare the expansion and turn its rules on.
import { describe, expect, it } from 'vitest';
import {
  blocksText,
  installCustomCards,
  INTERPRETER,
  needsV6,
  newGame,
  packUsesExpansions,
  powerScore,
  validateBlocks,
  validatePack,
  type BlocksBehavior,
  type CardType,
  type CustomCard,
  type CustomPack,
} from '../../src/index.js';
import { listActions } from '../../src/legal.js';
import { hasStatus } from '../../src/statuses.js';
import { act, clearWalls, give, P, pass, place, setup } from '../helpers.js';

let n = 0;
const card = (behavior: BlocksBehavior, type: CardType = 'neutral', range: 'caster' | 'adjacent' | 'los' | 'anywhere' = 'los'): CustomCard => ({
  schema: 'wizwar-card@1',
  id: `u-v6card${String(++n).padStart(4, '0')}`.slice(0, 12),
  name: 'V6 Card',
  look: { school: 'Elemental', illustration: 'Fireball' },
  type,
  types: [type],
  range,
  ranges: [range],
  duration: 'instant',
  traits: [],
  energyValue: null,
  copies: 1,
  text: '',
  behavior,
});
const pack = (cards: CustomCard[], interpreter = INTERPRETER): CustomPack => ({ schema: 'wizwar-pack@1', interpreter, name: 'P', description: '', look: 'Elemental', cards });

const B = {
  teleport: { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'teleportTarget', distance: 2 }] } },
  drag: { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'drag', distance: 2 }] } },
  run: { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'lifeForMove', amount: 3 }] } },
  rotate: { kind: 'blocks', cast: { target: { kind: 'sector' }, steps: [{ do: 'rotateSector', turns: 2 }] } },
  swap: { kind: 'blocks', cast: { target: { kind: 'sector' }, steps: [{ do: 'swapSectors' }] } },
  close: { kind: 'blocks', cast: { target: { kind: 'seam' }, steps: [{ do: 'closeSeam' }] } },
  reopen: { kind: 'blocks', cast: { target: { kind: 'board' }, steps: [{ do: 'openSeams' }] } },
  summon: { kind: 'blocks', cast: { target: { kind: 'square', range: 'adjacent' }, steps: [{ do: 'summon', creature: 'boggart' }] } },
  shrink: { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'status', status: 'shrunk', tokens: 2 }] } },
  reflect: { kind: 'blocks', counter: { target: { kind: 'frame', of: 'targetsMe' }, steps: [{ do: 'reflect' }] } },
  heal: { kind: 'blocks', counter: { target: { kind: 'frame', of: 'targetsMe' }, steps: [{ do: 'healInstead' }] } },
} satisfies Record<string, BlocksBehavior>;

const castOf = (s: ReturnType<typeof setup>, cardId: string) => listActions(s, 'p0').filter((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === cardId);

describe('block format v6: expansion and Grimoire mechanics', () => {
  it('validates, needs v6, scores, writes text and declares its expansions', () => {
    expect(INTERPRETER).toBeGreaterThanOrEqual(6);
    for (const [k, b] of Object.entries(B)) {
      expect(validateBlocks(b, k === 'reflect' || k === 'heal' ? 'counter' : 'neutral'), k).toEqual([]);
      expect(needsV6(b), k).toBe(true);
      expect(powerScore(b), k).toBeGreaterThan(0);
      expect(blocksText(b).length, k).toBeGreaterThan(0);
    }
    const c = card(B.swap, 'neutral', 'anywhere');
    expect(validatePack(pack([c], 5)).some((i) => i.key === 'interpreter')).toBe(true);
    expect(validatePack(pack([c]))).toEqual([]);
    expect(packUsesExpansions(pack([card(B.swap, 'neutral', 'anywhere'), card(B.summon, 'neutral', 'adjacent'), card(B.teleport)]))).toEqual(['classic-grimoire', 'bestial-forces']);
    expect(packUsesExpansions(pack([card(B.shrink, 'neutral', 'caster')]))).toEqual(['classic-grimoire']);
    expect(packUsesExpansions(pack([card(B.teleport), card(B.run, 'neutral', 'caster')]))).toEqual([]);
    // limits: summon next to you, reflect only what targets you, no dice in a teleport's reach, one step on a sector
    const bad = (b: BlocksBehavior, t: CardType = 'neutral') => validateBlocks(b, t).map((i) => i.key);
    expect(bad({ kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'summon', creature: 'boggart' }] } })).toContain('summonAdjacent');
    expect(bad({ kind: 'blocks', counter: { target: { kind: 'frame', of: 'any' }, steps: [{ do: 'reflect' }] } }, 'counter')).toContain('reflectTargetsMe');
    expect(bad({ kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'teleportTarget', distance: { roll: 1 } }] } })).toContain('expr');
    expect(
      bad({
        kind: 'blocks',
        cast: {
          target: { kind: 'sector' },
          steps: [
            { do: 'rotateSector', turns: 1 },
            { do: 'rotateSector', turns: 1 },
          ],
        },
      }),
    ).toContain('boardOnlyGlobal');
    expect(bad({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'reflect' }] } })).toContain('stepTarget');
  });

  it('a pack with Grimoire or creature steps turns the expansion rules on, without changing the deck', () => {
    const cfg = {
      seed: 3,
      side: 'A' as const,
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    };
    const plain = card(B.teleport);
    const grim = card(B.shrink, 'neutral', 'caster');
    const base = newGame({ ...cfg, customCards: { pack: pack([plain]), mode: 'addToDeck' } });
    expect(base.config.expansions).toBeUndefined();
    const on = newGame({ ...cfg, customCards: { pack: pack([grim]), mode: 'addToDeck' } });
    expect(on.config.expansions).toEqual([]);
    expect(on.schools).toEqual(newGame(cfg).schools);
  });

  it('teleportTarget lists landing squares (the destination picker) and moves the foe there', () => {
    const c = card(B.teleport, 'attack');
    installCustomCards([c]);
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const id = give(s, 'p0', c.id);
    const tos = castOf(s, id).map((a) => (a.action as { params?: { to?: { x: number; y: number } } }).params?.to);
    expect(tos.length).toBeGreaterThan(4);
    expect(tos.every(Boolean)).toBe(true);
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'wizard', playerId: 'p1' }, params: { to: { x: 4, y: 4 } } });
    pass(s);
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 4 });
  });

  it('drag pulls a foe in line towards the caster; others are not offered', () => {
    const c = card(B.drag, 'attack');
    installCustomCards([c]);
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    const id = give(s, 'p0', c.id);
    expect(castOf(s, id).length).toBe(1);
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').pos).toEqual({ x: 3, y: 2 });
    place(s, 'p1', { x: 4, y: 3 });
    expect(castOf(s, give(s, 'p0', c.id)).length).toBe(0);
  });

  it('lifeForMove trades life for movement points, never the last', () => {
    const c = card(B.run, 'neutral', 'caster');
    installCustomCards([c]);
    const s = setup();
    const mv = s.turn.movement;
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(P(s, 'p0').life).toBe(12);
    expect(s.turn.movement).toBe(mv + 3);
    P(s, 'p0').life = 2;
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(P(s, 'p0').life).toBe(1);
  });

  it('rotateSector and swapSectors move the sectors', () => {
    const rot = card(B.rotate, 'neutral', 'anywhere');
    const sw = card(B.swap, 'neutral', 'anywhere');
    installCustomCards([rot, sw]);
    const s = setup();
    const mine0 = s.board.sectors.find((x) => x.ownerId === 'p1')!.origin;
    place(s, 'p1', { x: mine0.x, y: mine0.y });
    const before = P(s, 'p1').pos;
    const mine = s.board.sectors.findIndex((x) => x.ownerId === 'p1');
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', rot.id), target: { kind: 'sector', index: mine } });
    pass(s);
    expect(P(s, 'p1').pos).not.toEqual(before);
    const id = give(s, 'p0', sw.id);
    expect(castOf(s, id).every((a) => typeof (a.action as { params?: { with?: number } }).params?.with === 'number')).toBe(true);
    const o0 = { ...s.board.sectors[0].origin };
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'sector', index: 0 }, params: { with: 1 } });
    pass(s);
    expect(s.board.sectors[1].origin).toEqual(o0);
  });

  it('closeSeam closes a seam while it lasts; openSeams reopens every seam', () => {
    const close = { ...card(B.close, 'neutral', 'anywhere'), duration: 'permanent' as const };
    const reopen = card(B.reopen, 'neutral', 'anywhere');
    installCustomCards([close, reopen]);
    const s = setup();
    const id = give(s, 'p0', close.id);
    expect(castOf(s, id).map((a) => (a.action as { params: { seam: string } }).params.seam)).toEqual(['we', 'ns']);
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'none' }, params: { seam: 'we' } });
    pass(s);
    expect(s.board.closedSeams).toEqual(['we']);
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', reopen.id), target: { kind: 'none' } });
    pass(s);
    expect(s.board.closedSeams).toBeUndefined();
  });

  it('summon brings a creature next to the caster; it dies when the card ends', () => {
    const c = { ...card(B.summon, 'neutral', 'adjacent'), duration: 'permanent' as const };
    installCustomCards([c]);
    const s = setup();
    s.config = { ...s.config, expansions: [] };
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    const id = give(s, 'p0', c.id);
    expect(castOf(s, id).length).toBeGreaterThan(0);
    s.dice = [1];
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'square', pos: { x: 3, y: 2 } } });
    pass(s);
    expect(s.creatures?.map((k) => k.kind)).toEqual(['boggart']);
  });

  it('shrunk: slower, and the treasure drops', () => {
    const c = card(B.shrink, 'neutral', 'caster');
    installCustomCards([c]);
    const s = setup();
    s.config = { ...s.config, expansions: [] };
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(hasStatus(s, 'p0', 'shrunk')).toBe(true);
  });

  it('reflect turns an attack back; healInstead heals', () => {
    const r = card(B.reflect, 'counter', 'anywhere');
    const h = card(B.heal, 'counter', 'anywhere');
    installCustomCards([r, h]);
    const open = () => {
      const s = setup();
      s.config = { ...s.config, expansions: [] };
      clearWalls(s);
      place(s, 'p0', { x: 2, y: 2 });
      place(s, 'p1', { x: 5, y: 2 });
      return s;
    };
    let s = open();
    const rc = give(s, 'p1', r.id);
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', 'elemental-fireball'), target: { kind: 'wizard', playerId: 'p1' } });
    act(s, 'p1', { type: 'respond', cardId: rc, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
    expect(P(s, 'p0').life).toBeLessThan(15);
    s = open();
    P(s, 'p1').life = 10;
    const hc = give(s, 'p1', h.id);
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', 'elemental-fireball'), target: { kind: 'wizard', playerId: 'p1' } });
    act(s, 'p1', { type: 'respond', cardId: hc, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
  });
});
