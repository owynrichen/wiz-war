// Per-school loading (wiz-war-pjh.5): the client loads only the expansion schools a match, replay or pack uses, in
// whatever order they arrive. Each fixture must replay to the server's digest with exactly its own schools loaded, and
// the deck and hook order must not depend on the load order.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ReplayRecord } from '@wizwar/engine/src/core.js';

const dir = join(__dirname, '..', '..', 'server', 'test', 'fixtures', 'stored');
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');

const FIXTURES = [
  ['replay-mc-midgame.json', 'expected-expansions.json', 'midgame'],
  ['replay-mc-teleport.json', 'expected-expansions.json', 'teleport'],
  ['replay-bf-midgame.json', 'expected-bestial.json', 'midgame'],
  ['replay-bf-totem.json', 'expected-bestial-2.json', 'totem'],
] as const;

/** A fresh client module graph: the engine core and the client's loader, no expansion school yet. */
async function fresh() {
  vi.resetModules();
  const core = await import('@wizwar/engine/src/core.js');
  const exp = await import('../src/expansions.js');
  return { core, exp };
}

describe('expansion schools loaded one by one', () => {
  for (const [f, file, key] of FIXTURES) {
    it(`replays ${f} with only its own schools loaded`, async () => {
      const { core, exp } = await fresh();
      const rec = read(f) as ReplayRecord;
      const schools = core.matchSchools(rec.config);
      const extra = schools.filter((x) => core.PLAYABLE_EXPANSION_SCHOOLS.includes(x));
      expect(extra.length).toBeGreaterThan(0);
      // without them the engine refuses to build the match
      expect(() => core.replayMatch(rec)).toThrow(/expansion code not loaded/);
      // in reverse order: the deck and the hooks follow the schools' fixed order, not the load order
      for (const x of [...extra].reverse()) await exp.ensureSchools([x]);
      expect([...core.READY_EXPANSION_SCHOOLS].sort()).toEqual([...extra].sort());
      const r = core.replayMatch(rec);
      expect(r.error).toBeNull();
      expect(r.applied).toBe(read(file)[key].actions);
      expect(digest(core.withoutDieEvents(r.state))).toBe(read(file)[key].digest);
    });
  }

  it('keeps expansion cards and hooks in the schools’ fixed order whatever the load order', async () => {
    const { core, exp } = await fresh();
    const hooks = await import('@wizwar/engine/src/hooks.js');
    for (const x of ['Draconic', 'Grimoire', 'Chaos', 'Totem', 'Hexcraft', 'Mythology', 'Necromancy']) await exp.ensureSchools([x]);
    const order = [...new Set(core.EXPANSION_CARDS.map((c) => c.school))];
    expect(order).toEqual([...core.PLAYABLE_EXPANSION_SCHOOLS]);
    const reversed = { turnStart: hooks.TURN_START.slice(), beforeHit: hooks.BEFORE_HIT.slice() };
    const { core: core2, exp: exp2 } = await fresh();
    const hooks2 = await import('@wizwar/engine/src/hooks.js');
    await exp2.ensureExpansions();
    expect(core2.EXPANSION_CARDS.map((c) => c.id)).toEqual(core.EXPANSION_CARDS.map((c) => c.id));
    expect(hooks2.TURN_START.map(String)).toEqual(reversed.turnStart.map(String));
    expect(hooks2.BEFORE_HIT.map(String)).toEqual(reversed.beforeHit.map(String));
  });

  it('loads only Hexcraft for a pack with expansion steps', async () => {
    const { core, exp } = await fresh();
    const pack = { cards: [{ behavior: { kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createHex', hex: 'hex-of-pain' }] } } }] } as never;
    expect(core.packUsesSchools(pack)).toEqual(['Hexcraft']);
    await exp.ensureSchools(core.packUsesSchools(pack));
    expect([...core.READY_EXPANSION_SCHOOLS]).toEqual(['Hexcraft']);
    expect(exp.schoolsLoaded(['Hexcraft', 'Alchemy'])).toBe(true);
    expect(exp.expansionsLoaded(['malefic-curses'])).toBe(false);
  });
});
