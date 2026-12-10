// Block format v3 (specs/013-malefic-curses MC-1.3): discard, moveTarget, drop, endPhase, rollTable, the roll formula
// and the target-hand count; interpreter 3. A v2 pack can't use them.
import { describe, expect, it } from 'vitest';
import { blocksText, english, installCustomCards, INTERPRETER, needsV3, powerScore, validateBlocks, validatePack, type BlocksBehavior, type CustomCard, type CustomPack } from '../../src/index.js';
import { act, clearWalls, give, P, place, setup } from '../helpers.js';

let n = 0;
const card = (behavior: BlocksBehavior, over: Partial<CustomCard> = {}): CustomCard => ({
  schema: 'wizwar-card@1',
  id: `u-v3test${String(++n).padStart(4, '0')}`,
  name: 'V3',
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
const at = (steps: BlocksBehavior['cast'] extends infer A ? (A extends { steps: infer S } ? S : never) : never): BlocksBehavior => ({
  kind: 'blocks',
  cast: { target: { kind: 'wizard', range: 'los' }, steps },
});
const keys = (b: BlocksBehavior) => validateBlocks(b, 'attack').map((i) => i.key);
const passAll = (s: ReturnType<typeof setup>) => {
  while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
};
function table() {
  const s = setup(2);
  clearWalls(s);
  place(s, 'p0', { x: 1, y: 2 });
  place(s, 'p1', { x: 3, y: 2 });
  return s;
}
function cast(b: BlocksBehavior) {
  const c = card(b);
  installCustomCards([c]);
  const s = table();
  const id = give(s, 'p0', c.id);
  act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'wizard', playerId: 'p1' } });
  passAll(s);
  return s;
}

const roll = at([{ do: 'damage', amount: { roll: 2, add: 1 } }]);
const table4 = at([{ do: 'rollTable', rows: [[{ do: 'damage', amount: 4 }], [{ do: 'discard', amount: 2 }], [{ do: 'stun', amount: 2 }], [{ do: 'moveTarget', distance: 2 }]] }]);

describe('block format v3', () => {
  it('is interpreter 3 or later', () => expect(INTERPRETER).toBeGreaterThanOrEqual(3));

  it('validates the new steps, the roll formula and the target-hand count', () => {
    expect(keys(roll)).toEqual([]);
    expect(keys(table4)).toEqual([]);
    expect(keys(at([{ do: 'drop' }, { do: 'endPhase' }, { do: 'damage', amount: { count: 'cardsInTargetHand' } }]))).toEqual([]);
    expect(keys(at([{ do: 'damage', amount: { roll: 3 as never } }]))).toContain('expr');
    expect(keys(at([{ do: 'rollTable', rows: [] }]))).toContain('between');
    expect(keys(at([{ do: 'discard', amount: 9 }]))).toContain('between');
    expect(keys({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'moveTarget', distance: 1 }] } })).toContain('stepTarget');
  });

  it('needs interpreter 3: a v2 pack using them is refused, v2 cards stay v2', () => {
    expect(needsV3(roll)).toBe(true);
    expect(needsV3(table4)).toBe(true);
    expect(needsV3(at([{ do: 'damage', amount: 2 }]))).toBe(false);
    expect(validatePack(pack(card(roll), 2)).some((i) => i.key === 'interpreter')).toBe(true);
    expect(validatePack(pack(card(roll), 3)).some((i) => i.key === 'interpreter')).toBe(false);
  });

  it('writes rules text and scores power for them', () => {
    const text = blocksText(table4).map(english).join(' ');
    expect(text).toMatch(/Roll a die/);
    expect(text).toMatch(/on a 4/);
    expect(english(blocksText(roll)[1])).toMatch(/total of 2 die rolls plus 1/);
    expect(powerScore(roll)).toBeGreaterThan(0);
  });

  it('plays: roll damage, random discard, drop, the target-hand count', () => {
    let s = cast(roll);
    expect(P(s, 'p1').life).toBeLessThan(15);
    // discard 2 at random from a hand of 3
    const c = card(at([{ do: 'discard', amount: 2 }]));
    installCustomCards([c]);
    s = table();
    for (let i = 0; i < 3; i++) give(s, 'p1', 'cantrip-zot');
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p1' } });
    passAll(s);
    expect(P(s, 'p1').hand.length).toBe(1);
    // damage equal to the target's hand
    const h = card(at([{ do: 'damage', amount: { count: 'cardsInTargetHand' } }]));
    installCustomCards([h]);
    s = table();
    for (let i = 0; i < 4; i++) give(s, 'p1', 'cantrip-zot');
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', h.id), target: { kind: 'wizard', playerId: 'p1' } });
    passAll(s);
    expect(P(s, 'p1').life).toBe(11);
  });

  it('plays: the caster moves the target, and a roll table picks its row', () => {
    const c = card(at([{ do: 'moveTarget', distance: 2 }]));
    installCustomCards([c]);
    const s = table();
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p1' } });
    passAll(s);
    act(s, 'p0', { type: 'choose', optionIds: ['E'] });
    act(s, 'p0', { type: 'choose', optionIds: ['E'] });
    expect(P(s, 'p1').pos).toEqual({ x: 5, y: 2 });
    const t = card(table4);
    installCustomCards([t]);
    const s2 = table();
    s2.dice = [3];
    act(s2, 'p0', { type: 'cast', cardId: give(s2, 'p0', t.id), target: { kind: 'wizard', playerId: 'p1' } });
    passAll(s2);
    expect(P(s2, 'p1').stun).toBe(2);
  });
});
