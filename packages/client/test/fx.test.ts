import { describe, expect, it } from 'vitest';
import { newGame, viewFor, type GameEvent } from '@wizwar/engine';
import { fxFor } from '../src/Board3D';

const view = () => {
  const s = newGame({ seed: 1, side: 'A', players: [{ id: 'p0', name: 'A' }, { id: 'p1', name: 'B' }] });
  return viewFor(s, 'p0');
};
const cast = (defId: string, target: unknown): GameEvent => ({ seq: 1, turn: 1, type: 'cast', playerId: 'p0', text: '', data: { defId, target } });

describe('3D spell effects', () => {
  let n = 0;
  const next = () => ++n;
  it('matches school-prefixed card ids to their effects', () => {
    const v = view();
    expect(fxFor(v, cast('elemental-fireball', { kind: 'wizard', playerId: 'p1' }), next)[0]).toMatchObject({ kind: 'bolt', color: '#ff6d00' });
    expect(fxFor(v, cast('elemental-lightning-bolt', { kind: 'wizard', playerId: 'p1' }), next)[0]).toMatchObject({ kind: 'lightning' });
    expect(fxFor(v, cast('elemental-fire-darts', { kind: 'wizard', playerId: 'p1' }), next)).toHaveLength(3);
    expect(fxFor(v, cast('mentalism-psychic-storm', { kind: 'none' }), next)[0]).toMatchObject({ kind: 'ring', radius: 2.5 });
  });
  it('erupts walls of earth and smashed walls at their edge; floods and fogs sweep the board', () => {
    const v = view();
    expect(fxFor(v, cast('conjuring-wall-of-earth', { kind: 'edge', key: 'h:3,4' }), next)[0]).toMatchObject({ kind: 'erupt', at: [3.5, 0.05, 4] });
    expect(fxFor(v, cast('cantrip-destroy-wall', { kind: 'edge', key: 'v:2,1' }), next)[0]).toMatchObject({ kind: 'erupt' });
    expect(fxFor(v, cast('elemental-flood', { kind: 'none' }), next)[0]).toMatchObject({ kind: 'ring', radius: 9 });
  });
  it('shows damage numbers and ignores events without effects', () => {
    const v = view();
    expect(fxFor(v, { seq: 2, turn: 1, type: 'damage', playerId: 'p1', text: '', data: { amount: 3 } }, next)[0]).toMatchObject({ kind: 'number', text: '−3' });
    expect(fxFor(v, { seq: 3, turn: 1, type: 'move', playerId: 'p1', text: '' }, next)).toEqual([]);
  });
});
