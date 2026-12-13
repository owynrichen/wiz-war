import { describe, expect, it } from 'vitest';
import { isChunkError, promptNow } from '../src/appUpdate';

describe('stale tab after a deploy (wiz-war-ew3u)', () => {
  it('recognises chunk-load failures from each browser', () => {
    expect(isChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/static/engine-abc.js'))).toBe(true);
    expect(isChunkError(new TypeError('error loading dynamically imported module'))).toBe(true);
    expect(isChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkError(new Error('Unable to preload CSS for /static/a.css'))).toBe(true);
    expect(isChunkError(new Error('boom'))).toBe(false);
    expect(isChunkError(undefined)).toBe(false);
  });

  it('never interrupts a player who is being waited on, except for a lost chunk', () => {
    expect(promptNow(null, { inGame: false, myMove: false })).toBe(false);
    expect(promptNow('server', { inGame: false, myMove: false })).toBe(true);
    expect(promptNow('server', { inGame: true, myMove: true })).toBe(false);
    expect(promptNow('server', { inGame: true, myMove: false })).toBe(true);
    expect(promptNow('chunk', { inGame: true, myMove: true })).toBe(true);
  });
});
