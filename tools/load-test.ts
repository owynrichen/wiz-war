// Load and soak test (wiz-war-s4v.21.5, wiz-war-czh.18; docs/architecture/deploy-selfhosted.md#load-testing). Simulated
// players each sign in as a new guest, start a match against AI seats (cycling the base game, Malefic Curses and
// Bestial Forces), play like a quick human (one action every --think ms) and leave (conceding) at the end; --pvp pairs
// play human-vs-human matches over WebSocket. Players ramp up one every --ramp ms, keep playing (a new match when one
// ends) for --minutes, then ramp down in the same steps. Reports the action round trip (action sent -> state back),
// the wait for the other seats (AI turns), errors, and from the server's /metrics: action and AI decision times,
// event-loop lag, CPU, memory and restarts. With --baseline it fails on a regression over --regress percent.
//
//   npx tsx tools/load-test.ts                         # local server in this process, 4 players
//   npx tsx tools/load-test.ts --url http://localhost:3100 --players 8
//   npm run load-test:staging [-- --tag <image tag>] [--minutes 15] [--players 12] [--pvp 2] [--summary file]
//     [--baseline docs/perf/load-baseline.json] [--write-baseline file] [--regress 25]
//   npx tsx tools/load-test.ts --url https://wizwar.owynrichen.com --players 2 --production   # ask Owyn first
//
// Staging (--staging): at most 24 AI players, 4 pairs and 25 minutes; its matches are flagged `smoke` (never stored,
// listed or recorded in analytics) and named "LoadTest n"; the server metrics need STAGING_METRICS_TOKEN (or
// WIZWAR_METRICS_TOKEN). It refuses the production host. Production needs --production: at most 6 players (the
// per-address AI match cap), a 10 s ramp and 10 minutes. Every run stops early if more than 5% of actions fail or
// the p95 round trip passes --abort-p95 ms (default 3000).
// --stall s (default 90) stops the run when connections are open but no action was sent for that long; --min-actions n
// fails a run with fewer actions (CI's load smoke: `npm run load-test:smoke`).
// Profiles (all inside the caps above): a spike is --players 24 --ramp 2500 (2x the baseline in one minute); the soak
// is back-to-back 25-minute holds; AI-heavy is --pvp 0 --players 24 --seats 4. The workflow exposes --ramp, --seats and
// --think too. The report has the RSS and heap start, end and slope (MB per hour) for leak hunting.
// Exit codes: 0 pass, 1 failed (early stop, errors, restarts or a regression), 2 usage, 3 staging isn't on --tag.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import WebSocket from 'ws';
import { PROTOCOL_VERSION } from '../packages/engine/src/protocol.js';
import { applyViewPatch } from '../packages/engine/src/viewPatch.js';

const STAGING_URL = 'https://wizwar-staging.owynrichen.com';
const PROD_HOST = 'wizwar.owynrichen.com';
const arg = (k: string, d?: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i < 0 ? d : (process.argv[i + 1] ?? d);
};
const flag = (k: string) => process.argv.includes(`--${k}`);

const staging = flag('staging');
const url = arg('url', staging ? STAGING_URL : undefined);
const remote = !!url && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(url);
const production = remote && !staging;
const players = Number(arg('players', staging ? '12' : production ? '2' : '4'));
const pairs = Number(arg('pvp', staging ? '2' : '0'));
const seats = Number(arg('seats', staging ? '3' : '4'));
const think = Number(arg('think', '1500'));
const ramp = Number(arg('ramp', production ? '10000' : staging ? '5000' : '2000'));
const minutes = Number(arg('minutes', staging ? '15' : '3'));
const abortP95 = Number(arg('abort-p95', '3000'));
const style = arg('style', 'tactical');
const mix = (arg('mix', staging ? 'base,malefic-curses,bestial-forces' : 'base') ?? 'base').split(',');
const regress = Number(arg('regress', '25'));
const tag = arg('tag');
const summaryFile = arg('summary');
const metricsToken = process.env.WIZWAR_METRICS_TOKEN || process.env.STAGING_METRICS_TOKEN || '';

