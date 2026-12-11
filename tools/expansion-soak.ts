// Expansion soak with a latency report (MC-5.2, docs/perf/expansion-soak.md): plays AI-only matches through the real
// server MatchManager, every seat a guest whose moves come from the AI (so decision and server handling are timed
// apart), across 2 to 4 players, the Malefic Curses schools, the teleport option and Custom Spellbook. Reports AI
// decision and server action p50/p95/max, event-loop lag and any stuck or crashed game. --base plays the same mix
// without expansions for comparison.
//   npx tsx tools/expansion-soak.ts [--games 200] [--start 1] [--base] [--json out.json]
import { writeFileSync } from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { SELECTABLE_SCHOOLS, selectableSchools } from '../packages/engine/src/index.js';
import { chooseAction, type AIStyle } from '../packages/ai/src/index.js';
import { MatchManager, type MatchSettings } from '../packages/server/src/match.js';

process.env.LOG_LEVEL ??= 'error';
const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const games = Number(arg('games') ?? 200);
const start = Number(arg('start') ?? 1);
const base = process.argv.includes('--base');
const MAX_ACTIONS = 4000;
const STYLES: AIStyle[] = ['casual', 'tactical', 'casual', 'competitive'];

/** The mix for a seed: players, schools, the teleport option, Custom Spellbook. */
function setup(seed: number): { players: number; settings: Partial<MatchSettings>; label: string } {
  const players = 2 + (seed % 3);
  const pool = base ? [...SELECTABLE_SCHOOLS] : selectableSchools(['malefic-curses']);
  const mc = ['Hexcraft', 'Chaos', 'Necromancy'];
  const kind = seed % 5;
  const teleportRule = !base && seed % 2 === 0;
  const optionalRules = teleportRule ? { teleportRule: true } : {};
  const exp = base ? {} : { expansions: ['malefic-curses' as const] };
  if (kind === 4) return { players, settings: { ...exp, optionalRules, spellbook: { groups: [], picks: [] } }, label: 'spellbook' };
  // one expansion school (cycling), all three, or a random mix with the base schools
  const pick = (n: number, from: string[]) => [...from].sort((a, b) => ((a.length * 7 + seed) % 11) - ((b.length * 7 + seed) % 11) || a.localeCompare(b)).slice(0, n);
  let schools: string[];
  if (base) schools = pick(3 + (seed % 2), pool);
  else if (kind === 0) schools = [mc[seed % 3], ...pick(2, SELECTABLE_SCHOOLS)];
  else if (kind === 1) schools = mc;
  else
    schools = [
      mc[seed % 3],
      ...pick(
        1 + (seed % 3),
        pool.filter((x) => x !== mc[seed % 3]),
      ),
    ];
  return { players, settings: { ...exp, optionalRules, schools }, label: kind === 1 ? 'all-three' : kind === 0 ? 'one-school' : 'mix' };
}

const decision: number[] = [];
const server: number[] = [];
const problems: { seed: number; label: string; kind: 'crash' | 'stuck'; detail: string }[] = [];
let finished = 0;
let actionsTotal = 0;
const lag = monitorEventLoopDelay({ resolution: 10 });
lag.enable();
const t0 = Date.now();
const tick = () => new Promise<void>((r) => setImmediate(r));

for (let seed = start; seed < start + games; seed++) {
  const { players, settings, label } = setup(seed);
  const mgr = new MatchManager({ send: () => {}, aiDelay: 0, schedule: () => 0, cancel: () => {} });
  try {
    const guests = Array.from({ length: players }, (_, i) => {
      const g = mgr.resolveGuest(undefined, `Soak ${i}`);
      g.protocol = 3;
      return g;
    });
    const match = mgr.create(guests[0].id, { maxPlayers: players, aiFill: null, reconnectSeconds: 600 });
    for (const g of guests.slice(1)) mgr.join(g.id, match.id);
    mgr.configure(guests[0].id, match.id, { settings });
    mgr.start(guests[0].id, match.id, `soak-${seed}`);
    for (const g of guests) mgr.tableReady(g.id, match.id);
    let n = 0;
    while (match.status === 'playing' && !match.state!.winner && n < MAX_ACTIONS) {
      const who = mgr.actor(match);
      if (!who) throw new Error('nobody to act');
      const i = Number(who.slice(1));
      const d0 = performance.now();
      const a = chooseAction(match.state!, who, { style: STYLES[(seed + i) % STYLES.length], seed: seed * 31 + n });
      decision.push(performance.now() - d0);
      if (!a) throw new Error(`no action for ${who}`);
      const s0 = performance.now();
      mgr.action(guests[i].id, match.id, a);
      server.push(performance.now() - s0);
      n++;
      await tick();
    }
    actionsTotal += n;
    if (match.state!.winner) finished++;
    else problems.push({ seed, label, kind: 'stuck', detail: `no winner after ${n} actions (turn ${match.state!.turn.number})` });
  } catch (e) {
    problems.push({
      seed,
      label,
      kind: 'crash',
      detail: String((e as Error)?.stack ?? e)
        .split('\n')
        .slice(0, 3)
        .join(' | '),
    });
  }
  await tick();
}
lag.disable();

const stats = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const at = (p: number) => +(s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0).toFixed(2);
  return { n: s.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: +(s[s.length - 1] ?? 0).toFixed(2) };
};
const report = {
  mode: base ? 'base' : 'malefic-curses',
  games,
  finished,
  stuck: problems.filter((p) => p.kind === 'stuck').length,
  crashed: problems.filter((p) => p.kind === 'crash').length,
  actions: actionsTotal,
  seconds: Math.round((Date.now() - t0) / 1000),
  aiDecisionMs: stats(decision),
  serverActionMs: stats(server),
  eventLoopLagMs: { p50: +(lag.percentile(50) / 1e6).toFixed(2), p99: +(lag.percentile(99) / 1e6).toFixed(2), max: +(lag.max / 1e6).toFixed(2) },
  problems,
};
console.log(JSON.stringify(report, null, 1));
if (arg('json')) writeFileSync(arg('json')!, JSON.stringify(report, null, 1) + '\n');
process.exit(report.crashed ? 1 : 0);
