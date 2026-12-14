// Expansion soak with a latency report (MC-5.2, docs/perf/expansion-soak.md): plays AI-only matches through the real
// server MatchManager, every seat a guest whose moves come from the AI (so decision and server handling are timed
// apart), across 2 to 4 players, the Malefic Curses schools, the teleport option and Custom Spellbook. Reports AI
// decision and server action p50/p95/max, event-loop lag and any stuck or crashed game. --base plays the same mix
// without expansions for comparison.
//   npx tsx tools/expansion-soak.ts [--games 200] [--start 1] [--base] [--json out.json]
//     [--expansion malefic-curses|bestial-forces] [--schools A,B,C]   which expansion's schools, or a fixed school list
//     [--options refillHand,treasuresOnLair]   optional rules on in every game (specs/018 9th edition options)
//     [--deck ninth-edition]   every game uses the 9th edition deck (specs/019 §7)
//     [--breakdown]   decision time, simulations and legal actions by context, chosen action and card held
import { writeFileSync } from 'node:fs';
import { monitorEventLoopDelay, PerformanceObserver } from 'node:perf_hooks';
import { EXPANSIONS, listActions, PLAYABLE_EXPANSION_SCHOOLS, PROTOCOL_VERSION, SELECTABLE_SCHOOLS, selectableSchools, type ExpansionId } from '../packages/engine/src/index.js';
import { chooseAction, lastSearch, type AIStyle } from '../packages/ai/src/index.js';
import { MatchManager, type MatchSettings } from '../packages/server/src/match.js';

process.env.LOG_LEVEL ??= 'error';
const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const games = Number(arg('games') ?? 200);
const start = Number(arg('start') ?? 1);
const base = process.argv.includes('--base');
const EXP = (arg('expansion') ?? 'malefic-curses') as ExpansionId;
const FIXED = arg('schools')
  ?.split(',')
  .map((x) => x.trim());