const usage = (why: string) => {
  console.error(why);
  process.exit(2);
};
if (staging && url && new URL(url).host === PROD_HOST) usage('--staging refuses the production host.');
if (production && !flag('production')) usage('Refusing to load-test a non-local server without --staging or --production (and Owyn’s go-ahead).');
if (production && (players > 6 || pairs > 0)) usage('At most 6 players and no pairs against production (the per-address AI match cap).');
if (production && minutes > 10) usage('At most 10 minutes against production.');
if (staging && (players > 24 || pairs > 4 || minutes > 25)) usage('At most 24 players, 4 pairs and 25 minutes against staging.');
if (!remote && (minutes > 25 || players > 64)) usage('At most 25 minutes and 64 players.');

let base = url;
let local: Awaited<ReturnType<typeof import('../packages/server/src/server.js').startServer>> | null = null;
if (!base) {
  const { startServer } = await import('../packages/server/src/server.js');
  const { initTelemetry } = await import('../packages/server/src/telemetry.js');
  initTelemetry({ write: () => {} });
  // like production (AI_WORKERS=1) unless AI_WORKERS says otherwise; abuse limits lifted, since every player shares
  // one address here
  local = await startServer(0, {
    aiWorkers: Number(process.env.AI_WORKERS ?? 1),
    limits: { newGuestsPerMinute: 1000, connectionsPerIp: 1000, matchCreatesPerMinute: 1000, aiMatchesPerIp: 1000 },
  });
  base = `http://localhost:${local.port}`;
}
base = base.replace(/\/$/, '');
const wsUrl = base.replace(/^http/, 'ws') + '/ws';

const version = (await fetch(`${base}/api/version`)
  .then((r) => r.json())
  .catch(() => ({}))) as { version?: string; smokeMatches?: boolean };
const running = (version.version ?? '').replaceAll('+', '-');
if (tag && running !== tag.replaceAll('+', '-')) {
  const msg = `staging runs ${running || '(unreachable)'}, not ${tag}: load test not run`;
  console.error(msg);
  if (summaryFile) appendFileSync(summaryFile, `- load test: ⚠️ ${msg}\n`);
  process.exit(3);
}
// tagged like the post-deploy smoke match: kept out of the store, the lobby and analytics
const smoke = remote && !!version.smokeMatches;

// --- client-side measures ---------------------------------------------------------------------------------------------
const rtt: number[] = [];
const waits: number[] = [];
let actions = 0;
let errors = 0;
let started = 0;
let finished = 0;
let stop = false;
let stopReason = '';
let active = 0;
let peak = 0;

const pct = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Seat {
  name: string;
  /** creates the match with these settings, or joins `join()`'s match */
  create?: Record<string, unknown>;
  join?: () => Promise<string>;
  /** the host starts once this many humans are seated */
  humans: number;
  onMatch?: (id: string) => void;
  until: () => boolean;
}

