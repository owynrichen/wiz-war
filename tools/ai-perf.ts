// Competitive AI CPU profile (docs/architecture/ai.md, Performance).
// Usage:
//   npx tsx tools/ai-perf.ts moves [games=20] [players=2] [budgetMs=250]
//     per-move time (median, p95, max), simulations per second, how often the budget cut the search, depth reached
//   npx tsx tools/ai-perf.ts load [matches=4] [seconds=60] [budgetMs=250] [players=2] [workers=0]
//     N concurrent all-Competitive matches paced like the server (one AI decision per 500 ms per match): CPU use,
//     event-loop delay and decision wait, with the AI inline on the event loop (workers=0) or in the server's AI
//     worker pool
// The moves mode runs the AI on one thread, so those are single-core numbers whatever the machine's core count.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { applyActionMut, newGame, type ExpansionId, type GameState } from '../packages/engine/src/index.js';
import { chooseAction, lastSearch } from '../packages/ai/src/index.js';
import { chooseAction as oldChoose } from '../packages/ai/test/baseline.js';
import { percentile } from '../packages/ai/test/tournament.js';
import { AiPool } from '../packages/server/src/aiPool.js';

const mode = process.argv[2] ?? 'moves';

function game(seed: number, players: number): GameState {
  // PERF_EXPANSIONS / PERF_SCHOOLS (comma lists): measure expansion matches, e.g. Bestial Forces' creatures
  const expansions = process.env.PERF_EXPANSIONS?.split(',') as ExpansionId[] | undefined;
  const schools = process.env.PERF_SCHOOLS?.split(',');
  return newGame({
    seed,
    side: seed % 2 ? 'A' : 'B',
    players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `AI${i}` })),
    ...(expansions ? { expansions } : {}),
    ...(schools ? { schools } : {}),
  });
}

if (mode === 'moves') {
  const games = Number(process.argv[3] ?? 20);
  const players = Number(process.argv[4] ?? 2);
  const budgetMs = Number(process.argv[5] ?? 250) || undefined;
  const times: number[] = [];
  const depths: number[] = [];
  let sims = 0;
  let simMs = 0;
  let cut = 0;
  let searched = 0;
  for (let seed = 5000; seed < 5000 + games; seed++) {
    const s = game(seed, players);
    const seat = seed % players;
    for (let step = 0; !s.winner && step < 6000; step++) {
      const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
      const i = Number(pid.slice(1));
      let a;
      if (i === seat) {
        lastSearch.sims = -1;
        const t0 = performance.now();
        a = chooseAction(s, pid, { style: 'competitive', seed: seed * 31 + i, budgetMs });
        const ms = performance.now() - t0;
        times.push(ms);
        if (lastSearch.sims >= 0) {
          searched++;
          sims += lastSearch.sims;
          simMs += ms;
          depths.push(lastSearch.depth);
          if (lastSearch.cut) cut++;
        }
      } else a = oldChoose(s, pid, { style: 'competitive', seed: seed * 31 + i });
      applyActionMut(s, { playerId: pid, action: a! });
    }
  }
  const hist = depths.reduce<Record<number, number>>((h, d) => ((h[d] = (h[d] ?? 0) + 1), h), {});
  console.log(`${games} games, ${players} players, budget ${budgetMs ?? 'none'} ms, ${times.length} decisions (${searched} searched)`);
  console.log(`move time: median ${percentile(times, 0.5).toFixed(1)} ms, p95 ${percentile(times, 0.95).toFixed(0)} ms, max ${Math.max(...times).toFixed(0)} ms`);
  console.log(`simulations: ${(sims / searched).toFixed(0)} per search, ${((sims / simMs) * 1000).toFixed(0)} per second`);
  console.log(`search cut short (sim or time budget): ${((cut / searched) * 100).toFixed(1)}%; depth reached: ${JSON.stringify(hist)}`);
} else {
  const matches = Number(process.argv[3] ?? 4);
  const seconds = Number(process.argv[4] ?? 60);
  const budgetMs = Number(process.argv[5] ?? 250) || undefined;
  const players = Number(process.argv[6] ?? 2);
  // worker threads like the server's AI pool (0 = inline on the event loop, as before wiz-war-x0f.5)
  const workers = Number(process.argv[7] ?? 0);
  const pool = workers > 0 ? new AiPool({ size: workers }) : null;
  if (pool) while (pool.readyWorkers < workers) await new Promise((ok) => setTimeout(ok, 50));
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  const cpu0 = process.cpuUsage();
  const elu0 = performance.eventLoopUtilization();
  const t0 = performance.now();
  let decisions = 0;
  const waits: number[] = [];
  let seed = 7000;
  const run = async (s: GameState) => {
    if (performance.now() - t0 > seconds * 1000) return;
    if (s.winner) s = game(seed++, players);
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const req = { state: s, playerId: pid, style: 'competitive' as const, seed: s.seq * 7919 + Number(pid.slice(1)), budgetMs };
    const w0 = performance.now();
    const a = pool ? (await pool.decide({ matchId: String(seed), ...req })).action : chooseAction(s, pid, req);
    waits.push(performance.now() - w0);
    applyActionMut(s, { playerId: pid, action: a! });
    decisions++;
    setTimeout(() => void run(s), 500);
  };
  for (let i = 0; i < matches; i++) setTimeout(() => void run(game(seed++, players)), (500 * i) / matches);
  setTimeout(
    () => {
      const wall = (performance.now() - t0) * 1000;
      const c = process.cpuUsage(cpu0);
      const elu = performance.eventLoopUtilization(elu0);
      console.log(
        `${matches} concurrent ${players}-player Competitive matches, ${seconds} s, budget ${budgetMs ?? 'none'} ms, ${workers ? `${workers} AI workers` : 'inline AI'}, ${decisions} decisions`,
      );
      console.log(
        `CPU ${(((c.user + c.system) / wall) * 100).toFixed(0)}% of one core (all threads); main-thread utilisation ${(elu.utilization * 100).toFixed(0)}%; event-loop delay p50 ${(lag.percentile(50) / 1e6).toFixed(0)} ms, p99 ${(lag.percentile(99) / 1e6).toFixed(0)} ms, max ${(lag.max / 1e6).toFixed(0)} ms`,
      );
      console.log(`decision wait (queue + search): median ${percentile(waits, 0.5).toFixed(0)} ms, p95 ${percentile(waits, 0.95).toFixed(0)} ms, max ${Math.max(...waits).toFixed(0)} ms`);
      process.exit(0);
    },
    seconds * 1000 + 600,
  );
}
