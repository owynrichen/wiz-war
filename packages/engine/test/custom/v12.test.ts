// Block format v12 (wiz-war-bf9s group 6): a thrown item (throwSelf, item uses only) and the punch-damage modifier.
import { describe, expect, it } from 'vitest';
import { INTERPRETER, requiredInterpreter, validateBlocks, type BlocksBehavior } from '../../src/index.js';

describe('block format v12', () => {
  it('throwSelf is for item uses; punchDamage is an item stat; both need interpreter 12', () => {
    expect(INTERPRETER).toBeGreaterThanOrEqual(12);
    const dagger: BlocksBehavior = {
      kind: 'blocks',
      item: { modifiers: [{ stat: 'punchDamage', add: 3 }], uses: [{ target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'damage', amount: 3 }, { do: 'throwSelf' }] }] },
    };
    expect(validateBlocks(dagger, 'item')).toEqual([]);
    expect(requiredInterpreter(dagger)).toBe(12);
    expect(validateBlocks({ kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'throwSelf' }] } }, 'attack').map((i) => i.key)).toContain('throwItemOnly');
    expect(validateBlocks({ kind: 'blocks', item: { modifiers: [{ stat: 'punchDamage', add: 4 }] } }, 'item').map((i) => i.key)).toContain('between');
  });
});