/** One connection playing one match to its end (or until `until()`); resolves when the socket closes. */
function play(seat: Seat) {
  return new Promise<void>((done) => {
    const ws = new WebSocket(wsUrl, { headers: { origin: base! } });
    let matchId = '';
    let startedHere = false;
    let sentAt = 0;
    let waitingSince = 0;
    let timer: NodeJS.Timeout | null = null;
    let ended = false;
    let watch: NodeJS.Timeout | null = null;
    // protocol 5+: after the first full view, state comes as patches to the last one (view and legal actions)
    let last: { rev: number; view: any; actions: { kind: string; action: unknown }[] } | null = null;
    const end = () => {
      if (ended) return;
      ended = true;
      if (timer) clearTimeout(timer);
      if (watch) clearInterval(watch);
      // leaving a match in play concedes the seat
      if (matchId && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: 'leave' }));
      setTimeout(() => ws.close(1000), 200);
    };
    // a player waiting on others (AI turns, a partner) still leaves on time
    watch = setInterval(() => (stop || seat.until()) && end(), 1000);
    ws.on('open', () => {
      active++;
      peak = Math.max(peak, active);
      ws.send(JSON.stringify({ t: 'auth', name: seat.name, protocol: PROTOCOL_VERSION }));
    });
    ws.on('close', (code) => {
      active--;
      if (watch) clearInterval(watch);
      if (!ended && code !== 1000) errors++;
      done();
    });
    ws.on('error', () => {
      errors++;
      done();
    });
    ws.on('message', async (raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'welcome') {
        if (seat.create) ws.send(JSON.stringify({ t: 'create', settings: seat.create }));
        else if (seat.join) ws.send(JSON.stringify({ t: 'join', matchId: await seat.join() }));
      } else if (m.t === 'match' && m.match?.id) {
        if (!matchId) {
          matchId = m.match.id;
          seat.onMatch?.(matchId);
        }
        const humans = (m.match.seats ?? []).filter((s: { kind: string }) => s.kind === 'human').length;
        if (seat.create && !startedHere && m.match.status === 'lobby' && humans >= seat.humans) {
          startedHere = true;
          started++;
          ws.send(JSON.stringify({ t: 'start', matchId }));
        }
      } else if (m.t === 'error') {
        // a smoke match purges its guests when it ends, so a leave after the end is refused: not a server error
        if (ended) return;
        errors++;
        if (flag('verbose')) console.error(JSON.stringify(m));
        if (!matchId) end();
        sentAt = 0;
      } else if (m.t === 'state') {
        if (m.patch) {
          try {
            if (!last || last.rev !== m.base || typeof m.rev !== 'number') throw new Error('base');
            m.view = applyViewPatch(last.view, m.patch);
            m.actions = m.actionsPatch ? applyViewPatch(last.actions, m.actionsPatch) : (m.actions ?? []);
          } catch {
            last = null;
            return ws.send(JSON.stringify({ t: 'resync', matchId: m.matchId }));
          }
        }
        last = typeof m.rev === 'number' ? { rev: m.rev, view: m.view, actions: m.actions ?? [] } : null;
        if (m.view?.winner || stop || seat.until()) {
          if (m.view?.winner && seat.create) finished++;
          return end();
        }
        if (m.loading) ws.send(JSON.stringify({ t: 'ready', matchId }));
        const acts = (m.actions ?? []) as { kind: string; action: unknown }[];
        if (sentAt) {
          rtt.push(performance.now() - sentAt);
          sentAt = 0;
        }
        if (!acts.length) {
          if (!waitingSince) waitingSince = performance.now();
          return;
        }
        if (waitingSince) {
          waits.push(performance.now() - waitingSince);
          waitingSince = 0;
        }
        if (timer) return;
        const pick = acts.find((a) => a.kind === 'move') ?? acts.find((a) => a.kind === 'pass') ?? acts.find((a) => a.kind === 'endPhase') ?? acts.find((a) => a.kind === 'draw') ?? acts[0];
        timer = setTimeout(() => {
          timer = null;
          if (ws.readyState !== ws.OPEN) return;
          sentAt = performance.now();
          actions++;
          ws.send(JSON.stringify({ t: 'action', matchId, action: pick.action }));
        }, think);
      }
    });
  });
}

const settings = (name: string, expansion: string, ai: boolean) => ({
  name,
  maxPlayers: ai ? seats : 2,
  aiFill: ai ? style : null,
  expansions: expansion === 'base' ? [] : [expansion],
  turnSeconds: 0,
  disconnectPolicy: 'forfeit',
  reconnectSeconds: 5,
  ...(smoke ? { smoke: true } : {}),
});

const t0 = Date.now();
const holdEnd = t0 + (players + pairs - 1) * ramp + minutes * 60_000;

