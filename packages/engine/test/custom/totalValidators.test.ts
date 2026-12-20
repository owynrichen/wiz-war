// wiz-war-nhll.2.4: the validators return issues for any input and never throw (a null card, steps that are not a list,
// nesting 100,000 deep, a cycle), so no caller depends on a catch around them.
import { describe, expect, it } from 'vitest';
import { cloneCard, packTextIssues, validateBlocks, validateCustomCard, validatePack, type CustomPack } from '../../src/index.js';

const base = (): CustomPack => ({ schema: 'wizwar-pack@1', interpreter: 12, name: 'P', description: '', look: 'Elemental', cards: [cloneCard('elemental-fireball', 'u-total00001', 'Bolt')] });
const nest = (n: number, leaf: unknown, wrap: (v: unknown) => unknown) => {
  let v = leaf;
  for (let i = 0; i < n; i++) v = wrap(v);
  return v;
};
const withBehavior = (b: unknown): CustomPack => {
  const p = base();
  (p.cards[0] as unknown as { behavior: unknown }).behavior = b;
  return p;
};

describe('validators are total', () => {
  it('base pack stays valid', () => expect(validatePack(base())).toEqual([]));

  it('malformed shapes are issues, not throws', () => {
    const shapes: unknown[] = [
      null,
      0,
      'x',
      [],
      { cards: null },
      { ...base(), cards: [null] },
      { ...base(), cards: [1, 'x', []] },
      withBehavior({ kind: 'blocks', cast: null }),
      withBehavior({ kind: 'blocks', cast: { steps: 'x' } }),
      withBehavior({ kind: 'blocks', cast: { target: null, steps: [null] } }),
      withBehavior({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'if', cond: null, then: null }] } }),
      withBehavior({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'rollTable', rows: [null, 5] }] } }),
      withBehavior({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'global', rules: [null], onCast: [null] }] } }),
      withBehavior({ kind: 'blocks', item: { modifiers: [null], uses: [null] } }),
    ];
    for (const s of shapes) {
      expect(() => validatePack(s as CustomPack)).not.toThrow();
      expect(validatePack(s as CustomPack).length).toBeGreaterThan(0);
      expect(() => packTextIssues(s as CustomPack)).not.toThrow();
      expect(() => validateCustomCard(s as never)).not.toThrow();
      expect(() => validateBlocks(s as never, 'attack')).not.toThrow();
    }
  });

  it('refuses deep nesting and cycles without recursing', () => {
    const deepIf = nest(100_000, { do: 'drop' }, (v) => ({ do: 'if', cond: { casterInHome: true }, then: [v] }));
    const deepArray = nest(100_000, 1, (v) => [v]);
    const cyc: Record<string, unknown> = { do: 'if', cond: { casterInHome: true } };
    cyc.then = [cyc];
    const packs = [
      withBehavior({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [deepIf] } }),
      { ...base(), description: deepArray as never },
      { ...base(), name: deepArray as never },
      withBehavior({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [cyc] } }),
    ];
    for (const p of packs) {
      expect(() => validatePack(p)).not.toThrow();
      expect(validatePack(p).length).toBeGreaterThan(0);
    }
    expect(validatePack(packs[0]).map((i) => i.key)).toEqual(['tooDeep']);
    expect(() => validateBlocks(packs[0].cards[0].behavior as never, 'attack')).not.toThrow();
  });

  it('an if nested past the limit is one depth issue per level, not a walk of the whole nest', () => {
    const b = { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [nest(30, { do: 'damage', amount: 1 }, (v) => ({ do: 'if', cond: { casterInHome: true }, then: [v] }))] } };
    const keys = validateBlocks(b as never, 'attack').map((i) => i.key);
    expect(keys).toContain('depth');
    expect(keys.length).toBeLessThan(5);
  });

  it('an item stat must be one of the real stats, not an inherited object key', () => {
    for (const stat of ['toString', '__proto__', 'constructor', 'hasOwnProperty']) {
      const keys = validateBlocks({ kind: 'blocks', item: { modifiers: [{ stat, add: 1 }] } } as never, 'item').map((i) => i.key);
      expect(keys, stat).toContain('between');
    }
  });
});
