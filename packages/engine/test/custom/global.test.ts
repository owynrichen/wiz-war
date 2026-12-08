// Global effect blocks (phase-4-plan.md PR 4.7g): a player-made Fog, Gravity or Flood-style spell, its limits, how it
// stacks with the base globals, and that ending it ends its rules.
import { describe, expect, it } from 'vitest';
import { baseSpeed, installCustomCards, listActions, validateCustomCard, type BlocksBehavior, type CustomCard } from '../../src/index.js';
import { canSee, endEffect } from '../../src/rules.js';
import { losLimit, noPickUp, traitBlocked } from '../../src/globals.js';
import { act, clearWalls, give, P, place, setup } from '../helpers.js';

let n = 0;
const global = (rules: unknown[], onCast?: unknown[], over: Partial<CustomCard> = {}): CustomCard => ({
  schema: 'wizwar-card@1',
  id: `u-glob4l${String(++n).padStart(4, '0')}`,
  name: 'Haze',
  look: { school: 'Elemental', illustration: 'Fireball' },
  type: 'neutral',
  types: ['neutral'],
  range: 'anywhere',
  ranges: ['anywhere'],
  duration: 'temporary',
  traits: ['Global'],
  energyValue: null,
  copies: 1,
  text: '',
  behavior: { kind: 'blocks', cast: { target: { kind: 'board' }, steps: [{ do: 'global', rules, ...(onCast ? { onCast } : {}) }] } } as BlocksBehavior,
  ...over,
});
const passAll = (s: ReturnType<typeof setup>) => {
  while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
};
function cast(c: CustomCard) {
  installCustomCards([c]);
  const s = setup(2);
  clearWalls(s);
  place(s, 'p0', { x: 1, y: 1 });
  place(s, 'p1', { x: 4, y: 1 });
  const id = give(s, 'p0', c.id);
  const v = listActions(s, 'p0').find((a) => a.action.type === 'cast' && a.action.cardId === id)!;
  act(s, 'p0', v.action);
  passAll(s);
  return { s, id };
}

describe('global effect blocks', () => {
  it('validate: rules, limits, temporary and Global', () => {
    expect(validateCustomCard(global([{ rule: 'losMax', squares: 2 }]))).toEqual([]);
    const keys = (c: CustomCard) => validateCustomCard(c).map((i) => i.key);
    expect(keys(global([{ rule: 'losMax', squares: 5 }]))).toContain('globalRule');
    expect(keys(global([{ rule: 'noPickUp' }, { rule: 'noPickUp' }]))).toContain('duplicateStat');
    expect(keys(global([{ rule: 'noPickUp' }, { rule: 'losMax', squares: 1 }, { rule: 'blockTrait', trait: 'Fire' }]))).toContain('between');
    expect(keys(global([{ rule: 'noPickUp' }], undefined, { duration: 'permanent' }))).toContain('globalTemporary');
    expect(keys(global([{ rule: 'noPickUp' }], undefined, { traits: [] }))).toContain('globalTrait');
  });

  it('a custom fog limits sight while it lasts; ending it (or Dispel) ends the rule', () => {
    const { s } = cast(global([{ rule: 'losMax', squares: 2 }]));
    expect(losLimit(s)).toBe(2);
    expect(canSee(s, P(s, 'p0').pos, P(s, 'p1').pos)).toBe(false);
    const e = s.effects.find((x) => x.data?.global)!;
    expect(e.target.kind).toBe('none');
    expect(e.tokens).toBeGreaterThan(0);
    endEffect(s, e.id, 'dispelled');
    expect(losLimit(s)).toBeNull();
    expect(canSee(s, P(s, 'p0').pos, P(s, 'p1').pos)).toBe(true);
  });

  it('stacks with the base globals: the tighter sight wins; one of a card at a time', () => {
    const c = global([{ rule: 'losMax', squares: 3 }]);
    const { s } = cast(c);
    expect(losLimit(s)).toBe(3);
    // the base Fog (1 square) on top
    s.cards.fog = { id: 'fog', defId: 'elemental-fog' };
    s.effects.push({ id: 'efog', cardId: 'fog', defId: 'elemental-fog', casterId: 'p1', target: { kind: 'none' }, energy: 1, tokens: 1, maintained: true, data: {} });
    expect(losLimit(s)).toBe(1);
    // a second copy of the same card can't be cast while the first is up
    const again = give(s, 'p0', c.id);
    s.turn.flags = {};
    expect(listActions(s, 'p0').some((a) => a.action.type === 'cast' && a.action.cardId === again)).toBe(false);
  });

  it('Gravity-style: no pick-ups and everyone drops everything as it starts; Flood-style: a trait blocked', () => {
    const { s } = cast(global([{ rule: 'noPickUp' }, { rule: 'blockTrait', trait: 'Fire' }], [{ do: 'dropAll' }]));
    expect(noPickUp(s)).toBe(true);
    expect(traitBlocked(s, ['Fire'])).toBe(true);
    expect(traitBlocked(s, ['Water'])).toBe(false);
    expect(s.players.every((p) => p.items.length === 0 && !p.treasure)).toBe(true);
  });

  it('a stat rule changes every wizard', () => {
    const { s } = cast(global([{ rule: 'stat', stat: 'speed', add: -1 }]));
    expect(baseSpeed(s, P(s, 'p0'))).toBe(2);
    expect(baseSpeed(s, P(s, 'p1'))).toBe(2);
  });
});