/** A player slot: new matches back to back until its stop time (ramp-down: the last one in leaves first). */
async function aiSlot(n: number, stopAt: number) {
  const until = () => Date.now() > stopAt;
  while (!stop && !until()) {
    await play({ name: `LoadTest ${n}`, create: settings(`LoadTest ${n}`, mix[n % mix.length], true), humans: 1, until });
    await sleep(1000);
  }
}
async function pairSlot(n: number, stopAt: number) {
  const until = () => Date.now() > stopAt;
  while (!stop && !until()) {
    let resolve!: (id: string) => void;
    const id = new Promise<string>((r) => (resolve = r));
    const name = `LoadTest pair ${n}`;
    await Promise.all([
      // a host that never got a match lets its partner's join fail rather than wait
      play({ name: `${name} A`, create: settings(name, mix[n % mix.length], false), humans: 2, onMatch: resolve, until }).then(() => resolve('')),
      play({ name: `${name} B`, join: () => id, humans: 2, until }),
    ]);
    await sleep(1000);
  }
}

// --- server-side measures (/metrics) -------------------------------------------------------------------------------
type Sample = { at: number; series: { name: string; labels: string; value: number }[] };
async function scrape(): Promise<Sample | null> {
  try {
    const r = await fetch(`${base}/metrics`, { headers: metricsToken ? { authorization: `Bearer ${metricsToken}` } : {}, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const series = (await r.text())
      .split('\n')
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => {
        const m = l.match(/^([a-zA-Z_:][\w:]*)(\{[^}]*\})?\s+(\S+)/);
        return m ? { name: m[1], labels: m[2] ?? '', value: Number(m[3]) } : null;
      })
      .filter((x): x is Sample['series'][number] => !!x);
    // a server without /metrics answers with the app's HTML
    return series.some((x) => x.name.startsWith('wizwar_')) ? { at: Date.now(), series } : null;
  } catch {
    return null;
  }
}
const one = (s: Sample, name: string) => s.series.filter((x) => x.name === name).reduce((a, x) => a + x.value, 0);
const has = (s: Sample, name: string) => s.series.some((x) => x.name === name);
const buckets = (s: Sample, name: string) => {
  const m = new Map<number, number>();
  for (const x of s.series.filter((x) => x.name === `${name}_bucket`)) {
    const le = x.labels.match(/[{,]le="([^"]+)"/)?.[1];
    const k = le === '+Inf' ? Infinity : Number(le);
    m.set(k, (m.get(k) ?? 0) + x.value);
  }
  return m;
};
/** Quantile (ms) of a histogram's increase over the samples, summed over every label set; a counter that fell (a
 * restart) counts from zero again. */
function quantile(xs: Sample[], name: string, q: number) {
  const inc = new Map<number, number>();
  for (let i = 1; i < xs.length; i++) {
    const a = buckets(xs[i - 1], name);
    const b = buckets(xs[i], name);
    const reset = [...b].some(([le, v]) => v < (a.get(le) ?? 0));
    for (const [le, v] of b) inc.set(le, (inc.get(le) ?? 0) + (reset ? v : v - (a.get(le) ?? 0)));
  }
  const les = [...inc.keys()].sort((x, y) => x - y);
  const d = les.map((le) => inc.get(le)!);
  const total = d[d.length - 1] ?? 0;
  if (!total) return null;
  const want = total * q;
  for (let i = 0; i < les.length; i++) {
    if (d[i] >= want) {
      const lo = i ? les[i - 1] : 0;
      const hi = les[i] === Infinity ? lo : les[i];
      const below = i ? d[i - 1] : 0;
      const f = d[i] > below ? (want - below) / (d[i] - below) : 1;
      return Math.round((lo + (hi - lo) * f) * 1000 * 10) / 10;
    }
  }
  return null;
}

