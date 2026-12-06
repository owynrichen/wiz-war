// Load test (wiz-war-s4v.21.5, docs/architecture/deploy-selfhosted.md#load-testing): N simulated players, each
// signs in as a new guest, starts a match against AI seats, plays like a quick human (one action every --think ms)
// and leaves (conceding) at the end. Reports action round-trip latency (action sent -> state back), AI turn time and errors.
//
//   npx tsx tools/load-test.ts                         # local server in this process, 4 players
//   npx tsx tools/load-test.ts --url http://localhost:3100 --players 8
//   npx tsx tools/load-test.ts --url https://wizwar.owynrichen.com --players 2 --production   # ask Owyn first
//
// Safety limits: production needs --production, at most 6 players (the per-address AI match cap), a ramp of one
// player every --ramp ms (default 10 s), --minutes at most 10, and the run stops early if more than 5% of actions
// fail or the p95 round trip passes --abort-p95 ms (default 3000). Each player is a real guest and match: they show
// in the lobby while running and in the analytics afterwards (name "LoadTest").
import WebSocket from 'ws';

const arg = (k: string, d?: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i < 0 ? d : (process.argv[i + 1] ?? d);
};
const flag = (k: string) => process.argv.includes(`--${k}`);

const url = arg('url');
const production = !!url && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(url);
const players = Number(arg('players', production ? '2' : '4'));
const seats = Number(arg('seats', '4'));
const think = Number(arg('think', '1500'));
const ramp = Number(arg('ramp', production ? '10000' : '2000'));
const minutes = Number(arg('minutes', '3'));
const abortP95 = Number(arg('abort-p95', '3000'));
const style = arg('style', 'tactical');

if (production && !flag('production')) {
  console.error('Refusing to load-test a non-local server without --production (and Owyn’s go-ahead).');
  process.exit(2);
}
if (production && players > 6) {
  console.error('At most 6 players against production (the per-address AI match cap).');
  process.exit(2);
}
if (minutes > 10 || players > 64) {
  console.error('At most 10 minutes and 64 players.');
  process.exit(2);
}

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
const wsUrl = base.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws';

const rtt: number[] = [];
const aiTurns: number[] = [];
let actions = 0;
let errors = 0;
let finished = 0;
let stop = false;
const deadline = Date.now() + minutes * 60_000;

const pct = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
};

function player(n: number) {
  return new Promise<void>((done) => {
    const ws = new WebSocket(wsUrl, { headers: { origin: base!.replace(/\/$/, '') } });
    let matchId = '';
    let sentAt = 0;
    let waitingSince = 0;
    let timer: NodeJS.Timeout | null = null;
    const end = () => {
      if (timer) clearTimeout(timer);
      // leaving a match in play concedes the seat
      if (matchId && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: 'leave' }));
      setTimeout(() => ws.close(1000), 200);
    };
    ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', name: `LoadTest ${n}` })));
    ws.on('close', () => done());
    ws.on('error', () => {
      errors++;
      done();
    });
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'welcome') ws.send(JSON.stringify({ t: 'create', settings: { maxPlayers: seats, aiFill: style, name: `LoadTest ${n}` } }));
      else if (m.t === 'match' && !matchId && m.match?.id) {
        matchId = m.match.id;
        ws.send(JSON.stringify({ t: 'start', matchId }));
      } else if (m.t === 'error') {
        errors++;
        if (flag('verbose')) console.error(JSON.stringify(m));
        if (!matchId) end();
        sentAt = 0;
      } else if (m.t === 'state') {
        if (m.view?.winner || stop || Date.now() > deadline) {
          if (m.view?.winner) finished++;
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
          aiTurns.push(performance.now() - waitingSince);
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

const report = () => ({
  url: base,
  players,
  seats,
  actions,
  errors,
  finished,
  rttMs: { p50: Math.round(pct(rtt, 0.5)), p95: Math.round(pct(rtt, 0.95)), max: Math.round(pct(rtt, 1)) },
  waitForOthersMs: { p50: Math.round(pct(aiTurns, 0.5)), p95: Math.round(pct(aiTurns, 0.95)) },
});

const watchdog = setInterval(() => {
  const r = report();
  console.error(JSON.stringify(r));
  if (actions > 20 && (errors / actions > 0.05 || r.rttMs.p95 > abortP95)) {
    console.error('Stopping early: error rate or p95 round trip over the limit.');
    stop = true;
  }
}, 15_000);

const runs: Promise<void>[] = [];
for (let i = 0; i < players && !stop; i++) {
  runs.push(player(i));
  if (i < players - 1) await new Promise((r) => setTimeout(r, ramp));
}
await Promise.all(runs);
clearInterval(watchdog);
console.log(JSON.stringify(report()));
await local?.close();
process.exit(0);
