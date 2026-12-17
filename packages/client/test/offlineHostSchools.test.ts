// The in-browser host loads every expansion school's code before it takes a message (wiz-war-a06e, GH #324): a match
// with the Grimoire, the 9th edition deck or Bestial Forces' schools must start, and without that code it is refused.
import { describe, expect, it, vi } from 'vitest';

async function fresh() {
  vi.resetModules();
  const host = await import('@wizwar/host');
  const schools = await import('../src/offline/hostSchools.js');
  const core = await import('@wizwar/engine/src/core.js');
  const h = new host.MatchHost({ send: () => undefined, schedule: () => 0, cancel: () => undefined, version: 't' });
  return { host, schools, core, h };
}

describe('offline host school loading', () => {
  it('starts an expansion match once every school is loaded', async () => {
    const { schools, core, h } = await fresh();
    const g = h.resolveGuest(undefined, 'Hu');
    g.protocol = 99;
    const m = h.create(g.id, { maxPlayers: 2, aiFill: 'casual', expansions: ['classic-grimoire', 'bestial-forces'], schools: ['Grimoire', 'Draconic', 'Totem'] });
    await schools.loadHostSchools();
    for (const x of ['Grimoire', 'Draconic', 'Totem', 'Hexcraft', 'Chaos', 'Necromancy', 'Mythology']) expect(core.READY_EXPANSION_SCHOOLS.has(x)).toBe(true);
    h.start(g.id, m.id, 'seed');
    expect(m.state?.schools).toEqual(expect.arrayContaining(['Grimoire', 'Draconic']));
  });

  it('starts the 9th edition deck once loaded', async () => {
    const { schools, h } = await fresh();
    await schools.loadHostSchools();
    const g = h.resolveGuest(undefined, 'Hu');
    g.protocol = 99;
    const m = h.create(g.id, { maxPlayers: 2, aiFill: 'casual', deck: 'ninth-edition' });
    h.start(g.id, m.id, 'seed');
    expect(m.state).toBeTruthy();
  });
});
