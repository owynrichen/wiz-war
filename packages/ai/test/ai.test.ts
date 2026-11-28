import { describe, expect, it } from 'vitest';
import type { AIStyle } from '../src/index.js';
import { playAI } from './play.js';

describe('AI', () => {
  // one test per game (2-6 s each alone), so they run in parallel and none can eat another's time budget when the
  // whole suite is busy (wiz-war-muk)
  for (let seed = 1; seed <= 6; seed++) {
    const n = 2 + (seed % 3);
    const styles = (['tactical', 'competitive', 'casual', 'tactical'] as AIStyle[]).slice(0, n);
    it(`AI-vs-AI game ${seed} (${n} players: ${styles.join(', ')}) finishes with a winner`, () => {
      expect(playAI(seed, styles).winner).toBeTruthy();
    });
  }
});
