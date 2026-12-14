import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { chunkUrl, isChunkError, promptNow, reloadDidNotHelp } from '../src/appUpdate';
import { CLIENT_VERSION } from '../src/version';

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

describe('update prompt that a reload cannot clear (wiz-war-up9h)', () => {
  const note = (o: object) => JSON.stringify({ version: CLIENT_VERSION, ...o });
  it('stays quiet when the reload came back on the same build for the same reason', () => {
    expect(reloadDidNotHelp('server', undefined, null)).toBe(false);
    expect(reloadDidNotHelp('server', undefined, note({ reason: 'server' }))).toBe(true);
    expect(reloadDidNotHelp('server', undefined, JSON.stringify({ version: 'other', reason: 'server' }))).toBe(false);
    expect(reloadDidNotHelp('chunk', '/static/a.js', note({ reason: 'chunk', chunk: '/static/a.js' }))).toBe(true);
    expect(reloadDidNotHelp('chunk', '/static/b.js', note({ reason: 'chunk', chunk: '/static/a.js' }))).toBe(false);
    expect(reloadDidNotHelp('server', undefined, 'garbage')).toBe(false);
  });

  it('names the failed chunk', () => {
    expect(chunkUrl(new TypeError('Failed to fetch dynamically imported module: https://x/static/engine-abc.js'))).toBe('https://x/static/engine-abc.js');
    expect(chunkUrl(new Error('Unable to preload CSS for /static/a.css'))).toBe('/static/a.css');
    expect(chunkUrl(new Error('boom'))).toBeUndefined();
  });

  it('the service worker routes navigations to the network before its precached (old) index.html', () => {
    const sw = readFileSync(new URL('../src/sw.ts', import.meta.url), 'utf8');
    expect(sw.indexOf('new NavigationRoute(')).toBeGreaterThan(0);
    expect(sw.indexOf('new NavigationRoute(')).toBeLessThan(sw.indexOf('precacheAndRoute(self.__WB_MANIFEST'));
  });
});
