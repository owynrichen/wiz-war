import { expect } from 'vitest';

// The client's cards' text and engine messages load after the first screen (packages/client/src/engineText.ts,
// wiz-war-pjh.5); client unit tests start with them in, as every screen that shows them waits for them.
const file = expect.getState().testPath ?? '';
if (/packages[\\/]client[\\/]/.test(file) && !/engineTextLazy\.test\.ts$/.test(file)) await import('../packages/client/src/engineText');
