import { describe, expect, it } from 'vitest';
import type { AIStyle } from '../src/index.js';
import { playAI } from './play.js';

describe('AI strength', () => {
  it('competitive beats casual more often than not', () => {
    let comp = 0;
    let total = 0;
    for (let seed = 10; seed < 18; seed++) {
      const styles: AIStyle[] = seed % 2 ? ['competitive', 'casual'] : ['casual', 'competitive'];
      const s = playAI(seed, styles);
      if (!s.winner) continue;
      total++;
      const idx = Number(s.winner.slice(1));
      if (styles[idx] === 'competitive') comp++;
    }
    expect(comp / Math.max(1, total)).toBeGreaterThan(0.5);
  });
});
