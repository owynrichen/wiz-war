import { describe, expect, it } from 'vitest';
import { CARD_THICK, pileHeight, pilePlacement } from '../src/pileLayout';

describe('table piles', () => {
  it('grows with the card count, empty is flat, and caps', () => {
    expect(pileHeight(0)).toBe(0);
    expect(pileHeight(-3)).toBe(0);
    expect(pileHeight(10)).toBeCloseTo(10 * CARD_THICK);
    expect(pileHeight(1000)).toBe(pileHeight(120));
  });

  it('sits off the board at the corner farthest from the homes, clear of the play areas', () => {
    const board = { width: 10, height: 10 };
    const { deck, discard } = pilePlacement(board, [
      { x: 0, y: 0 },
      { x: 9, y: 9 },
      { x: 9, y: 0 },
    ]);
    // free corner is south-west
    expect(deck[0]).toBeLessThan(-0.75 - 0.31);
    expect(deck[2]).toBeGreaterThan(10 + 0.75 + 0.48);
    expect(discard[2]).toBe(deck[2]);
    expect(Math.abs(discard[0] - deck[0])).toBeGreaterThan(0.93);
  });
});
