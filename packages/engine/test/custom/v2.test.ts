// Block format v2 (phase-4-plan.md PR 4.6): items, area targets, the wider statuses, damage over time; interpreter 2.
import { describe, expect, it } from 'vitest';
import { blocksText, english, INTERPRETER, needsV2, powerScore, validateBlocks, validatePack, type BlocksBehavior, type CustomCard, type CustomPack } from '../../src/index.js';

const card = (behavior: BlocksBehavior, over: Partial<CustomCard> = {}): CustomCard => ({
  schema: 'wizwar-card@1',
  id: 'u-v2testcard',
  name: 'V2',
  look: { school: 'Elemental', illustration: 'Fireball' },
  type: 'attack',
  types: ['attack'],
  range: 'los',
  ranges: ['los'],
  duration: 'instant',
  traits: [],
  energyValue: null,
  copies: 1,
  text: '',
  behavior,
  ...over,
});
const pack = (c: CustomCard, interpreter: number): CustomPack => ({ schema: 'wizwar-pack@1', interpreter, name: 'P', description: '', look: 'Elemental', cards: [c] });
const keys = (b: BlocksBehavior, t: Parameters<typeof validateBlocks>[1] = 'attack') => validateBlocks(b, t).map((i) => i.key);

const area: BlocksBehavior = { kind: 'blocks', cast: { target: { kind: 'area', shape: 'losWizards' }, steps: [{ do: 'damage', amount: 2 }] } };
const dot: BlocksBehavior = { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'dot', amount: 1, tokens: 3 }] } };
const item: BlocksBehavior = {
  kind: 'blocks',
  item: { modifiers: [{ stat: 'speed', add: 1 }], uses: [{ target: { kind: 'wizardOrObject', range: 'los' }, steps: [{ do: 'damage', amount: 2, physical: true }] }] },
};

describe('block format v2', () => {
  it('is interpreter 2 or later', () => expect(INTERPRETER).toBeGreaterThanOrEqual(2));

  it('validates area targets, damage over time, statuses with tokens and items', () => {
    expect(keys(area)).toEqual([]);
    expect(keys(dot)).toEqual([]);
    expect(keys({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'status', status: 'extraAttack', tokens: 2 }] } }, 'neutral')).toEqual([]);
    expect(keys(item, 'item')).toEqual([]);
    expect(keys({ kind: 'blocks', cast: { target: { kind: 'area', shape: 'nowhere' as never }, steps: [{ do: 'damage', amount: 1 }] } })).toContain('target');
    expect(keys({ kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'dot', amount: 9, tokens: 9 }] } })).toContain('between');
    expect(keys({ kind: 'blocks', item: { modifiers: [{ stat: 'speed', add: 5 }] } }, 'item')).toContain('between');
    expect(
      keys(
        {
          kind: 'blocks',
          item: {
            modifiers: [
              { stat: 'speed', add: 1 },
              { stat: 'speed', add: 1 },
            ],
          },
        },
        'item',
      ),
    ).toContain('duplicateStat');
    expect(keys({ kind: 'blocks', item: {} }, 'item')).toContain('itemNeeded');
    expect(keys({ ...item, cast: area.cast }, 'item')).toContain('itemNeeded');
    expect(keys(item, 'attack')).toContain('behavior');
    // statuses: only on yourself
    expect(keys({ kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'status', status: 'ward' }] } })).toContain('stepTarget');
  });

  it('packs written for interpreter 1 may not use v2; v1 behaviour is still valid in both', () => {
    const v1: BlocksBehavior = { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'damage', amount: 3 }] } };
    expect(needsV2(v1)).toBe(false);
    expect(needsV2(area) && needsV2(dot) && needsV2(item)).toBe(true);
    expect(needsV2({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'status', status: 'strength', tokens: 2 }] } })).toBe(true);
    expect(validatePack(pack(card(v1), 1))).toEqual([]);
    expect(validatePack(pack(card(v1), 2))).toEqual([]);
    expect(validatePack(pack(card(area), 1)).map((i) => i.key)).toContain('interpreter');
    expect(validatePack(pack(card(area), 2))).toEqual([]);
    expect(validatePack(pack(card(item, { type: 'item', types: ['item'], range: 'los', ranges: ['los'], duration: 'permanent' }), 2))).toEqual([]);
    // a server refuses packs for a newer interpreter than its own (its check: interpreter <= INTERPRETER)
    expect(validatePack(pack(card(v1), INTERPRETER + 1)).map((i) => i.key)).toContain('interpreter');
  });

  it('writes the new rules in words and scores them', () => {
    const text = (b: BlocksBehavior) => blocksText(b).map(english).join(' ');
    expect(text(area)).toBe('Every wizard in line of sight is a target. Deal 2 magical damage to the target.');
    expect(text(dot)).toBe('Target another wizard in line of sight. The target suffers 1 damage at the start of each of your turns, for 3 turns.');
    expect(text(item)).toContain('While carried: speed plus 1.');
    expect(text(item)).toContain('Use 1:');
    expect(powerScore(area)).toBeGreaterThan(powerScore({ kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'damage', amount: 2 }] } }));
    expect(powerScore(item)).toBeGreaterThan(0);
  });
});
