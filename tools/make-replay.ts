// Plays one seeded AI-vs-AI match and writes it as a replay file (the format the server's download gives), for
// screenshots and tests of the replay viewer without playing a match in the browser.
// Usage: npx tsx tools/make-replay.ts <out.json> [seed=7] [players=3]
import { writeFileSync } from 'node:fs';
import { applyActionMut, newGame, type Action, type MatchConfig, type ReplayRecord } from '../packages/engine/src/index.js';
import { chooseAction, type AIStyle } from '../packages/ai/src/index.js';

const [out, seedArg = '7', nArg = '3'] = process.argv.slice(2);
if (!out) throw new Error('usage: make-replay.ts <out.json> [seed] [players]');
const seed = Number(seedArg);
const n = Number(nArg);
const names = ['Wizard', 'Mordrax', 'Zephyria', 'Grimbald'];
const styles: AIStyle[] = ['tactical', 'competitive', 'casual', 'tactical'];
const config: MatchConfig = { seed, side: 'A', players: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: names[i] })) } as MatchConfig;
const s = newGame(config);
const actions: { playerId: string; action: Action }[] = [];
for (let steps = 0; !s.winner && steps < 5000; steps++) {
  const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
  const i = Number(pid.slice(1));
  const action = chooseAction(s, pid, { style: styles[i], seed: seed * 31 + i });
  if (!action) throw new Error(`no action for ${pid}`);
  applyActionMut(s, { playerId: pid, action });
  actions.push({ playerId: pid, action });
}
const rec: ReplayRecord = {
  format: 'wizwar-replay',
  version: 1,
  id: `fixture-${seed}`,
  name: `AI duel ${seed}`,
  serverVersion: 'fixture',
  createdAt: Date.UTC(2026, 11, 1),
  config,
  seats: config.players.map((p, i) => ({ playerId: p.id, name: p.name, kind: 'ai', style: styles[i] })),
  actions,
  winner: s.winner ?? null,
};
writeFileSync(out, JSON.stringify(rec));
console.log(`${out}: ${actions.length} actions, ${s.turn.number} turns, winner ${rec.winner}`);