const samples: Sample[] = [];
let unreachable = 0;
let restarts = 0;
const takeSample = async () => {
  const s = await scrape();
  if (!s) return void unreachable++;
  const prev = samples[samples.length - 1];
  if (prev && has(s, 'process_uptime_seconds') && one(s, 'process_uptime_seconds') < one(prev, 'process_uptime_seconds')) restarts++;
  samples.push(s);
};
await takeSample();
const serverMetrics = samples.length > 0;
if (!serverMetrics) console.error(`No server metrics from ${base}/metrics${metricsToken ? '' : ' (set STAGING_METRICS_TOKEN)'}: client-side measures only.`);

const report = () => {
  const first = samples[0];
  const last = samples[samples.length - 1];
  const server: Record<string, number | null> = {};
  if (first && last && last !== first) {
    server.actionP50Ms = quantile(samples, 'wizwar_action_duration_seconds', 0.5);
    server.actionP95Ms = quantile(samples, 'wizwar_action_duration_seconds', 0.95);
    server.aiDecisionP50Ms = quantile(samples, 'wizwar_ai_decision_duration_seconds', 0.5);
    server.aiDecisionP95Ms = quantile(samples, 'wizwar_ai_decision_duration_seconds', 0.95);
    server.messageP95Ms = quantile(samples, 'wizwar_message_duration_seconds', 0.95);
    const ms = (x: number) => Math.round(x * 10000) / 10;
    // per-window p99s: the median is the steady-state lag; the max is one GC or scheduling spike, reported only
    const p99s = samples.map((s) => one(s, 'nodejs_eventloop_delay_p99_seconds')).sort((a, b) => a - b);
    server.eventLoopP99MedianMs = ms(p99s[Math.floor((p99s.length - 1) / 2)]);
    server.eventLoopP99MaxMs = ms(Math.max(...samples.map((s) => one(s, 'nodejs_eventloop_delay_p99_seconds'))));
    server.eventLoopMaxMs = ms(Math.max(...samples.map((s) => one(s, 'nodejs_eventloop_delay_max_seconds'))));
    const mb = (x: number) => Math.round(x / 1048576);
    server.rssStartMb = mb(one(first, 'process_memory_usage_bytes'));
    server.rssMaxMb = mb(Math.max(...samples.map((s) => one(s, 'process_memory_usage_bytes'))));
    server.rssEndMb = mb(one(last, 'process_memory_usage_bytes'));
    server.heapMaxMb = mb(Math.max(...samples.map((s) => one(s, 'v8js_memory_heap_used_bytes'))));
    server.heapStartMb = mb(one(first, 'v8js_memory_heap_used_bytes'));
    server.heapEndMb = mb(one(last, 'v8js_memory_heap_used_bytes'));
    // least-squares trend (MB per hour) over the samples: flat memory reads near zero, a leak a steady positive slope
    const slope = (name: string) => {
      const n = samples.length;
      const xs = samples.map((s) => (s.at - first.at) / 3_600_000);
      const ys = samples.map((s) => one(s, name) / 1048576);
      const mx = xs.reduce((a, x) => a + x, 0) / n;
      const my = ys.reduce((a, y) => a + y, 0) / n;
      const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
      return den > 0 ? Math.round((xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / den) * 10) / 10 : null;
    };
    server.rssSlopeMbPerHour = slope('process_memory_usage_bytes');
    server.heapSlopeMbPerHour = slope('v8js_memory_heap_used_bytes');
    if (has(last, 'process_cpu_time_seconds_total')) {
      const cpuOf = (s: Sample) => one(s, 'process_cpu_time_seconds_total');
      // per window; a restart's window counts from zero
      const used = samples.slice(1).map((s, i) => (cpuOf(s) >= cpuOf(samples[i]) ? cpuOf(s) - cpuOf(samples[i]) : cpuOf(s)));
      const r2 = (x: number) => Math.round(x * 100) / 100;
      server.cpuAvgCores = r2(used.reduce((a, x) => a + x, 0) / ((last.at - first.at) / 1000));
      server.cpuMaxCores = r2(Math.max(0, ...used.map((u, i) => u / ((samples[i + 1].at - samples[i].at) / 1000))));
    }
    server.aiQueuedMax = Math.max(...samples.map((s) => one(s, 'wizwar_ai_pool_queued')));
  }
  return {
    url: base,
    version: running || null,
    players,
    pairs,
    seats,
    mix,
    minutes,
    peakConnections: peak,
    matchesStarted: started,
    matchesFinished: finished,
    actions,
    errors,
    errorRate: actions ? Math.round((errors / actions) * 10000) / 10000 : 0,
    restarts,
    metricsUnreachable: unreachable,
    stopped: stopReason || null,
    rttMs: { p50: Math.round(pct(rtt, 0.5)), p95: Math.round(pct(rtt, 0.95)), max: Math.round(pct(rtt, 1)) },
    waitForOthersMs: { p50: Math.round(pct(waits, 0.5)), p95: Math.round(pct(waits, 0.95)) },
    server,
  };
};

