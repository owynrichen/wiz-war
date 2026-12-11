// Runs INSIDE a released image (ghcr.io/owynrichen/wiz-war:<tag>), mounted at /app/golden-synth.ts by
// tools/golden-synth.ts: plays seeded matches with that release's own server and engine and prints, as JSON, each
// stored record, its replay and the final state that release reached. Only uses APIs every release since 0.1.0-458
// has; the custom-pack match is skipped on releases without packs (specs/012-card-creator), and the Malefic Curses
// match (all three schools, the teleport option on) on releases without playable expansions (MC-5.2).
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import * as engine from '@wizwar/engine';
import { MatchManager } from './packages/server/src/match.ts';
import { MemoryStore } from './packages/server/src/store.ts';

const seed = process.argv[2] || 'golden-synth';

async function play(custom, expansion = false) {
  const store = new MemoryStore();
  const timers = [];
  let now = 0;
  let packs;
  if (custom) {
    const { PackStore } = await import('./packages/server/src/packs.ts');
    packs = new PackStore(null, { secret: 'golden' });
  }
  const mgr = new MatchManager({
    send: () => {},
    aiDelay: 10,
    store,
    packs,
    version: process.env.APP_VERSION,
    schedule: (fn, ms) => timers.push({ fn, at: now + ms }),
    cancel: () => {},
    now: () => now,
  });
  const g = mgr.resolveGuest(undefined, 'Golden');
  const match = mgr.create(g.id, { maxPlayers: custom ? 2 : 3, aiFill: 'tactical', reconnectSeconds: 600, ...(custom ? { schools: ['Elemental', 'Mentalism', 'Mutation'] } : {}) });
  if (custom) {
    const card = engine.cloneCard('elemental-fireball', 'u-golden00ab', 'Golden Bolt');
    card.behavior.params.damage = 3;
    const pub = packs.publish({ schema: 'wizwar-pack@1', interpreter: 1, name: 'Golden pack', description: '', look: 'Elemental', cards: [card] }, g.id, 'Golden');
    if (!pub.ok) throw new Error('pack refused');
    mgr.configure(g.id, match.id, { settings: { customCards: { code: pub.code, mode: 'replaceSchool', replaces: 'Mutation' } } });
  }
  if (expansion) {
    if (!engine.PLAYABLE_EXPANSION_SCHOOLS?.length) throw new Error('no playable expansions');
    g.protocol = 3;
    mgr.configure(g.id, match.id, { settings: { expansions: ['malefic-curses'], schools: ['Hexcraft', 'Chaos', 'Necromancy'], optionalRules: { teleportRule: true } } });
  }
  mgr.start(g.id, match.id, custom ? `${seed}-custom` : expansion ? `${seed}-mc` : seed);
  mgr.tableReady?.(g.id, match.id);
  for (let i = 0; i < 4000 && match.status === 'playing' && match.actions.length < 150; i++) {
    timers.sort((a, b) => a.at - b.at);
    const t = timers.shift();
    if (t) {
      now = t.at;
      t.fn();
    }
    if (mgr.actor(match) === 's0') {
      const legal = engine.listActions(match.state, 's0');
      if (legal.length) mgr.action(g.id, match.id, legal[i % legal.length].action);
    }
  }
  return {
    custom,
    expansion,
    rec: store.matches.get(match.id),
    replay: mgr.reportReplayFor(match.id, g.id),
    release: { actions: match.actions.length, winner: match.state?.winner ?? null, digest: createHash('sha256').update(JSON.stringify(match.state)).digest('hex') },
  };
}

const out = [await play(false)];
try {
  out.push(await play(true));
} catch (e) {
  process.stderr.write(`no custom-pack match on this release: ${e}\n`);
}
try {
  out.push(await play(false, true));
} catch (e) {
  process.stderr.write(`no expansion match on this release: ${e}\n`);
}
// the server logs to stdout, so the result goes to a file (the mounted /out)
writeFileSync(process.argv[3] || '/out/golden.json', JSON.stringify({ appVersion: process.env.APP_VERSION, matches: out }));
