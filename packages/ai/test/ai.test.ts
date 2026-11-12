import { describe, expect, it } from 'vitest';
import type { AIStyle } from '../src/index.js';
import { playAI } from './play.js';

describe('AI', () => {
  it('AI-vs-AI games finish with a winner', () => {
    let wins = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const n = 2 + (seed % 3);
      const styles = (['tactical', 'competitive', 'casual', 'tactical'] as AIStyle[]).slice(0, n);
      const s = playAI(seed, styles);
      if (s.winner) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  });
});
