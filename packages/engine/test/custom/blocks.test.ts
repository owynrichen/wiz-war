import { describe, expect, it } from 'vitest';
import {
  CARD_DEFS,
  blocksText,
  english,
  installCustomCards,
  POWER_BAND,
  powerScore,
  powerWarning,
  REFERENCE_BLOCKS,
  validateCustomCard,
  validateBlocks,
  type BlocksBehavior,
  type CustomCard,
} from '../../src/index.js';
import { effectsOn } from '../../src/rules.js';
import { act, clearWalls, give, P, place, setup } from '../helpers.js';

const card = (id: string, behavior: BlocksBehavior, over: Partial<CustomCard> = {}): CustomCard => ({
  schema: 'wizwar-card@1',
  id,
  name: 'Test',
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
const atWizard = (steps: BlocksBehavior['cast'] extends infer A ? (A extends { steps: infer S } ? S : never) : never): BlocksBehavior => ({
  kind: 'blocks',
  cast: { target: { kind: 'wizard', range: 'los' }, steps },
});

function cast(c: CustomCard, target = { kind: 'wizard' as const, playerId: 'p1' }) {
  installCustomCards([c]);
  const s = setup();
  clearWalls(s);
  place(s, 'p0', { x: 1, y: 2 });
  place(s, 'p1', { x: 3, y: 2 });
  const id = give(s, 'p0', c.id);
  act(s, 'p0', { type: 'cast', cardId: id, target });
  while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
  return s;
}

describe('building blocks: validation', () => {
  it('every reference card is valid with its base card fields', () => {
    for (const [id, b] of Object.entries(REFERENCE_BLOCKS)) expect(validateBlocks(b, CARD_DEFS[id].type), id).toEqual([]);
  });
  it('refuses steps that do not fit the target, deep ifs, too many steps and big numbers', () => {
    const keys = (b: BlocksBehavior, type: 'attack' | 'counter' = 'attack') => validateBlocks(b, type).map((i) => i.key);
    expect(keys({ kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'damage', amount: 3 }] } })).toContain('stepTarget');
    expect(keys(atWizard([{ do: 'damage', amount: 40 }]))).toContain('between');
    expect(keys(atWizard(Array.from({ length: 9 }, () => ({ do: 'damage' as const, amount: 1 }))))).toContain('steps');
    const deep = atWizard([{ do: 'if', cond: { rollAtLeast: 4 }, then: [{ do: 'if', cond: { rollAtLeast: 4 }, then: [{ do: 'if', cond: { rollAtLeast: 4 }, then: [{ do: 'stun', amount: 1 }] }] }] }]);
    expect(keys(deep)).toContain('depth');
    expect(keys(atWizard([{ do: 'cancelFrame' }]))).toContain('stepTarget');
    expect(keys({ kind: 'blocks', cast: { target: { kind: 'frame', of: 'any' }, steps: [{ do: 'cancelFrame' }] } }, 'counter')).toContain('counterNeeded');
    expect(validateCustomCard(card('u-badrange00', atWizard([{ do: 'damage', amount: 2 }]), { range: 'adjacent', ranges: ['adjacent'] })).map((i) => i.key)).toContain('rangeMatchesTarget');
  });
});

describe('building blocks: the interpreter', () => {
  it('damage with a formula, then stun only if damaged', () => {
    const s = cast(
      card(
        'u-blockdmg01',
        atWizard([
          { do: 'damage', amount: { energy: true, add: 3 } },
          { do: 'stun', amount: 2, onlyIfDamaged: true },
        ]),
      ),
    );
    expect(P(s, 'p1').life).toBe(11); // a cast spends 1 energy at least: 1 + 3
    expect(P(s, 'p1').stun).toBe(2);
  });
  it('heal, push and a status the rules know', () => {
    const s = cast(
      card(
        'u-blockpsh01',
        atWizard([
          { do: 'push', distance: 2 },
          { do: 'heal', amount: 2, who: 'caster' },
        ]),
      ),
    );
    expect(P(s, 'p1').pos.x).toBe(5);
    const st = cast(
      card(
        'u-blockstr01',
        { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'status', status: 'strength' }] } },
        { type: 'neutral', types: ['neutral'], range: 'caster', ranges: ['caster'], duration: 'temporary' },
      ),
      { kind: 'wizard', playerId: 'p0' } as never,
    );
    expect(effectsOn(st, 'p0', 'strength')).toHaveLength(1);
  });
  it('if/else on a die roll is deterministic', () => {
    const c = card('u-blockif001', atWizard([{ do: 'if', cond: { rollAtLeast: 4 }, then: [{ do: 'damage', amount: 6 }], else: [{ do: 'damage', amount: 1 }] }]));
    const lives = [1, 2, 3].map(() => P(cast(c), 'p1').life);
    expect(new Set(lives).size).toBe(1);
    expect([9, 14]).toContain(lives[0]);
  });
});

describe('building blocks: text and power', () => {
  it('writes the rules in words', () => {
    const t = blocksText(REFERENCE_BLOCKS['conjuring-ka-bong']).map(english).join(' ');
    expect(t).toBe('Target a wizard, creature or object next to you. Deal 4 physical damage to the target. If the target took damage, it is stunned for 1 turn.');
    expect(
      blocksText(atWizard([{ do: 'damage', amount: { energy: true, mul: 2, add: -1 }, element: 'fire' }]))
        .map(english)
        .join(' '),
    ).toBe('Target another wizard in line of sight. Deal twice the energy spent minus 1 magical fire damage to the target.');
  });
  it('base cards sit inside the band; a monster card warns', () => {
    for (const b of Object.values(REFERENCE_BLOCKS)) expect(powerWarning(b)).toBeNull();
    expect(POWER_BAND.high).toBeGreaterThan(POWER_BAND.low);
    const monster = atWizard([
      { do: 'damage', amount: 12 },
      { do: 'stun', amount: 6 },
    ]);
    expect(powerWarning(monster)?.level).toBe('strong');
    expect(powerScore(monster)).toBeGreaterThan(POWER_BAND.high);
  });
});
