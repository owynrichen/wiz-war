// Expansion replays on the client's path (MC-5.2, wiz-war-pjh.5): the client bundles the engine core and loads the
// expansion code on demand, so the Malefic Curses fixtures must replay to the same digests the server reaches.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { replayMatch, withoutDieEvents, type ReplayRecord } from '@wizwar/engine/src/core.js';
import { ensureExpansions, expansionsLoaded } from '../src/expansions.js';

const dir = join(__dirname, '..', '..', 'server', 'test', 'fixtures', 'stored');
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const expected = read('expected-expansions.json');
const digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');

describe('expansion replays with the code loaded on demand', () => {
  it('replays the Malefic Curses fixtures identically once the expansion code is in', async () => {
    expect(expansionsLoaded()).toBe(false);
    await ensureExpansions();
    expect(expansionsLoaded()).toBe(true);
    for (const [f, key] of [
      ['replay-mc-midgame.json', 'midgame'],
      ['replay-mc-teleport.json', 'teleport'],
    ] as const) {
      const r = replayMatch(read(f) as ReplayRecord);
      expect(r.error).toBeNull();
      expect(r.applied).toBe(expected[key].actions);
      expect(digest(withoutDieEvents(r.state))).toBe(expected[key].digest);
    }
  });

  it('replays the Bestial Forces fixtures (Mythology; Totem and Draconic) identically with its own chunks loaded', async () => {
    await ensureExpansions(['bestial-forces']);
    for (const [f, file, key] of [
      ['replay-bf-midgame.json', 'expected-bestial.json', 'midgame'],
      ['replay-bf-totem.json', 'expected-bestial-2.json', 'totem'],
    ] as const) {
      const r = replayMatch(read(f) as ReplayRecord);
      expect(r.error).toBeNull();
      expect(r.applied).toBe(read(file)[key].actions);
      expect(digest(withoutDieEvents(r.state))).toBe(read(file)[key].digest);
    }
  });
});
