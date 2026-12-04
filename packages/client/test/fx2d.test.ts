import { describe, expect, it } from 'vitest';
import { newGame, viewFor, type GameEvent, type Target } from '@wizwar/engine';
import { fx2dFor } from '../src/Fx2D';
import { targetSquare } from '../src/Board';

describe('2D projectile effects (wiz-war-txh.2)', () => {
  const v = viewFor(
    newGame({
      seed: 1,
      side: 'A',
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    }),
    'p0',
  );
  const cast = (defId: string, target: Target): GameEvent => ({ seq: 1, turn: 1, type: 'cast', playerId: 'p0', text: '', data: { defId, target } });
  const ts = (t: Target) => targetSquare(v, t);
  it('streaks projectiles from the caster to the target', () => {
    const p1 = v.players.find((p) => p.id === 'p1')!.pos;
    for (const [card, effect] of [
      ['elemental-fireball', 'fireball'],
      ['elemental-waterbolt', 'waterbolt'],
      ['elemental-lightning-bolt', 'lightning-bolt'],
      ['cantrip-zot', 'zot'],
      ['alchemy-acid-bath', 'acid-bath'],
    ])
      expect(fx2dFor(v, cast(card, { kind: 'wizard', playerId: 'p1' }), ts)).toEqual([effect, v.players[0].pos, p1]);
  });
  it('ignores other spells and events', () => {
    expect(fx2dFor(v, cast('conjuring-wall-of-earth', { kind: 'edge', key: 'h:3,4' }), ts)).toBeNull();
    expect(fx2dFor(v, { seq: 2, turn: 1, type: 'move', playerId: 'p0', text: '' }, ts)).toBeNull();
  });
});
