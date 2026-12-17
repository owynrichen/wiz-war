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

describe('a school chunk that fails to load', () => {
  it('names the school, retries once on a network error, logs it, and can be retried', async () => {
    const { schools } = await fresh();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let calls = 0;
    const real = schools.HOST_SCHOOL_LOADERS.Draconic;
    schools.HOST_SCHOOL_LOADERS.Draconic = () => {
      calls++;
      return Promise.reject(new TypeError('Importing a module script failed.'));
    };
    await expect(schools.loadHostSchools()).rejects.toThrow(/school code failed to load: Draconic .*Importing a module script failed/);
    expect(calls).toBe(2);
    expect(log.mock.calls[0][0]).toMatch(/Draconic/);
    schools.HOST_SCHOOL_LOADERS.Draconic = real;
    await schools.loadHostSchools();
    log.mockRestore();
  });

  it('does not retry a non-network error', async () => {
    const { schools } = await fresh();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let calls = 0;
    schools.HOST_SCHOOL_LOADERS.Grimoire = () => {
      calls++;
      return Promise.reject(new RangeError('boom'));
    };
    await expect(schools.loadHostSchools()).rejects.toThrow(/Grimoire/);
    expect(calls).toBe(1);
  });
});
