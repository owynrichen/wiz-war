// Regenerates the cross-version restore fixtures (docs/architecture/change-safety.md, G6). Run it ONLY when the
// rules change on purpose (and bump RULES_VERSION): the fixtures pin how today's saved matches and replays restore.
// Older fixtures are never regenerated; a new format adds new files next to them.
//   npx tsx packages/server/test/fixtures/stored/generate.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyActionMut, cloneCard, listActions, newGame, RULES_VERSION, type Action, type MatchConfig, type ReplayRecord } from '@wizwar/engine';
import { MatchManager } from '../../../src/match.js';
import { MemoryStore } from '../../../src/store.js';
import { PackStore } from '../../../src/packs.js';
import { stateDigest } from './digest.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = (name: string, data: unknown) => writeFileSync(join(here, name), JSON.stringify(data, null, 1) + '\n');

/** A real server match: a human host who takes the first legal action, two tactical AIs. */
function serverMatch() {
  const store = new MemoryStore();
  const timers: { fn: () => void; at: number }[] = [];
  let now = 0;
  const mgr = new MatchManager({ send: () => {}, aiDelay: 10, store, version: 'fixture-app', schedule: (fn, ms) => timers.push({ fn, at: now + ms }), cancel: () => {} });
  const g = mgr.resolveGuest(undefined, 'Fixture');
  const match = mgr.create(g.id, { maxPlayers: 3, aiFill: 'tactical', reconnectSeconds: 600 });
  mgr.start(g.id, match.id, 'fixture-seed');
  mgr.tableReady(g.id, match.id);
  for (let i = 0; i < 2000 && match.status === 'playing' && match.actions.length < 120; i++) {
    timers.sort((a, b) => a.at - b.at);
    const t = timers.shift();
    if (t) {
      now = t.at;
      t.fn();
    }
    if (mgr.actor(match) === 's0') {
      const legal = listActions(match.state!, 's0');
      if (legal.length) mgr.action(g.id, match.id, legal[i % legal.length].action);
    }
  }
  return { rec: store.matches.get(match.id)!, replay: mgr.reportReplayFor(match.id, g.id)! };
}

/** A server match hosted with a published custom pack (specs/012-card-creator phase 3): the stored record carries the
 * pack with its card ids scoped to the match. */
function serverCustomMatch() {
  const store = new MemoryStore();
  const packs = new PackStore(null, { secret: 'fixture' });
  const card = cloneCard('elemental-fireball', 'u-fixture3ab', 'Fixture Bolt');
  (card.behavior as { params: Record<string, number> }).params.damage = 3;
  const pub = packs.publish({ schema: 'wizwar-pack@1', interpreter: 1, name: 'Fixture pack', description: '', look: 'Elemental', cards: [card] }, 'fixture-guest', 'Fixture');
  if (!pub.ok) throw new Error('fixture pack refused');
  const timers: { fn: () => void; at: number }[] = [];
  let now = 0;
  const mgr = new MatchManager({ send: () => {}, aiDelay: 10, store, packs, version: 'fixture-app', schedule: (fn, ms) => timers.push({ fn, at: now + ms }), cancel: () => {}, now: () => now });
  const g = mgr.resolveGuest(undefined, 'Fixture');
  const match = mgr.create(g.id, { maxPlayers: 2, aiFill: 'tactical', reconnectSeconds: 600, schools: ['Elemental', 'Mentalism', 'Mutation'] });
  mgr.configure(g.id, match.id, { settings: { customCards: { code: pub.code, mode: 'replaceSchool', replaces: 'Mutation' } } });
  mgr.start(g.id, match.id, 'fixture-custom-match');
  mgr.tableReady(g.id, match.id);
  for (let i = 0; i < 2000 && match.status === 'playing' && match.actions.length < 80; i++) {
    timers.sort((a, b) => a.at - b.at);
    const t = timers.shift();
    if (t) {
      now = t.at;
      t.fn();
    }
    if (mgr.actor(match) === 's0') {
      const legal = listActions(match.state!, 's0');
      if (legal.length) mgr.action(g.id, match.id, legal[i % legal.length].action);
    }
  }
  return { rec: store.matches.get(match.id)!, replay: mgr.reportReplayFor(match.id, g.id)! };
}

function customReplay(): ReplayRecord {
  const card = cloneCard('elemental-fireball', 'u-fixture3ab', 'Fixture Bolt');
  (card.behavior as { params: Record<string, number> }).params.damage = 3;
  const config: MatchConfig = {
    seed: 'fixture-custom',
    side: 'A',
    schools: ['Elemental', 'Mentalism', 'Mutation'],
    players: [
      { id: 's0', name: 'A' },
      { id: 's1', name: 'B' },
    ],
    customCards: { pack: { schema: 'wizwar-pack@1', interpreter: 1, name: 'Fixture pack', description: '', look: 'Elemental', cards: [card] }, mode: 'replaceSchool', replaces: 'Mutation' },
  };
  const s = newGame(config);
  const actions: { playerId: string; action: Action }[] = [];
  for (let i = 0; i < 150 && !s.winner; i++) {
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const legal = listActions(s, pid);
    if (!legal.length) break;
    const a = { playerId: pid, action: legal[(i * 7) % legal.length].action };
    actions.push(a);
    applyActionMut(s, a);
  }
  const seats = config.players.map((p) => ({ playerId: p.id, name: p.name, kind: 'human' as const }));
  return {
    format: 'wizwar-replay',
    version: 1,
    id: 'fixture-custom',
    name: 'Custom pack',
    serverVersion: 'fixture-app',
    rulesVersion: RULES_VERSION,
    createdAt: 0,
    config,
    seats,
    actions,
    winner: s.winner ?? null,
  };
}

const { rec, replay } = serverMatch();
const { version: _v, appVersion: _a, rulesVersion: _r, ...v1body } = rec;
const custom = customReplay();
const customMatch = serverCustomMatch();
// store format v1 (before appVersion/rulesVersion) and v2, a replay from before rulesVersion, and a custom-pack replay
out('match-v1.json', { version: 1, ...v1body });
out('match-v2.json', rec);
const { rulesVersion: _rr, ...replayV1 } = replay;
out('replay-v1.json', replayV1);
out('replay-custom.json', custom);
out('match-custom.json', customMatch.rec);
out('expected.json', {
  rulesVersion: RULES_VERSION,
  match: { actions: rec.actions.length, digest: stateDigest(replay.config, rec.actions) },
  replay: { actions: replay.actions.length, digest: stateDigest(replay.config, replay.actions) },
  custom: { actions: custom.actions.length, digest: stateDigest(custom.config, custom.actions) },
  customMatch: { actions: customMatch.rec.actions.length, digest: stateDigest(customMatch.replay.config, customMatch.rec.actions) },
});
