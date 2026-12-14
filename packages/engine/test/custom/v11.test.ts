// Card format v11 (wiz-war-bf9s group 5): energy and range - random and flash energy cards, and the same-sector range.
import { describe, expect, it } from 'vitest';
import {
  installCustomCards,
  INTERPRETER,
  newGame,
  packTurnsRulesOn,
  packUsesExpansions,
  packUsesSchools,
  validateCustomCard,
  validatePack,
  type BlocksBehavior,
  type CustomCard,
  type CustomPack,
} from '../../src/index.js';
import { canBoostSpeedWith, committedEnergy } from '../../src/engine.js';
import { listActions } from '../../src/legal.js';
import { act, clearWalls, give, P, pass, place, setup } from '../helpers.js';

const energy = (id: string, extra: Partial<CustomCard>): CustomCard => ({
  schema: 'wizwar-card@1',
  id,
  name: 'Odd Energy',
  look: { school: 'Elemental', illustration: 'Fireball' },
  type: 'energy',
  types: ['energy'],
  range: null,
  ranges: [],
  duration: null,
  traits: [],
  energyValue: 2,
  copies: 1,
  text: '',
  behavior: { kind: 'none' },
  ...extra,
});
const zap: BlocksBehavior = { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'sector' }, steps: [{ do: 'damage', amount: 2 }] } };
const sectorCard: CustomCard = {
  ...energy('u-v11sector1', {}),
  name: 'Sector Zap',
  type: 'attack',
  types: ['attack'],
  range: 'sector',
  ranges: ['sector'],
  duration: 'instant',
  energyValue: null,
  behavior: zap,
};
const pack = (cards: CustomCard[], interpreter = INTERPRETER): CustomPack => ({ schema: 'wizwar-pack@1', interpreter, name: 'P', description: '', look: 'Elemental', cards });

describe('card format v11: energy and range', () => {
  const rnd = energy('u-v11random1', { energyKind: 'random' });
  const flash = energy('u-v11flash01', { energyKind: 'flash', energyValue: 3 });

  it('validates, needs interpreter 11, and turns the right rules on', () => {
    expect(INTERPRETER).toBeGreaterThanOrEqual(11);
    for (const c of [rnd, flash, sectorCard]) {
      expect(validateCustomCard(c), c.id).toEqual([]);
      expect(
        validatePack(pack([c], 10)).some((i) => i.key === 'interpreter'),
        c.id,
      ).toBe(true);
      expect(validatePack(pack([c])), c.id).toEqual([]);
    }
    expect(validateCustomCard({ ...rnd, energyValue: 9 }).map((i) => i.key)).toContain('between');
    expect(validateCustomCard({ ...sectorCard, energyKind: 'flash' }).map((i) => i.key)).toContain('energyKind');
    expect(packUsesSchools(pack([rnd]))).toEqual(['Chaos']);
    expect(packUsesExpansions(pack([rnd, flash]))).toEqual(['malefic-curses', 'bestial-forces']);
    expect(packTurnsRulesOn(pack([flash]))).toBe(true);
    expect(packTurnsRulesOn(pack([sectorCard]))).toBe(false);
    const cfg = {
      seed: 1,
      side: 'A' as const,
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    };
    expect(newGame({ ...cfg, customCards: { pack: pack([flash]), mode: 'addToDeck' } }).config.expansions).toEqual([]);
  });

  it('random energy rolls a die plus its bonus; flash energy never boosts speed', () => {
    installCustomCards([rnd, flash]);
    const s = setup();
    s.config = { ...s.config, expansions: [] };
    const r = give(s, 'p0', rnd.id);
    s.dice = [4];
    expect(committedEnergy(s, P(s, 'p0'), [r])).toBe(6);
    expect(canBoostSpeedWith(s, P(s, 'p0'), give(s, 'p0', flash.id))).toBe(false);
  });

  it('the same-sector range reaches a wizard in the caster sector, not beyond', () => {
    installCustomCards([sectorCard]);
    const s = setup();
    clearWalls(s);
    const o = s.board.sectors.find((x) => x.ownerId === 'p0')!.origin;
    place(s, 'p0', { x: o.x, y: o.y });
    place(s, 'p1', { x: o.x + 3, y: o.y + 3 });
    const id = give(s, 'p0', sectorCard.id);
    expect(listActions(s, 'p0').some((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === id)).toBe(true);
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(13);
    const far = s.board.sectors.find((x) => x.ownerId === 'p1')!.origin;
    place(s, 'p1', { x: far.x + 1, y: far.y + 1 });
    const id2 = give(s, 'p0', sectorCard.id);
    expect(listActions(s, 'p0').some((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === id2)).toBe(false);
  });
});
