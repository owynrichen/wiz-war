// AI tournament: the current Competitive AI against the frozen pre-x0f.1 one (packages/ai/test/baseline.ts), or any
// two styles, over seeded games with alternating seats. Prints win rate with a 95% Wilson interval and decision times.
// Usage: npx tsx tools/ai-tournament.ts [games=100] [players=2] [new=competitive] [old=old:competitive] [startSeed=1000]
//   AI_BUDGET_MS=<ms> gives the current AI the server's per-decision time budget (then results aren't exactly repeatable).
//   a side is a style (casual, tactical, competitive) for the current AI, or old:<style> for the baseline.
import { chooseAction, type AIStyle } from '../packages/ai/src/index.js';
import { chooseAction as oldChoose } from '../packages/ai/test/baseline.js';
import { headToHead, type Decide } from '../packages/ai/test/tournament.js';

const games = Number(process.argv[2] ?? 100);
const players = Number(process.argv[3] ?? 2);
const side = (spec: string): Decide => {
  const [v, st] = spec.startsWith('old:') ? ['old', spec.slice(4)] : ['new', spec];
  const fn = v === 'old' ? oldChoose : chooseAction;
  const budgetMs = v === 'new' && process.env.AI_BUDGET_MS ? Number(process.env.AI_BUDGET_MS) : undefined;
  return (s, pid, seed) => fn(s, pid, { style: st as AIStyle, seed, budgetMs });
};
const a = process.argv[4] ?? 'competitive';
const b = process.argv[5] ?? 'old:competitive';
const start = Number(process.argv[6] ?? 1000);
const seeds = Array.from({ length: games }, (_, i) => start + i);
const t0 = Date.now();
const r = await headToHead(side(a), side(b), seeds, players);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(`${a} vs ${b}, ${players} players, ${r.games} games (seeds ${start}..${start + games - 1}), fair share ${pct(1 / players)}`);
console.log(`win rate ${pct(r.rate)} (95% CI ${pct(r.ci[0])}..${pct(r.ci[1])}), ${r.wins} wins`);
console.log(
  `${a}: mean decision ${r.meanMs.toFixed(1)} ms, p95 ${r.p95Ms.toFixed(0)} ms, p99 ${r.p99Ms.toFixed(0)} ms, max ${r.maxMs.toFixed(0)} ms; ${((Date.now() - t0) / 1000).toFixed(0)} s total`,
);
