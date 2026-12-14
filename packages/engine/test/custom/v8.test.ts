// Block format v8 (wiz-war-bf9s group 2): statuses and items - Ugly, damage reduction (as the Bear spirit), a lifesteal
// item (as Shadowstone) and relics (one relic or one treasure).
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
import { edgeKeyOf, hasLos } from '../../src/board.js';
import { act, clearWalls, give, P, pass, place, setup } from '../helpers.js';

let n = 0;
const card = (behavior: BlocksBehavior, type: CardType = 'neutral', range: 'caster' | 'adjacent' | 'los' | 'anywhere' = 'los'): CustomCard => ({
  schema: 'wizwar-card@1',
  id: `u-v8card${String(++n).padStart(4, '0')}`.slice(0, 12),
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
  ugly: { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'ugly' }] } },
  tough: { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'toughen', amount: 2, tokens: 2 }] } },
  steal: { kind: 'blocks', item: { modifiers: [{ stat: 'lifesteal', add: 1 }] } },
} satisfies Record<string, BlocksBehavior>;

describe('block format v8: statuses and items', () => {
  it('validates, needs interpreter 8, scores and writes text; relics are items and need Bestial Forces', () => {
    expect(INTERPRETER).toBeGreaterThanOrEqual(8);
    for (const [k, b] of Object.entries(B)) {
      expect(validateBlocks(b, k === 'steal' ? 'item' : 'neutral'), k).toEqual([]);
      expect(requiredInterpreter(b), k).toBe(8);
      expect(powerScore(b), k).toBeGreaterThan(0);
      expect(blocksText(b).length, k).toBeGreaterThan(0);
    }
    const relic = { ...card(B.steal, 'item', 'caster'), traits: ['Relic'] };
    expect(validatePack(pack([relic], 7)).some((i) => i.key === 'interpreter')).toBe(true);
    expect(validatePack(pack([relic]))).toEqual([]);
    expect(packUsesExpansions(pack([relic]))).toEqual(['bestial-forces']);
    expect(validatePack(pack([{ ...card(B.tough, 'neutral', 'caster'), traits: ['Relic'] }])).some((i) => i.key === 'relicItem')).toBe(true);
    expect(packUsesExpansions(pack([card(B.ugly, 'neutral', 'caster')]))).toEqual(['classic-grimoire']);
  });

  it('ugly sends a foe in sight out of it', () => {
    const c = card(B.ugly, 'neutral', 'caster');
    installCustomCards([c]);
    const s = setup();
    s.config = { ...s.config, expansions: [] };
    clearWalls(s);
    s.board.closedSeams = ['we', 'ns'];
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    for (const d of ['W', 'E', 'S'] as const) s.board.edges[edgeKeyOf({ x: 4, y: 3 }, d)].kind = 'wall';
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(hasLos(s.board, { x: 2, y: 2 }, P(s, 'p1').pos)).toBe(false);
  });

  it('toughen takes 2 off each hit while it lasts', () => {
    const c = { ...card(B.tough, 'neutral', 'caster'), duration: 'temporary' as const };
    installCustomCards([c]);
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(s.effects.some((e) => e.data?.reduce === 2)).toBe(true);
    const fb = give(s, 'p1', 'elemental-fireball');
    s.turn.active = 1;
    s.turn.attacks = 0;
    act(s, 'p1', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(P(s, 'p0').life).toBe(15 - 3);
  });

  it('a lifesteal item heals its carrier by the physical damage they deal', () => {
    const c = card(B.steal, 'item', 'caster');
    installCustomCards([c]);
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 3, y: 2 });
    P(s, 'p0').life = 10;
    const id = 'lsitem1';
    s.cards[id] = { id, defId: c.id };
    P(s, 'p0').items.push(id);
    s.dice = [4, 4];
    act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } } as never);
    pass(s);
    const dealt = 15 - P(s, 'p1').life;
    expect(dealt).toBeGreaterThan(0);
    expect(P(s, 'p0').life).toBe(10 + dealt);
  });
});
