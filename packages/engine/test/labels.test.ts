import { describe, expect, it } from 'vitest';
import { newGame } from '../src/index.js';
import { targetLabel } from '../src/targeting.js';
import { english } from '../src/msg.js';

describe('target labels', () => {
  it('names sectors by their owner colour (wiz-war-3e3.9)', () => {
    const s = newGame({
      seed: 3,
      side: 'A',
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    });
    const owner = s.players.find((p) => p.id === s.board.sectors[0].ownerId)!;
    expect(english(targetLabel(s, { kind: 'sector', index: 0 }))).toBe(`the ${owner.color} sector`);
    expect(english(targetLabel(s, { kind: 'sector', index: 99 }))).toBe('a sector');
  });
});
