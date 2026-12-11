// Regenerates the Bestial Forces restore fixture (BF-2.5, docs/architecture/change-safety.md): a stored match stopped
// in the middle of a creature's activation, with a relic carried.
// Run it ONLY when the rules change on purpose (and bump RULES_VERSION).
//   npx tsx packages/server/test/fixtures/stored/generate-bestial.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES_VERSION, type GameState } from '@wizwar/engine';
import { chooseAction } from '@wizwar/ai';
import { MatchManager, type MatchSettings } from '../../../src/match.js';
import { MemoryStore } from '../../../src/store.js';
import { stateDigest } from './digest.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = (name: string, data: unknown) => writeFileSync(join(here, name), JSON.stringify(data, null, 1) + '\n');

/** A server match with every seat played by the AI (the host's seat through `action`, as a human would). */
function serverMatch(seed: string, players: number, settings: Partial<MatchSettings>, stop: (s: GameState, n: number) => boolean) {
  const store = new MemoryStore();
  const timers: { fn: () => void; at: number }[] = [];
  let now = 0;
  const mgr = new MatchManager({ send: () => {}, aiDelay: 10, store, version: 'fixture-app', schedule: (fn, ms) => timers.push({ fn, at: now + ms }), cancel: () => {}, now: () => now });
  const g = mgr.resolveGuest(undefined, 'Fixture');
  g.protocol = 4;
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

const acting = (s: GameState) => !!s.turn.activation && (s.creatures?.length ?? 0) > 0;
const mid = serverMatch('bf-fixture-1', 2, { expansions: ['bestial-forces'], schools: ['Mythology', 'Elemental', 'Conjuring'] }, acting);

out('match-bf-midgame.json', mid.rec);
out('replay-bf-midgame.json', mid.replay);
out('expected-bestial.json', {
  rulesVersion: RULES_VERSION,
  midgame: { actions: mid.rec.actions.length, digest: stateDigest(mid.replay.config, mid.rec.actions) },
});
