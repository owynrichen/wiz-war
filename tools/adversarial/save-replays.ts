// Saves replay fixtures (action log + final state digest) for packages/engine/test/replays. Run at a release so the next
// release's soak replays logs the previous one wrote: npx tsx tools/adversarial/save-replays.ts [dir] [from=1] [count=8]
import { mkdirSync, writeFileSync } from 'node:fs';
import { applyActionMut, listActions, newGame, RULES_VERSION } from '../../packages/engine/src/index.js';
import { chooseAction } from '../../packages/ai/src/index.js';
import { actorOf, configFor, digest } from './engine-harness.js';

const dir = process.argv[2] ?? 'packages/engine/test/replays';
const from = Number(process.argv[3] ?? 1);
const count = Number(process.argv[4] ?? 8);
mkdirSync(dir, { recursive: true });
for (let seed = from; seed < from + count; seed++) {
  const { config, label } = configFor(seed);
  const s = newGame(config);
  const actions: { playerId: string; action: never }[] = [];
  while (!s.winner && actions.length < 300) {
    const pid = actorOf(s);
    const action = chooseAction(s, pid, { style: 'casual', seed: seed * 31 + Number(pid.slice(1)) }) ?? listActions(s, pid)[0].action;
    applyActionMut(s, { playerId: pid, action });
    actions.push({ playerId: pid, action: action as never });
  }
  const rec = {
    format: 'wizwar-replay',
    version: 1,
    id: `fx-${seed}`,
    name: label,
    serverVersion: 'fixture',
    rulesVersion: RULES_VERSION,
    createdAt: 0,
    config,
    seats: config.players.map((p) => ({ playerId: p.id, name: p.name, kind: 'ai' })),
    actions,
    winner: s.winner ?? null,
    finalDigest: digest(s),
  };
  writeFileSync(`${dir}/fx-${seed}.json`, JSON.stringify(rec));
}
