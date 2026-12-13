// State message size (wiz-war-i3m6): plays AI games and reports, per move, the size of the full `state` view and of
// what is sent instead (a patch against the last view), plus which view fields make up the bytes.
// Usage: npx tsx tools/state-size.ts [games=4] [players=4] [expansions=mythology,necromancy,chaos,...]
import { applyActionMut, listActions, newGame, viewFor, type ExpansionId } from '../packages/engine/src/index.js';
import { chooseAction } from '../packages/ai/src/index.js';
import { diffView } from '../packages/engine/src/viewPatch.js';

const games = Number(process.argv[2] ?? 4);
const players = Number(process.argv[3] ?? 4);
const expansions = (process.argv[4] ?? '').split(',').filter(Boolean) as ExpansionId[];
const full: number[] = [];
const sent: number[] = [];
const byKey = new Map<string, number[]>();
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((xs.length * p) / 100))] ?? 0;
for (let g = 0; g < games; g++) {
  const s = newGame({ seed: 100 + g, side: g % 2 ? 'A' : 'B', players: Array.from({ length: players }, (_, i) => ({ id: `s${i}`, name: `AI${i}` })), ...(expansions.length ? { expansions } : {}) });
  let last = viewFor(s, 's0');
  for (let step = 0; step < 1500 && s.winner === null; step++) {
    const who = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const a = chooseAction(s, who, { style: 'casual', seed: step, budgetMs: 1 }) ?? listActions(s, who)[0]?.action;
    if (!a) {
      console.error(step, who, 'no action');
      break;
    }
    try {
      applyActionMut(s, { playerId: who, action: a });
    } catch (e) {
      console.error(step, who, JSON.stringify(a), (e as Error).message);
      break;
    }
    const v = viewFor(s, 's0');
    const json = JSON.stringify(v);
    full.push(json.length);
    const p = diffView(last, v);
    sent.push(p ? Math.min(json.length, JSON.stringify(p).length) : 0);
    for (const [k, x] of Object.entries(v)) byKey.set(k, [...(byKey.get(k) ?? []), JSON.stringify(x ?? null).length]);
    last = v;
  }
}
console.log(`${full.length} states, ${players} players, expansions: ${expansions.join(',') || 'none'}`);
console.log(`full view  p50 ${pct(full, 50)} B, p95 ${pct(full, 95)} B, max ${Math.max(...full)} B`);
console.log(`sent       p50 ${pct(sent, 50)} B, p95 ${pct(sent, 95)} B, max ${Math.max(...sent)} B`);
console.log('largest fields at p95 (B):');
for (const [k, xs] of [...byKey].sort((a, b) => pct(b[1], 95) - pct(a[1], 95)).slice(0, 10)) console.log(`  ${k.padEnd(16)} ${pct(xs, 95)}`);