// a stall (connections open, no action for --stall seconds) fails fast instead of idling through the run
const stallMs = Number(arg('stall', '90')) * 1000;
const minActions = Number(arg('min-actions', '1'));
let lastActions = 0;
let lastProgress = Date.now();
const watchdog = setInterval(async () => {
  await takeSample();
  const r = report();
  if (r.actions !== lastActions || !active) {
    lastActions = r.actions;
    lastProgress = Date.now();
  } else if (!stop && Date.now() - lastProgress > stallMs) {
    stopReason = `stalled: no action for ${Math.round((Date.now() - lastProgress) / 1000)} s with ${active} connections open`;
    console.error(`Stopping early: ${stopReason}.`);
    stop = true;
  }
  console.error(JSON.stringify({ t: Math.round((Date.now() - t0) / 1000), conns: active, actions: r.actions, errors: r.errors, rtt: r.rttMs, server: r.server }));
  if (r.actions > 20 && (r.errors / r.actions > 0.05 || r.rttMs.p95 > abortP95)) {
    stopReason = r.errors / r.actions > 0.05 ? 'error rate over 5%' : `p95 round trip over ${abortP95} ms`;
    console.error(`Stopping early: ${stopReason}.`);
    stop = true;
  }
}, 15_000);

const runs: Promise<void>[] = [];
const slots = players + pairs;
for (let i = 0; i < slots && !stop; i++) {
  // ramp-down mirrors the ramp-up: the last slot in is the first out
  const stopAt = holdEnd + (slots - 1 - i) * ramp;
  runs.push(i < players ? aiSlot(i, stopAt) : pairSlot(i - players, stopAt));
  if (i < slots - 1) await sleep(ramp);
}
await Promise.all(runs);
clearInterval(watchdog);
await sleep(2000);
await takeSample();
const result = report();
console.log(JSON.stringify(result));

// --- pass / fail -----------------------------------------------------------------------------------------------------
type Check = { name: string; value: number | null; base?: number | null; ok: boolean; note?: string };
const checks: Check[] = [];
checks.push({ name: 'stopped early', value: stopReason ? 1 : 0, ok: !stopReason, note: stopReason || undefined });
checks.push({ name: 'error rate (max 1%)', value: result.errorRate, ok: result.errorRate <= 0.01 });
checks.push({ name: 'restarts', value: restarts, ok: restarts === 0 });
checks.push({ name: `actions played (min ${minActions})`, value: actions, ok: actions >= minActions });
/** lower is better; `floor` is the absolute slack under which a change is noise; with `limits`, a value fails only
 * over `limits.min` and the regression, or over `limits.max` outright (whatever the baseline) */
