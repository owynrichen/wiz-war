// Regenerates the Bestial Forces Totem and Draconic restore fixtures (BF-5.2, docs/architecture/change-safety.md): a
// stored match with Totem spirits on the board stopped while a creature acts, and its replay.
// Run it ONLY when the rules change on purpose (and bump RULES_VERSION).
//   npx tsx packages/server/test/fixtures/stored/generate-bestial-2.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyActionMut, newGame, RULES_VERSION, type GameState, type ReplayRecord } from '@wizwar/engine';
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

const ready = (s: GameState) => !!s.turn.activation && (s.creatures?.length ?? 0) > 0 && s.objects.some((o) => o.kind.startsWith('spirit-of-the-'));
let mid: ReturnType<typeof serverMatch> | null = null;
for (let i = 1; i <= 40 && !mid; i++) {
  const m = serverMatch(`bf-fixture-totem-${i}`, 2, { expansions: ['bestial-forces'], schools: ['Totem', 'Draconic', 'Mythology'] }, ready);
  const s = replayState(m.replay);
  if (ready(s)) mid = m;
}
if (!mid) throw new Error('no seed reached a creature acting with spirits on the board');

function replayState(r: ReplayRecord) {
  const s = newGame(r.config);
  for (const a of r.actions) applyActionMut(s, a);
  return s;
}

out('match-bf-totem.json', mid.rec);
out('replay-bf-totem.json', mid.replay);
out('expected-bestial-2.json', {
  rulesVersion: RULES_VERSION,
  totem: { actions: mid.rec.actions.length, digest: stateDigest(mid.replay.config, mid.rec.actions) },
});
