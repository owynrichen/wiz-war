import { describe, expect, it } from 'vitest';
import { classify, features, recordPositions, STYLES } from './styleProbe.js';

// SC-003 (wiz-war-x0f.2): the styles are told apart from their play statistics alone, at least 80% of the time.
// Every style decides on the same recorded positions; each batch of positions gives one feature vector per style, and
// a leave-one-out nearest-centroid classifier labels them.
// Minutes of CPU, so it runs in CI's slow lane (npm run test:ai-slow), not the unit shards.
describe.runIf(process.env.AI_SLOW === '1')('AI styles', () => {
  it('are distinguishable from their play statistics (>= 80% classification accuracy)', async () => {
    const positions = [];
    for (const seed of [1, 2, 3, 4]) {
      // yield so the worker can answer vitest's RPC (docs/architecture/ci.md)
      await new Promise((r) => setImmediate(r));
      positions.push(...recordPositions(seed, 3, 2));
    }
    const BATCH = 25;
    const samples: { label: string; f: number[] }[] = [];
    for (let b = 0; (b + 1) * BATCH <= positions.length; b++) {
      for (const style of STYLES) {
        await new Promise((r) => setImmediate(r));
        samples.push({ label: style, f: features(style, positions.slice(b * BATCH, (b + 1) * BATCH), b * 101) });
      }
    }
    const { accuracy } = classify(samples);
    expect(samples.length).toBeGreaterThanOrEqual(24);
    expect(accuracy).toBeGreaterThanOrEqual(0.8);
  }, 400_000);
});
