import { describe, expect, it } from 'vitest';
import type { AIStyle } from '../src/index.js';
import { playAI } from './play.js';

describe('AI strength', () => {
  it('competitive beats casual more often than not', async () => {
    let comp = 0;
    let total = 0;
    for (let seed = 10; seed < 18; seed++) {
      const styles: AIStyle[] = seed % 2 ? ['competitive', 'casual'] : ['casual', 'competitive'];
      // Yield between games so the worker can answer vitest's RPC (see docs/architecture/ci.md).
      await new Promise((r) => setImmediate(r));
      const s = playAI(seed, styles);
      if (!s.winner) continue;
      total++;
      const idx = Number(s.winner.slice(1));
      if (styles[idx] === 'competitive') comp++;
    }
    expect(comp / Math.max(1, total)).toBeGreaterThan(0.5);
  }, 180_000);
});
