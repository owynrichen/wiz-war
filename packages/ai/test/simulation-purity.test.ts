// wiz-war-nhll.2: the AI's simulations run on scratch copies that share the board's squares with the real state; Swap
// Sectors (the Classic Grimoire card, and a custom card's swapSectors step) used to edit those squares in place, so an
// AI that only considered the card moved the sectors of the real board.
import { describe, expect, it } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import { CARD_DEFS, listActions, newGame } from '@wizwar/engine';
import { simulate } from '../src/index.js';

for (const c of grimoire) CARD_DEFS[c.id] ??= c as unknown as (typeof CARD_DEFS)[string];

describe('AI simulations leave the real state alone', () => {
  it('simulating Swap Sectors does not move the real board', () => {
    const s = newGame({ seed: 4, side: 'A', expansions: ['classic-grimoire'], players: [0, 1].map((i) => ({ id: `p${i}`, name: `P${i}` })) });
    s.turn.active = 0;
    s.turnsTaken = { p0: 2, p1: 2 };
    s.turn.phase = 'moveCast';
    s.turn.movement = 3;
    s.pending = [];
    const id = 'swap-test';
    s.cards[id] = { id, defId: 'grimoire-swap-sectors' };
    s.players[0].hand.push(id);
    const acts = listActions(s, 'p0').filter((a) => a.cardId === id);
    expect(acts.length).toBeGreaterThan(0);
    const before = JSON.stringify(s);
    for (const a of acts) {
      expect(simulate(s, 'p0', a.action)).not.toBeNull();
      expect(JSON.stringify(s)).toBe(before);
    }
  });
});