const OPTIONS = Object.fromEntries(
  (arg('options') ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((k) => [k, true]),
);
const DECK = arg('deck') === 'ninth-edition' ? ('ninth-edition' as const) : undefined;
const BREAKDOWN = process.argv.includes('--breakdown');
/** --breakdown: decision time by context, chosen action and each card held (which cards make decisions slow) */
const breakdown = new Map<string, number[]>();
const note = (k: string, ms: number) => (breakdown.get(k) ?? breakdown.set(k, []).get(k)!).push(ms);
const MAX_ACTIONS = 4000;
const STYLES: AIStyle[] = ['casual', 'tactical', 'casual', 'competitive'];

/** The mix for a seed: players, schools, the teleport option, Custom Spellbook. */
function setup(seed: number): { players: number; settings: Partial<MatchSettings>; label: string } {
  const players = 2 + (seed % 3);
  const pool = base ? [...SELECTABLE_SCHOOLS] : selectableSchools([EXP]);
  // the expansion's playable schools (Malefic Curses: Hexcraft, Chaos, Necromancy)
  const mc = EXPANSIONS[EXP].filter((x) => PLAYABLE_EXPANSION_SCHOOLS.includes(x));
  const kind = seed % 5;
  const teleportRule = !base && EXP === 'malefic-curses' && seed % 2 === 0;
  const optionalRules = { ...(teleportRule ? { teleportRule: true } : {}), ...OPTIONS };
  const exp = base ? {} : { expansions: [EXP] };
  if (DECK) return { players, settings: { deck: DECK, optionalRules }, label: 'ninth-deck' };
  if (FIXED) return { players, settings: { ...exp, optionalRules, schools: FIXED }, label: 'fixed' };
  if (kind === 4) return { players, settings: { ...exp, optionalRules, spellbook: { groups: [], picks: [] } }, label: 'spellbook' };
  // one expansion school (cycling), all three, or a random mix with the base schools
  const pick = (n: number, from: string[]) => [...from].sort((a, b) => ((a.length * 7 + seed) % 11) - ((b.length * 7 + seed) % 11) || a.localeCompare(b)).slice(0, n);
  let schools: string[];
  if (base) schools = pick(3 + (seed % 2), pool);
  else if (kind === 0) schools = [mc[seed % mc.length], ...pick(2, SELECTABLE_SCHOOLS)];
  else if (kind === 1) schools = mc;
  else
    schools = [
      mc[seed % mc.length],
      ...pick(
        1 + (seed % 3),
        pool.filter((x) => x !== mc[seed % mc.length]),
      ),
    ];
  return { players, settings: { ...exp, optionalRules, schools }, label: kind === 1 ? 'all-three' : kind === 0 ? 'one-school' : 'mix' };
}

const decision: number[] = [];
const server: number[] = [];
const problems: { seed: number; label: string; kind: 'crash' | 'stuck'; detail: string }[] = [];
let finished = 0;
let actionsTotal = 0;
// the slowest server actions, with the action, the state's size and any GC that overlapped (wiz-war-pfmr)
type Slow = { ms: number; seed: number; n: number; action: string; detail: string; stateKB: number; gcMs: number };
const slowest: Slow[] = [];
const gcs: { start: number; end: number }[] = [];
let gcTotal = 0;
new PerformanceObserver((list) => {
  for (const e of list.getEntries()) {
    gcs.push({ start: e.startTime, end: e.startTime + e.duration });
    gcTotal += e.duration;
    if (gcs.length > 200) gcs.shift();
  }
}).observe({ entryTypes: ['gc'] });
const gcIn = (a: number, b: number) => gcs.reduce((t, g) => t + Math.max(0, Math.min(b, g.end) - Math.max(a, g.start)), 0);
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
      g.protocol = PROTOCOL_VERSION;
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
      const dms = performance.now() - d0;
      decision.push(dms);
      if (BREAKDOWN) {
        const st = match.state!;
        const pend = st.pending[0];
        const ctx = pend ? `pending:${pend.kind}` : `phase:${st.turn.phase}`;
        const act = a ? `${a.type}${'cardId' in a && a.cardId ? `:${st.cards[a.cardId as string]?.defId}` : ''}` : 'none';
        const held = st.players.find((p) => p.id === who)?.hand.map((c) => st.cards[c]?.defId) ?? [];
        note(`ctx ${ctx}`, dms);
        note(`sims ${ctx}`, lastSearch.sims ?? 0);
        const legal = listActions(st, who);
        note(`legal ${ctx}`, legal.length);
        if (!pend) {
          const per = new Map<string, number>();
          for (const l of legal) {
            const k = l.cardId ? (st.cards[l.cardId]?.defId ?? '?') : l.kind;
            per.set(k, (per.get(k) ?? 0) + 1);
          }
          for (const [k, n] of per) note(`legalby ${k}`, n);
        }
        note(`act ${act}`, dms);
        for (const d of new Set(held)) note(`hand ${d}`, dms);
      }
      if (!a) throw new Error(`no action for ${who}`);
      const s0 = performance.now();
      mgr.action(guests[i].id, match.id, a);
      const s1 = performance.now();
      server.push(s1 - s0);
      if (slowest.length < 5 || s1 - s0 > slowest[4].ms) {
        await tick(); // let the GC observer deliver entries for this action
        slowest.push({
          ms: +(s1 - s0).toFixed(1),
          seed,
          n,
          action: a.type,
          detail: JSON.stringify(a).slice(0, 160),
          stateKB: Math.round(JSON.stringify(match.state).length / 1024),
          gcMs: +gcIn(s0, s1).toFixed(1),
        });
        slowest.sort((x, y) => y.ms - x.ms).splice(5);
      }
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
  mode: base ? 'base' : EXP,
  games,
  finished,
  stuck: problems.filter((p) => p.kind === 'stuck').length,
  crashed: problems.filter((p) => p.kind === 'crash').length,
  actions: actionsTotal,
  seconds: Math.round((Date.now() - t0) / 1000),
  aiDecisionMs: stats(decision),
  serverActionMs: stats(server),
  eventLoopLagMs: { p50: +(lag.percentile(50) / 1e6).toFixed(2), p99: +(lag.percentile(99) / 1e6).toFixed(2), max: +(lag.max / 1e6).toFixed(2) },
  gcTotalMs: Math.round(gcTotal),
  slowestServerActions: slowest,
  problems,
};
console.log(JSON.stringify(report, null, 1));
if (BREAKDOWN) {
  const rows = [...breakdown]
    .map(([k, v]) => {
      const s = [...v].sort((x, y) => x - y);
      return { k, n: s.length, mean: s.reduce((a, b) => a + b, 0) / s.length, p95: s[Math.floor(s.length * 0.95)] ?? 0, total: s.reduce((a, b) => a + b, 0) };
    })
    .filter((r) => r.n >= 20)
    .sort((x, y) => y.mean - x.mean);
  for (const r of rows) console.log(`${r.k.padEnd(50)} n=${String(r.n).padStart(5)} mean=${r.mean.toFixed(1).padStart(6)} p95=${r.p95.toFixed(1).padStart(6)} total=${(r.total / 1000).toFixed(1)}s`);
}
if (arg('json')) writeFileSync(arg('json')!, JSON.stringify(report, null, 1) + '\n');
process.exit(report.crashed ? 1 : 0);