const compared: [string, (r: typeof result) => number | null | undefined, number, { min: number; max: number }?][] = [
  ['server action p95 (ms)', (r) => r.server.actionP95Ms, 5],
  ['server message p95 (ms)', (r) => r.server.messageP95Ms, 5],
  ['AI decision p95 (ms)', (r) => r.server.aiDecisionP95Ms, 50],
  ['event loop p99 median (ms)', (r) => r.server.eventLoopP99MedianMs, 10, { min: 50, max: 100 }],
  ['event loop p99 max (ms)', (r) => r.server.eventLoopP99MaxMs, Infinity, { min: Infinity, max: 250 }],
  ['RSS max (MB)', (r) => r.server.rssMaxMb, 32],
  ['CPU avg (cores)', (r) => r.server.cpuAvgCores, 0.05],
];
const baselineFile = arg('baseline');
let baseline: typeof result | null = null;
if (baselineFile)
  try {
    baseline = JSON.parse(readFileSync(baselineFile, 'utf8')).result;
  } catch {
    console.error(`No baseline at ${baselineFile}: nothing to compare.`);
  }
for (const [name, get, floor, limits] of compared) {
  const value = get(result) ?? null;
  const b = baseline ? (get(baseline) ?? null) : null;
  const regressed = value !== null && b !== null && value > b * (1 + regress / 100) && value - b > floor;
  const ok = limits ? value === null || (value <= limits.max && !(regressed && value > limits.min)) : !regressed;
  checks.push({ name, value, base: b, ok, note: value !== null && b ? `${value >= b ? '+' : ''}${Math.round(((value - b) / b) * 100)}%` : undefined });
}
// the runner's network to staging swings the client-side times by tens of percent from run to run, so they are
// reported (with their change) but only fail outright past a loose band; the server-side times above gate
const informational: [string, (r: typeof result) => number | null | undefined, number][] = [
  ['round trip p50 (ms, info; fail over 1000)', (r) => r.rttMs.p50, 1000],
  ['round trip p95 (ms, info; fail over 2000)', (r) => r.rttMs.p95, 2000],
  ['wait for AI p95 (ms, info; fail over 30000)', (r) => r.waitForOthersMs.p95, 30_000],
];
for (const [name, get, max] of informational) {
  const value = get(result) ?? null;
  const b = baseline ? (get(baseline) ?? null) : null;
  checks.push({ name, value, base: b, ok: value === null || value <= max, note: value !== null && b ? `${value >= b ? '+' : ''}${Math.round(((value - b) / b) * 100)}%` : undefined });
}
// a slower server shows up as fewer actions in the same hold: fail under 80% of the baseline's count
if (baseline?.actions && baseline.minutes === minutes && baseline.players === players && baseline.pairs === pairs) {
  const floor = Math.floor(baseline.actions * 0.8);
  checks.push({
    name: `actions vs baseline (min ${floor})`,
    value: actions,
    base: baseline.actions,
    ok: actions >= floor,
    note: `${Math.round(((actions - baseline.actions) / baseline.actions) * 100)}%`,
  });
}
const pass = checks.every((c) => c.ok);

const writeTo = arg('write-baseline');
if (writeTo) writeFileSync(writeTo, JSON.stringify({ recorded: new Date().toISOString(), regressPercent: regress, result }, null, 2) + '\n');

if (summaryFile) {
  const lines = [
    `### Load test ${pass ? '✅ passed' : '❌ failed'} on \`${running || base}\``,
    `${players} AI players (${mix.join(', ')}, ${seats} seats), ${pairs} human pair(s), ${minutes} min hold; ${actions} actions, ${started} matches, ${errors} errors, ${restarts} restarts` +
      (baseline ? `; baseline \`${baseline.version}\`, fail over +${regress}%` : '; no baseline'),
    '',
    '| check | value | baseline | change | |',
    '| --- | --- | --- | --- | --- |',
    ...checks.map((c) => `| ${c.name} | ${c.value ?? 'n/a'} | ${c.base ?? ''} | ${c.note ?? ''} | ${c.ok ? '✅' : '❌'} |`),
    '',
  ];
  appendFileSync(summaryFile, lines.join('\n') + '\n');
}
for (const c of checks.filter((c) => !c.ok)) console.error(`FAIL ${c.name}: ${c.value} (baseline ${c.base ?? '-'}) ${c.note ?? ''}`);
console.error(pass ? 'load test passed' : 'load test failed');
await local?.close();
process.exit(pass ? 0 : 1);
