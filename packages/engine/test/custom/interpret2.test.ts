// The interpreter for format v2 (phase-4-plan.md PR 4.7): items with modifiers and uses, area targets, statuses with
// tokens, damage over time.
import { describe, expect, it } from 'vitest';
import { baseSpeed, handLimit, installCustomCards, listActions, type BlocksBehavior, type CustomCard } from '../../src/index.js';
import { hasStatus } from '../../src/statuses.js';
import { act, clearWalls, give, P, place, setup } from '../helpers.js';
import { startTurn } from '../../src/engine.js';

let n = 0;
const card = (behavior: BlocksBehavior, over: Partial<CustomCard> = {}): CustomCard => ({
  schema: 'wizwar-card@1',
  id: `u-interp2${String(++n).padStart(3, '0')}`,
  name: 'T',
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
const passAll = (s: ReturnType<typeof setup>) => {
  while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
};
function table(players = 3) {
  const s = setup(players);
  clearWalls(s);
  place(s, 'p0', { x: 1, y: 2 });
  place(s, 'p1', { x: 3, y: 2 });
  if (players > 2) place(s, 'p2', { x: 1, y: 4 });
  return s;
}

describe('v2 interpreter', () => {
  it('an item: its modifiers while carried, its uses as actions', () => {
    const c = card(
      {
        kind: 'blocks',
        item: {
          modifiers: [
            { stat: 'speed', add: 1 },
            { stat: 'handLimit', add: -2 },
          ],
          uses: [{ target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'damage', amount: 2, physical: true }] }],
        },
      },
      { type: 'item', types: ['item'], range: 'los', ranges: ['los'], duration: 'permanent' },
    );
    installCustomCards([c]);
    const s = table(2);
    const before = { speed: baseSpeed(s, P(s, 'p0')), hand: handLimit(s, P(s, 'p0')) };
    const id = give(s, 'p0', c.id);
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'none' } });
    passAll(s);
    expect(P(s, 'p0').items).toContain(id);
    expect(baseSpeed(s, P(s, 'p0'))).toBe(before.speed + 1);
    expect(handLimit(s, P(s, 'p0'))).toBe(before.hand - 2);
    const use = listActions(s, 'p0').find((a) => a.action.type === 'useItem' && a.action.cardId === id);
    expect(use).toBeDefined();
    act(s, 'p0', use!.action);
    passAll(s);
    expect(P(s, 'p1').life).toBe(13);
  });

  it('an area: every wizard in line of sight, one cast; Full Shield may not answer it', () => {
    const c = card({ kind: 'blocks', cast: { target: { kind: 'area', shape: 'losWizards' }, steps: [{ do: 'damage', amount: 2 }] } });
    installCustomCards([c]);
    const s = table(3);
    const id = give(s, 'p0', c.id);
    // p1 holds a Shield (may answer an area attack) and a Full Shield (may not)
    const shield = give(s, 'p1', 'conjuring-shield');
    const full = give(s, 'p1', 'thaumaturgy-full-shield');
    const v = listActions(s, 'p0').filter((a) => a.action.type === 'cast' && a.action.cardId === id);
    expect(v).toHaveLength(1);
    act(s, 'p0', v[0].action);
    const f = s.stack.find((x) => x.cardId === id)!;
    expect(f.mods.area).toBe(true);
    expect(new Set(f.mods.targets)).toEqual(new Set(['p1', 'p2']));
    const answers = listActions(s, 'p1')
      .filter((a) => a.action.type === 'respond' && a.action.cardId)
      .map((a) => (a.action as { cardId: string }).cardId);
    expect(answers).toContain(shield);
    expect(answers).not.toContain(full);
    passAll(s);
    expect([P(s, 'p0').life, P(s, 'p1').life, P(s, 'p2').life]).toEqual([15, 13, 13]);
  });

  it('a status with tokens: extra attack, gone after its turns', () => {
    const c = card(
      { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'status', status: 'extraAttack', tokens: 1 }] } },
      { type: 'neutral', types: ['neutral'], range: 'caster', ranges: ['caster'] },
    );
    installCustomCards([c]);
    const s = table(2);
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p0' } });
    passAll(s);
    expect(hasStatus(s, 'p0', 'extraAttack')).toBe(true);
    s.turn.active = 0;
    startTurn(s);
    expect(hasStatus(s, 'p0', 'extraAttack')).toBe(false);
  });

  it('damage over time: at the start of each of the caster turns, for its tokens', () => {
    const c = card({ kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'dot', amount: 2, tokens: 2 }] } });
    installCustomCards([c]);
    const s = table(2);
    act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', c.id), target: { kind: 'wizard', playerId: 'p1' } });
    passAll(s);
    expect(P(s, 'p1').life).toBe(15);
    for (const want of [13, 11, 11]) {
      s.turn.active = 0;
      s.pending = [];
      startTurn(s);
      expect(P(s, 'p1').life).toBe(want);
    }
  });
});
