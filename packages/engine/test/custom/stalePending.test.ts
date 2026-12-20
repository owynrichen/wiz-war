// wiz-war-nhll.2 (WS2 card creator fuzzing, seed 1012): a spell that takes cards from the hand after the discard-to-limit
// decision was queued left the decision asking for more cards than the player had: nobody could answer it (stuck match).
import { describe, expect, it } from 'vitest';
import { applyActionMut, installCustomCards, listActions, type CustomCard } from '../../src/index.js';
import { act, give, setup } from '../helpers.js';

const card = (steps: unknown[]): CustomCard => ({
  schema: 'wizwar-card@1',
  id: 'u-stale0pend',
  name: 'Gorge and purge',
  look: { school: 'Mentalism', illustration: 'Meditate' },
  type: 'neutral',
  types: ['neutral'],
  range: 'caster',
  ranges: ['caster'],
  duration: 'instant',
  traits: [],
  energyValue: null,
  copies: 1,
  text: '',
  behavior: { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'caster', self: true }, steps: steps as never } },
});

describe('discard-to-limit decisions stay answerable', () => {
  it('a queued discard never asks for more cards than the hand holds', () => {
    const s = setup(2);
    installCustomCards([
      card([
        { do: 'draw', amount: 6, who: 'caster' },
        { do: 'draw', amount: 6, who: 'caster' },
        { do: 'discard', amount: 6 },
        { do: 'discard', amount: 6 },
      ]),
    ]);
    const id = give(s, 'p0', 'u-stale0pend');
    const energy = give(s, 'p0', 'elemental-energy-5');
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'wizard', playerId: 'p0' }, energyCardIds: [energy] } as never);
    const pd = s.pending[0];
    expect(pd?.kind).toBe('discardToLimit');
    const hand = s.players[0].hand.length;
    if (pd?.kind === 'discardToLimit') expect(pd.count).toBeLessThanOrEqual(hand);
    const acts = listActions(s, 'p0');
    expect(acts.length).toBeGreaterThan(0);
    for (const a of acts) expect(() => applyActionMut(structuredClone(s), { playerId: 'p0', action: a.action })).not.toThrow();
  });
});
