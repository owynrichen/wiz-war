// The AI under the 9th edition options (specs/018, wiz-war-420k).
import { applyActionMut, CARD_DEFS } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { act, clearWalls, give, P, place, setup } from '../../engine/test/helpers.js';
import { chooseAction } from '../src/index.js';

describe('AI with the 9th edition options', () => {
  it('reattackAfterCounter: attacks again after its attack is fully countered', () => {
    const s = setup();
    s.options = { reattackAfterCounter: true };
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 6, y: 2 });
    P(s, 'p1').life = 5;
    give(s, 'p0', 'elemental-fireball');
    give(s, 'p0', 'elemental-fireball');
    const fs = give(s, 'p1', 'cantrip-full-shield');
    const first = chooseAction(s, 'p0', { style: 'tactical', seed: 1 })!;
    expect(first).toMatchObject({ type: 'cast' });
    applyActionMut(s, { playerId: 'p0', action: first });
    act(s, 'p1', { type: 'respond', cardId: fs, target: { kind: 'spell', frameId: (s.pending[0] as { frameId: string }).frameId } });
    while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond' });
    expect(s.turn.attacks).toBe(0);
    const second = chooseAction(s, 'p0', { style: 'tactical', seed: 1 })!;
    expect(second).toMatchObject({ type: 'cast', target: { kind: 'wizard', playerId: 'p1' } });
  });

  it('refillHand: discards its junk before refilling', () => {
    const s = setup();
    s.options = { refillHand: true };
    const low = Object.values(CARD_DEFS).find((d) => d.type === 'neutral' && (d.energyValue ?? 0) <= 1 && !d.custom)!;
    const junk = give(s, 'p0', low.id);
    give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'endMoveCast' });
    const a = chooseAction(s, 'p0', { style: 'tactical', seed: 1 })!;
    expect(a).toMatchObject({ type: 'discard' });
    expect((a as { cardIds: string[] }).cardIds).toContain(junk);
  });
});
