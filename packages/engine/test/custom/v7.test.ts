// Block format v7 (wiz-war-bf9s group 1): walls and doors - Wall of Shadow, Wall of Water, lock/unlock, Trade Lairs.
import { describe, expect, it } from 'vitest';
import {
  blocksText,
  installCustomCards,
  INTERPRETER,
  requiredInterpreter,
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
import { edgeKeyOf, hasLos } from '../../src/board.js';
import { act, clearWalls, give, P, pass, place, setup } from '../helpers.js';

let n = 0;
const card = (behavior: BlocksBehavior, type: CardType = 'neutral', range: 'caster' | 'adjacent' | 'los' | 'anywhere' = 'los'): CustomCard => ({
  schema: 'wizwar-card@1',
  id: `u-v7card${String(++n).padStart(4, '0')}`.slice(0, 12),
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
  shadow: { kind: 'blocks', cast: { target: { kind: 'edge', range: 'los', is: 'open' }, steps: [{ do: 'shadowWall' }] } },
  wave: { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'waterWave' }] } },
  unlock: { kind: 'blocks', cast: { target: { kind: 'edge', range: 'adjacent', is: 'wallOrDoor' }, steps: [{ do: 'unlockDoor' }] } },
  lock: { kind: 'blocks', cast: { target: { kind: 'edge', range: 'adjacent', is: 'wallOrDoor' }, steps: [{ do: 'lockDoor' }] } },
  trade: { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'anywhere' }, steps: [{ do: 'tradeLairs' }] } },
} satisfies Record<string, BlocksBehavior>;

const grim = () => {
  const s = setup();
  s.config = { ...s.config, expansions: [] };
  clearWalls(s);
  s.board.closedSeams = ['we', 'ns'];
  return s;
};

describe('block format v7: walls and doors', () => {
  it('validates, needs interpreter 7, scores, writes text and declares the Grimoire', () => {
    expect(INTERPRETER).toBeGreaterThanOrEqual(7);
    for (const [k, b] of Object.entries(B)) {
      expect(validateBlocks(b, 'neutral'), k).toEqual([]);
      expect(requiredInterpreter(b), k).toBe(7);
      expect(powerScore(b), k).toBeGreaterThan(0);
      expect(blocksText(b).length, k).toBeGreaterThan(0);
    }
    const c = card(B.wave, 'neutral', 'caster');
    expect(validatePack(pack([c], 6)).some((i) => i.key === 'interpreter')).toBe(true);
    expect(validatePack(pack([c]))).toEqual([]);
    expect(packUsesExpansions(pack([c]))).toEqual(['classic-grimoire']);
    expect(packUsesExpansions(pack([card(B.unlock, 'neutral', 'adjacent')]))).toEqual([]);
    expect(validateBlocks({ kind: 'blocks', cast: { target: { kind: 'edge', range: 'los', is: 'wallOrDoor' }, steps: [{ do: 'shadowWall' }] } }, 'neutral').map((i) => i.key)).toContain('stepTarget');
  });

  it('shadowWall raises a curtain that blocks sight', () => {
    const c = card(B.shadow);
    installCustomCards([c]);
    const s = grim();
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    const key = edgeKeyOf({ x: 3, y: 2 }, 'E');
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'edge', key } });
    pass(s);
    expect(s.board.edges[key].overlay).toBe('shadow');
    expect(hasLos(s.board, { x: 2, y: 2 }, { x: 5, y: 2 })).toBe(false);
  });

  it('waterWave washes a foe 2 squares, with crush damage against a wall', () => {
    const c = card(B.wave, 'neutral', 'caster');
    installCustomCards([c]);
    const s = grim();
    place(s, 'p0', { x: 3, y: 3 });
    place(s, 'p1', { x: 4, y: 3 });
    s.board.edges[edgeKeyOf({ x: 5, y: 3 }, 'E')].kind = 'wall';
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(P(s, 'p1').pos).toEqual({ x: 5, y: 3 });
    expect(P(s, 'p1').life).toBe(14);
  });

  it('unlockDoor and lockDoor offer only fitting doors and change the lock', () => {
    const un = card(B.unlock, 'neutral', 'adjacent');
    const lk = card(B.lock, 'neutral', 'adjacent');
    installCustomCards([un, lk]);
    const s = setup();
    const door = Object.values(s.board.edges).find((e) => e.kind === 'door' && e.homeOf === 'p1')!;
    const [, xy] = door.key.split(':');
    const [x, y] = xy.split(',').map(Number);
    place(s, 'p0', { x, y });
    const lid = give(s, 'p0', lk.id);
    expect(listActions(s, 'p0').some((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === lid)).toBe(false);
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', un.id), target: { kind: 'edge', key: door.key } });
    pass(s);
    expect(s.board.edges[door.key].unlocked).toBe(true);
    act(s, 'p0', { type: 'cast', cardId: lid, target: { kind: 'edge', key: door.key } });
    pass(s);
    expect(s.board.edges[door.key].unlocked).toBeUndefined();
  });

  it('tradeLairs swaps the two home bases', () => {
    const c = card(B.trade, 'neutral', 'anywhere');
    installCustomCards([c]);
    const s = setup();
    s.config = { ...s.config, expansions: [] };
    const h0 = { ...s.board.homes.p0 };
    const h1 = { ...s.board.homes.p1 };
    place(s, 'p0', h0);
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(s.board.homes.p0).toEqual(h1);
    expect(s.board.homes.p1).toEqual(h0);
  });
});
