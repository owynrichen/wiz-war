// Regenerates the Malefic Curses restore fixtures (MC-5.2, docs/architecture/change-safety.md): a stored match stopped
// mid-game with a live hex, Prismatic Mist, a Boneyard and a Skull Servant in play and random and flash energy in hand;
// a replay with the teleport option on; and a Custom Spellbook draft match (Black Cantrip) with the expansion on.
// Run it ONLY when the rules change on purpose (and bump RULES_VERSION).
//   npx tsx packages/server/test/fixtures/stored/generate-expansions.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyActionMut, newGame, RULES_VERSION, type Action, type GameState, type MatchConfig, type ReplayRecord } from '@wizwar/engine';
import { chooseAction } from '@wizwar/ai';
import { MatchManager, type MatchSettings } from '../../../src/match.js';
import { MemoryStore } from '../../../src/store.js';
import { midGameFeatures, stateDigest } from './digest.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = (name: string, data: unknown) => writeFileSync(join(here, name), JSON.stringify(data, null, 1) + '\n');

/** A server match with every seat played by the AI (the host's seat through `action`, as a human would). */
function serverMatch(seed: string, players: number, settings: Partial<MatchSettings>, stop: (s: GameState, n: number) => boolean) {
  const store = new MemoryStore();
  const timers: { fn: () => void; at: number }[] = [];
  let now = 0;
  const mgr = new MatchManager({ send: () => {}, aiDelay: 10, store, version: 'fixture-app', schedule: (fn, ms) => timers.push({ fn, at: now + ms }), cancel: () => {}, now: () => now });
  const g = mgr.resolveGuest(undefined, 'Fixture');
  g.protocol = 3;
  const match = mgr.create(g.id, { maxPlayers: players, aiFill: 'casual', reconnectSeconds: 600 });
  mgr.configure(g.id, match.id, { settings });
  mgr.start(g.id, match.id, seed);
  mgr.tableReady(g.id, match.id);
  for (let i = 0; i < 6000 && match.status === 'playing' && !stop(match.state!, match.actions.length); i++) {
    timers.sort((a, b) => a.at - b.at);
    const t = timers.shift();
    if (t) {
      now = t.at;
      t.fn();
    }
    if (mgr.actor(match) === 's0') {
      const a = chooseAction(match.state!, 's0', { style: 'casual', seed: i });
      if (a) mgr.action(g.id, match.id, a);
    }
  }
  return { rec: store.matches.get(match.id)!, replay: mgr.reportReplayFor(match.id, g.id)! };
}

function teleportReplay(): ReplayRecord {
  const config: MatchConfig = {
    seed: 'fixture-mc-teleport',
    side: 'B',
    schools: ['Hexcraft', 'Elemental', 'Chaos'],
    options: { teleportRule: true },
    expansions: ['malefic-curses'],
    players: [
      { id: 's0', name: 'A' },
      { id: 's1', name: 'B' },
      { id: 's2', name: 'C' },
    ],
  };
  const s = newGame(config);
  const actions: { playerId: string; action: Action }[] = [];
  for (let i = 0; i < 300 && !s.winner; i++) {
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const action = chooseAction(s, pid, { style: 'casual', seed: i });
    if (!action) break;
    actions.push({ playerId: pid, action });
    applyActionMut(s, { playerId: pid, action });
  }
  return {
    format: 'wizwar-replay',
    version: 1,
    id: 'fixture-mc-teleport',
    name: 'Malefic Curses, teleport rule',
    serverVersion: 'fixture-app',
    rulesVersion: RULES_VERSION,
    createdAt: 0,
    config,
    seats: config.players.map((p) => ({ playerId: p.id, name: p.name, kind: 'human' as const })),
    actions,
    winner: s.winner ?? null,
  };
}

const allSet = (s: GameState) => Object.values(midGameFeatures(s)).every(Boolean);
const mid = serverMatch('mc-fixture-2', 3, { expansions: ['malefic-curses'], schools: ['Hexcraft', 'Chaos', 'Necromancy'] }, allSet);
if (!allSet(newGameAfter(mid.replay))) throw new Error('mid-game fixture lacks a feature: try another seed');
const draft = serverMatch('mc-fixture-draft', 2, { expansions: ['malefic-curses'], spellbook: { groups: [], picks: [] } }, (_, n) => n >= 120);
const tele = teleportReplay();

function newGameAfter(r: ReplayRecord) {
  const s = newGame(r.config);
  for (const a of r.actions) applyActionMut(s, a);
  return s;
}

out('match-mc-midgame.json', mid.rec);
out('replay-mc-midgame.json', mid.replay);
out('match-mc-spellbook.json', draft.rec);
out('replay-mc-teleport.json', tele);
out('expected-expansions.json', {
  rulesVersion: RULES_VERSION,
  midgame: { actions: mid.rec.actions.length, digest: stateDigest(mid.replay.config, mid.rec.actions) },
  spellbook: { actions: draft.rec.actions.length, digest: stateDigest(draft.replay.config, draft.rec.actions) },
  teleport: { actions: tele.actions.length, digest: stateDigest(tele.config, tele.actions) },
});
