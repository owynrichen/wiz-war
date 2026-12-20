// Server and protocol fuzzer (spec 021 WS3, wiz-war-nhll.3; docs/security/protocol-fuzz-2026-12-20.md).
//
// Starts a LOCAL in-memory server in its own process (tools/fuzz/server-child.ts) and attacks its WebSocket protocol and
// HTTP API from this process: malformed, oversized and out-of-order messages, replayed and forged tokens, reconnect
// storms, spectator and invite abuse, match-creation and lobby floods, many concurrent matches, slowloris on WebSocket
// and HTTP, the offline-results replay endpoint and the problem-report endpoints. Event-loop lag and memory of the
// server are sampled throughout. It refuses any target but localhost: there is no --url.
//
//   npx tsx tools/protocol-fuzz.ts --seed 1 --minutes 2                 # all scenarios, share the time
//   npx tsx tools/protocol-fuzz.ts --only malformed,tokens --seed 7     # a short repro
//   npx tsx tools/protocol-fuzz.ts --list
//   options: --seed n  --minutes m (total budget; default 2)  --only a,b  --concurrent n (matches, default 200)
//            --findings file.jsonl (default fuzz-findings.jsonl)  --summary file.md
//
// Two server profiles: `default` (production abuse limits, they must trigger) and `open` (limits raised so a flood
// reaches the handlers instead of being stopped at the door). Each scenario names its profile.
// Health gates: no process exit, no uncaught exception, event-loop p99 over the run <= 50 ms, no stall over 250 ms,
// heap after a forced GC and a quiet period within 10 % of the heap at the start (plus a 20 MB allowance).
// Exit code 0 clean, 1 findings (see the jsonl: seed, scenario, class, severity guess, first line), 2 usage.
import { fork, type ChildProcess } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import WebSocket, { type RawData } from 'ws';
import { PROTOCOL_VERSION } from '../packages/engine/src/protocol.js';
import { RULES_VERSION } from '../packages/engine/src/version.js';

const arg = (k: string, d?: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i < 0 ? d : (process.argv[i + 1] ?? d);
};
const seed = Number(arg('seed', '1'));
const minutes = Number(arg('minutes', '2'));
const concurrent = Number(arg('concurrent', '200'));
const findingsFile = arg('findings', 'fuzz-findings.jsonl')!;
const summaryFile = arg('summary');
const only = arg('only')?.split(',');

// ---- seeded randomness -------------------------------------------------------------------------------------------
function rng(s: number) {
  let a = s >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(seed);
const pick = <T>(a: readonly T[]): T => a[Math.floor(R() * a.length)];
const int = (n: number) => Math.floor(R() * n);
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

// ---- findings ----------------------------------------------------------------------------------------------------
type Class = 'crash' | 'hang' | 'resource' | 'security' | 'rules';
interface Finding {
  seed: number;
  scenario: string;
  class: Class;
  severity: 'P0' | 'P1' | 'P2' | 'P3';
  summary: string;
  detail?: string;
}
const findings: Finding[] = [];
let current = 'setup';
const found = (class_: Class, severity: Finding['severity'], summary: string, detail?: string) => {
  if (findings.some((f) => f.scenario === current && f.summary === summary)) return;
  const f = { seed, scenario: current, class: class_, severity, summary, ...(detail ? { detail: detail.split('\n').slice(0, 6).join('\n') } : {}) };
  findings.push(f);
  appendFileSync(findingsFile, JSON.stringify(f) + '\n');
  console.log(`FINDING ${severity} [${class_}] ${current}: ${summary}`);
};

// ---- the server under test ---------------------------------------------------------------------------------------
interface Sample {
  p99: number;
  max: number;
  heapUsed: number;
  rss: number;
  matches: number;
  guests: number;
  status: Record<string, number>;
  scenario: string;
}
type Profile = 'default' | 'open';
const OPEN = {
  msgRate: 1e6,
  msgBurst: 1e6,
  maxDropped: 1e9,
  connectionsPerIp: 100000,
  newGuestsPerMinute: 1e9,
  matchCreatesPerMinute: 1e9,
  aiMatchesPerGuest: 1e9,
  aiMatchesPerIp: 1e9,
  replaysPerMinute: 1e9,
  replayMissesPerMinute: 1e9,
  reportsPerHour: 1e9,
  reportsTotalPerHour: 1e9,
  clientErrorsPerMinute: 1e9,
  clientErrorsTotalPerMinute: 1e9,
};
class Server {
  child!: ChildProcess;
  port = 0;
  samples: Sample[] = [];
  crashed = '';
  exited = false;
  private gcWaiters: ((m: { heapUsed: number }) => void)[] = [];
  constructor(readonly profile: Profile) {}
  async start() {
    this.child = fork(new URL('./fuzz/server-child.ts', import.meta.url).pathname, [], {
      execArgv: ['--import', 'tsx'],
      env: { ...process.env, FUZZ_LIMITS: JSON.stringify(this.profile === 'open' ? OPEN : {}), AI_DELAY: '50', FUZZ_PORT: '0', FUZZ_GUESTS: arg('guests', '3000') },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    this.child.on('exit', (code, sig) => {
      this.exited = true;
      if (!this.crashed) this.crashed = `server process exited (code ${code}, signal ${sig})`;
    });
    this.child.on('message', (m: any) => {
      if (m.t === 'crash') this.crashed = m.message;
      else if (m.t === 'sample') this.samples.push({ ...m, scenario: current });
      else if (m.t === 'gc') this.gcWaiters.shift()?.(m);
    });
    this.port = await new Promise<number>((ok, bad) => {
      this.child.once('message', function f(m: any) {
        if (m.t === 'ready') ok(m.port);
      });
      this.child.once('exit', () => bad(new Error('server child exited at start')));
    });
  }
  gc() {
    return new Promise<{ heapUsed: number }>((ok) => {
      this.gcWaiters.push(ok);
      this.child.send({ t: 'gc' });
    });
  }
  stop() {
    if (!this.exited) this.child.kill('SIGTERM');
    return new Promise<void>((ok) => (this.exited ? ok() : this.child.once('exit', () => ok())));
  }
  get ws() {
    return `ws://127.0.0.1:${this.port}/ws`;
  }
  get http() {
    return `http://127.0.0.1:${this.port}`;
  }
}

// ---- a client ----------------------------------------------------------------------------------------------------
class Client {
  ws!: WebSocket;
  inbox: any[] = [];
  closed: { code: number } | null = null;
  token = '';
  id = '';
  raw = 0;
  last: Record<string, any> = {};
  constructor(readonly srv: Server) {}
  async open(): Promise<boolean> {
    this.ws = new WebSocket(this.srv.ws);
    this.ws.on('message', (d: RawData) => {
      this.raw++;
      try {
        const m = JSON.parse(String(d));
        this.last[m.t] = m;
        if (this.inbox.length < 200) this.inbox.push(m);
        if (m.t === 'error' && m.msg?.key === 'server.something-went-wrong') unhandled++;
        if (m.t === 'welcome') {
          this.token = m.token;
          this.id = m.guestId;
        }
      } catch {
        found('crash', 'P3', 'server sent a non-JSON message');
      }
    });
    this.ws.on('close', (code) => (this.closed = { code }));
    this.ws.on('error', () => {});
    return new Promise((ok) => {
      this.ws.once('open', () => ok(true));
      this.ws.once('error', () => ok(false));
      this.ws.once('unexpected-response', () => ok(false));
    });
  }
  send(m: unknown) {
    if (this.ws.readyState === 1) this.ws.send(typeof m === 'string' || Buffer.isBuffer(m) ? m : JSON.stringify(m));
  }
  async until(pred: (m: any) => boolean, ms = 4000) {
    const end = Date.now() + ms;
    for (;;) {
      const i = this.inbox.findIndex(pred);
      if (i >= 0) return this.inbox.splice(i, 1)[0];
      if (Date.now() > end || this.closed) return null;
      await sleep(10);
    }
  }
  async auth(token?: string, name = 'Fz') {
    this.send({ t: 'auth', token, name, protocol: PROTOCOL_VERSION });
    return this.until((m) => m.t === 'welcome' || m.t === 'error');
  }
  close() {
    try {
      this.ws.terminate();
    } catch {}
  }
}
let unhandled = 0;
const connect = async (srv: Server, authed = true) => {
  const c = new Client(srv);
  if (!(await c.open())) return null;
  if (authed && !(await c.auth())) return null;
  return c;
};

// ---- the message generator ---------------------------------------------------------------------------------------
const WEIRD: unknown[] = [
  null,
  undefined,
  true,
  false,
  0,
  -1,
  1e308,
  -1e308,
  2 ** 53,
  NaN,
  Infinity,
  '',
  ' ',
  'x'.repeat(5000),
  '\u0000',
  '\u202e',
  '🧙'.repeat(300),
  '__proto__',
  'constructor',
  '../../etc/passwd',
  '<script>alert(1)</script>',
  '%s%s%s',
  '${7*7}',
  [],
  {},
  [[]],
  { __proto__: { polluted: 1 } },
  JSON.parse('{"__proto__":{"polluted":1}}'),
  { constructor: { prototype: { polluted: 1 } } },
  [1, 2, 3],
  { a: { b: { c: {} } } },
];
const deep = (n: number): unknown => {
  let v: unknown = 'x';
  for (let i = 0; i < n; i++) v = i % 2 ? { a: v } : [v];
  return v;
};
const TYPES = ['auth', 'rename', 'create', 'join', 'leave', 'configure', 'start', 'action', 'look', 'lang', 'ready', 'caughtUp', 'draft', 'resync'];
const SETTINGS = () => ({
  name: 'Fuzz',
  maxPlayers: 2 + int(3),
  side: pick(['A', 'B', 'C']),
  schools: null,
  victoryPoints: 2,
  reconnectSeconds: 5,
  disconnectPolicy: pick(['ai', 'forfeit']),
  responseSeconds: 5,
  turnSeconds: 0,
  aiFill: pick(['casual', 'tactical', 'competitive']),
});
function template(t: string, matchId: string): Record<string, unknown> {
  switch (t) {
    case 'auth':
      return { t, token: 'a'.repeat(32), name: 'Zed', protocol: PROTOCOL_VERSION };
    case 'create':
      return { t, settings: SETTINGS() };
    case 'configure':
      return { t, matchId, patch: { settings: { name: 'x', maxPlayers: 3 }, seats: [{ index: 1, seat: 'casual' }] } };
    case 'action':
      return { t, matchId, action: { type: 'endTurn' } };
    case 'look':
      return { t, look: { skin: 1, robe: 2, hat: 3 } };
    case 'rename':
      return { t, name: 'Bob' };
    case 'lang':
      return { t, lang: 'en' };
    case 'draft':
      return { t, matchId, school: 'fire' };
    case 'leave':
      return { t };
    default:
      return { t, matchId };
  }
}
/** One hostile message: a valid template with one field changed, a wholly random value, or raw garbage. */
function mutate(matchId: string): unknown {
  const kind = int(12);
  if (kind === 0) return pick(['', '{', '}', 'null', '[]', '"str"', '123', 'true', '{"t":', '{"t":"auth"', '\u0000', 'undefined', '{"t":1}', '{"t":null}', '{"t":{}}', '{"t":[]}']);
  if (kind === 1) return Buffer.from(Array.from({ length: 1 + int(64) }, () => int(256)));
  if (kind === 2) return pick(WEIRD);
  if (kind === 3) return { t: pick(WEIRD) };
  if (kind === 4) return JSON.stringify(deep(1 + int(4000)));
  if (kind === 5) return JSON.stringify({ t: pick(TYPES), x: deep(1 + int(1500)) });
  const t = pick(TYPES);
  const m = template(t, matchId);
  const keys = Object.keys(m);
  const k = pick(keys);
  switch (kind) {
    case 6:
      delete m[k];
      break;
    case 7:
      m[k] = pick(WEIRD);
      break;
    case 8:
      m[pick(['__proto__', 'constructor', 'toString', 'x'])] = pick(WEIRD);
      break;
    case 9:
      if (m[k] && typeof m[k] === 'object') for (const kk of Object.keys(m[k] as object)) (m[k] as any)[kk] = pick(WEIRD);
      else m[k] = pick(WEIRD);
      break;
    case 10:
      m.traceparent = pick(WEIRD);
      m.tracestate = pick(WEIRD);
      break;
    default:
      m.matchId = pick(WEIRD);
  }
  return m;
}

// ---- scenarios ---------------------------------------------------------------------------------------------------
interface Ctx {
  srv: Server;
  ms: number;
  until: number;
}
/** Start the clock for the attack phase (setup before it doesn't use up the scenario's time). */
const arm = (c: Ctx) => void (c.until = Date.now() + c.ms);
interface Scenario {
  name: string;
  profile: Profile;
  weight: number;
  /** false: the attack is unthrottled by design (open limits), so lag is reported and only a stall over 1 s is a finding */
  strictLag?: boolean;
  desc: string;
  run: (c: Ctx) => Promise<void>;
}
const left = (c: Ctx) => c.until - Date.now();

/** A started AI match for `host`, returns its id (or '' on failure). */
async function aiMatch(host: Client, fill = 'casual'): Promise<string> {
  host.send({ t: 'create', settings: { ...SETTINGS(), maxPlayers: 2, aiFill: fill } });
  const m = await host.until((x) => x.t === 'match' && x.match?.id);
  if (!m) return '';
  host.send({ t: 'start', matchId: m.match.id });
  await host.until((x) => x.t === 'state', 8000);
  return m.match.id;
}

/** Problem reports: with production limits the hourly cap must hold; with open limits the mutated reports reach the parser and store. */
function reportsScenario(name: string, profile: Profile): Scenario {
  return {
    name,
    profile,
    weight: 2,
    desc: 'problem reports: oversized, malformed, attachment abuse, flooding, admin endpoints without a token, guessing public keys',
    async run(c) {
      const g = await connect(c.srv);
      const auth = g ? { Authorization: `Bearer ${g.token}` } : {};
      let stored = 0;
      const stat = new Map<number, number>();
      const cat = ['gameplay', 'rules', 'graphics', 'performance', 'audio', 'connection', 'text', 'other', 'pack'];
      let sent = 0;
      const report = () => {
        // the first few are well-formed (they reach the store and the limits), later ones are mutated
        const r: Record<string, unknown> = {
          category: pick(cat),
          description: 'Fuzz report ' + int(1e6),
          client: { ua: 'fuzz' },
          settings: { a: 1 },
          logs: ['l1', 'l2'],
          errors: [],
          frames: [{ t: 1, ms: 30 }],
          traces: [],
          publish: 'summary',
        };
        if (sent++ < 6) return r;
        const k = pick(Object.keys(r));
        r[k] = pick(WEIRD);
        if (R() < 0.3) r.screenshot = 'data:image/jpeg;base64,' + 'A'.repeat(int(3_000_000));
        if (R() < 0.3) r.attachments = Array.from({ length: int(10) }, () => pick(WEIRD));
        if (R() < 0.2) r.description = 'x'.repeat(int(100_000));
        return r;
      };
      while (left(c) > 0 && !c.srv.crashed) {
        const body = R() < 0.3 ? pick(['{', 'null', '[]']) : JSON.stringify(report());
        const r = await fetch(`${c.srv.http}/api/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(R() < 0.7 ? auth : {}) },
          body,
          signal: AbortSignal.timeout(15000),
        }).catch(() => null);
        if (r) {
          stat.set(r.status, (stat.get(r.status) ?? 0) + 1);
          if (r.status >= 500) found('crash', 'P2', `POST /api/reports answered ${r.status}`);
          if (r.status < 300) stored++;
          await r.arrayBuffer().catch(() => {});
        }
        // admin endpoints without or with a wrong token
        for (const p of ['/api/reports', '/api/reports/1', '/api/reports/session', '/api/analytics']) {
          const a = await fetch(c.srv.http + p, { headers: R() < 0.5 ? { Authorization: 'Bearer wrong' } : {} }).catch(() => null);
          if (a && a.status === 200 && p !== '/api/reports/session') found('security', 'P0', `admin endpoint ${p} answered 200 without a valid token`);
          await a?.arrayBuffer().catch(() => {});
        }
        const k = Array.from({ length: 32 }, () => '0123456789abcdef'[int(16)]).join('');
        const f = await fetch(`${c.srv.http}/api/report-files/${k}/screenshot`).catch(() => null);
        if (f && f.status === 200) found('security', 'P1', 'a random report-file key resolved');
        await f?.arrayBuffer().catch(() => {});
        await sleep(20);
      }
      console.log(`  reports: statuses ${JSON.stringify([...stat])}, ${stored} stored`);
      if (profile === 'default' && stored > 8) found('resource', 'P2', `${stored} reports accepted from one address in a short run (limit 5 an hour)`);
      g?.close();
    },
  };
}

const scenarios: Scenario[] = [
  {
    name: 'malformed',
    profile: 'open',
    strictLag: false,
    weight: 4,
    desc: 'random malformed, mistyped, deep and hostile messages, authed and not, with a real match to point at',
    async run(c) {
      const host = await connect(c.srv);
      const mid = host ? await aiMatch(host) : '';
      const clients = (await Promise.all(Array.from({ length: 8 }, (_, i) => connect(c.srv, i % 2 === 0)))).filter(Boolean) as Client[];
      arm(c);
      while (left(c) > 0 && !c.srv.crashed) {
        for (const cl of clients) {
          if (cl.closed) continue;
          for (let i = 0; i < 20; i++) cl.send(mutate(mid));
        }
        await sleep(20);
        if (host && !host.closed) host.send({ t: 'resync', matchId: mid });
      }
      if (host && mid) {
        // the match must still answer its legitimate player after all that
        host.inbox.length = 0;
        host.send({ t: 'resync', matchId: mid });
        if (!(await host.until((m) => m.t === 'state'))) found('hang', 'P2', 'legit player no longer gets state after malformed fuzzing');
      }
      [host, ...clients].forEach((x) => x?.close());
    },
  },
  {
    name: 'actions',
    profile: 'open',
    strictLag: false,
    weight: 3,
    desc: 'mutated legal actions, actions for other players, stale and out-of-turn actions in a live match',
    async run(c) {
      const host = await connect(c.srv);
      if (!host) return found('hang', 'P2', 'could not connect');
      const mid = await aiMatch(host, 'competitive');
      if (!mid) return found('hang', 'P2', 'could not start an AI match');
      const intruder = await connect(c.srv);
      const spec = await connect(c.srv);
      intruder?.send({ t: 'join', matchId: mid });
      spec?.send({ t: 'join', matchId: mid });
      await sleep(300);
      arm(c);
      let sent = 0;
      while (left(c) > 0 && !c.srv.crashed) {
        const st = host.last.state;
        const acts: any[] = st?.actions ?? [];
        const a: any = acts.length ? structuredClone(pick(acts).action) : { type: 'endTurn' };
        const kind = int(6);
        if (kind === 0)
          for (const k of Object.keys(a))
            if (k !== 'type') a[k] = pick(WEIRD);
            else if (kind === 1) a.type = pick(WEIRD);
            else if (kind === 2) a.playerId = pick(['p0', 'p1', 'p2', '__proto__', 5, null]);
            else if (kind === 3) a[pick(['x', 'to', 'target', 'path', 'cardId', 'n'])] = pick(WEIRD);
        const who = pick([host, host, intruder, spec].filter(Boolean) as Client[]);
        who.send({ t: 'action', matchId: pick([mid, mid, mid, 'nope', '', 'x'.repeat(100)]), action: a });
        if (++sent % 50 === 0) await sleep(10);
        if (sent % 400 === 0) for (const cl of [host, spec, intruder]) if (cl) cl.inbox.length = 0;
      }
      // spectator and intruder must never see a hand, the deck or the rng
      for (const cl of [spec, intruder]) {
        const v = cl?.last.state?.view;
        if (v && (v.players?.some((p: any) => p.hand && p.id !== v.viewer) || v.deck || v.rng)) found('security', 'P0', 'a non-seated viewer received hidden information (hand/deck/rng)');
      }
      [host, intruder, spec].forEach((x) => x?.close());
    },
  },
  {
    name: 'order',
    profile: 'open',
    strictLag: false,
    weight: 1,
    desc: 'out-of-order and duplicate messages: everything before auth, double auth, leave/join/start/configure shuffles',
    async run(c) {
      while (left(c) > 0 && !c.srv.crashed) {
        const cl = new Client(c.srv);
        if (!(await cl.open())) continue;
        const authFirst = R() < 0.4;
        if (authFirst) await cl.auth();
        const mid = cl.last.match?.match?.id ?? 'abc123';
        for (let i = 0; i < 40; i++) cl.send(template(pick(TYPES), mid));
        if (R() < 0.5) cl.send(template('auth', mid));
        if (R() < 0.5) cl.send(template('auth', mid));
        await sleep(30);
        const unauthReplies = cl.inbox.filter((m) => m.t === 'state' || m.t === 'match' || m.t === 'lobby').length;
        if (!authFirst && unauthReplies > 0 && !cl.token) found('security', 'P1', 'unauthenticated socket received game data before auth completed');
        cl.close();
      }
    },
  },
  {
    name: 'tokens',
    profile: 'default',
    weight: 2,
    desc: 'forged, replayed, oversized and truncated tokens; the new-guest limit must trigger',
    async run(c) {
      const a = await connect(c.srv);
      if (!a) return;
      const token = a.token;
      let limited = 0;
      let minted = 0;
      for (let i = 0; i < 40 && left(c) > 0; i++) {
        const cl = new Client(c.srv);
        if (!(await cl.open())) break;
        const forged = pick([token.slice(0, -1) + 'x', token.toUpperCase(), 'f'.repeat(64), 'f'.repeat(65), 'f'.repeat(100000), '', '__proto__', token + token, `${token}\u0000`, 'a'.repeat(32)]);
        cl.send({ t: 'auth', token: forged, name: 'Forger', protocol: PROTOCOL_VERSION });
        const r = await cl.until((m) => m.t === 'welcome' || m.t === 'error', 1500);
        if (r?.t === 'welcome') {
          minted++;
          if (r.guestId === a.id) found('security', 'P0', 'a forged token resumed another guest', forged.slice(0, 8));
          if (r.token === token) found('security', 'P0', 'a forged token received the real token');
        } else if (r?.t === 'error') limited++;
        cl.close();
      }
      if (limited === 0) found('security', 'P2', 'forged-token spam from one address was never rate limited');
      // the real token still resumes the real guest (rotation: it may be rotated, a stale one is "unknown")
      const b = new Client(c.srv);
      await b.open();
      const w = await b.send({ t: 'auth', token, name: 'Real', protocol: PROTOCOL_VERSION });
      const wr = await b.until((m) => m.t === 'welcome' || m.t === 'error');
      if (wr?.t === 'welcome' && wr.guestId !== a.id && minted === 0) found('security', 'P3', 'a valid token did not resume its guest');
      // token replay after the original has been used on a second socket: both sockets are the same guest, never another
      const d = new Client(c.srv);
      await d.open();
      d.send({ t: 'auth', token, name: 'Replay', protocol: PROTOCOL_VERSION });
      const dr = await d.until((m) => m.t === 'welcome' || m.t === 'error');
      if (dr?.t === 'welcome' && dr.guestId !== a.id && dr.guestId === b.id) found('security', 'P0', 'replayed token produced a different guest id inconsistent with the original');
      void w;
      [a, b, d].forEach((x) => x.close());
    },
  },
  {
    name: 'reconnect',
    profile: 'open',
    weight: 3,
    desc: 'reconnect storm: hundreds of auth-resume cycles per second on guests that are in a match',
    async run(c) {
      const guests: { token: string; id: string }[] = [];
      for (let i = 0; i < 20; i++) {
        const g = await connect(c.srv);
        if (!g) continue;
        if (i % 2 === 0) await aiMatch(g);
        guests.push({ token: g.token, id: g.id });
        g.close();
      }
      arm(c);
      let cycles = 0;
      let wrongId = 0;
      const t0 = Date.now();
      const worker = async () => {
        while (left(c) > 0 && !c.srv.crashed) {
          const g = pick(guests);
          const cl = new Client(c.srv);
          if (!(await cl.open())) continue;
          cl.send({ t: 'auth', token: g.token, name: 'Re', protocol: PROTOCOL_VERSION });
          const w = await cl.until((m) => m.t === 'welcome', 3000);
          if (w) {
            if (w.guestId !== g.id) wrongId++;
            g.token = w.token;
          }
          cycles++;
          cl.close();
        }
      };
      await Promise.all(Array.from({ length: 25 }, worker));
      console.log(`  reconnect: ${cycles} cycles, ${Math.round(cycles / ((Date.now() - t0) / 1000))}/s`);
      if (wrongId) found('security', 'P0', `reconnect with a token resumed a different guest ${wrongId} times`);
    },
  },
  {
    name: 'spectators',
    profile: 'open',
    strictLag: false,
    weight: 2,
    desc: 'spectator and invite abuse: join floods on one match, spectators sending actions/configure/start, joining matches that do not exist',
    async run(c) {
      const host = await connect(c.srv);
      if (!host) return;
      const mid = await aiMatch(host);
      const bystanders: Client[] = [];
      let n = 0;
      arm(c);
      while (left(c) > 0 && !c.srv.crashed) {
        for (let i = 0; i < 20; i++) {
          const s = await connect(c.srv);
          if (!s) continue;
          bystanders.push(s);
          s.send({ t: 'join', matchId: mid });
          s.send({ t: 'join', matchId: pick(['', 'zzzzzz', 'x'.repeat(500), '__proto__', mid.toUpperCase()]) });
          s.send({ t: 'action', matchId: mid, action: { type: 'endTurn' } });
          s.send({ t: 'configure', matchId: mid, patch: { settings: { maxPlayers: 4, name: 'pwned' } } });
          s.send({ t: 'start', matchId: mid });
          s.send({ t: 'draft', matchId: mid, school: 'x' });
          n++;
        }
        const d = host.last.match?.match;
        if (d && d.settings?.name === 'pwned') found('security', 'P0', 'a spectator changed host-only match settings');
        // spectators come and go; keep memory bounded on the harness side
        while (bystanders.length > 60) bystanders.shift()!.close();
        await sleep(20);
      }
      // the match is still the host's and still running
      host.inbox.length = 0;
      host.send({ t: 'resync', matchId: mid });
      if (!(await host.until((m) => m.t === 'state'))) found('hang', 'P1', 'host lost its match after a spectator join flood');
      for (const s of bystanders) {
        const v = s.last.state?.view;
        if (v && (v.players?.some((p: any) => p.hand && p.id !== v.viewer) || v.deck || v.rng)) found('security', 'P0', 'a spectator received hidden information');
      }
      console.log(`  spectators: ${n} joined`);
      [host, ...bystanders].forEach((x) => x.close());
    },
  },
  {
    name: 'floods',
    profile: 'open',
    strictLag: false,
    weight: 3,
    desc: 'match-creation and lobby join/leave floods (regression for review H2); a lobby watcher measures broadcast cost',
    async run(c) {
      const watcher = await connect(c.srv);
      const hosts = (await Promise.all(Array.from({ length: 10 }, () => connect(c.srv)))).filter(Boolean) as Client[];
      const ids: string[] = [];
      let creates = 0;
      arm(c);
      watcher?.ws.on('message', () => {});
      const t0 = Date.now();
      while (left(c) > 0 && !c.srv.crashed) {
        for (const h of hosts) {
          h.send({ t: 'create', settings: SETTINGS() });
          h.send({ t: 'leave' });
          creates++;
          const m = h.last.match?.match?.id;
          if (m && ids.length < 200 && !ids.includes(m)) ids.push(m);
          for (let i = 0; i < 3 && ids.length; i++) {
            h.send({ t: 'join', matchId: pick(ids) });
            h.send({ t: 'leave' });
          }
          h.inbox.length = 0;
        }
        if (watcher) watcher.inbox.length = 0;
        await sleep(5);
      }
      const rate = creates / ((Date.now() - t0) / 1000);
      console.log(`  floods: ${creates} creates (${Math.round(rate)}/s)`);
      // the lobby list must not grow without bound after every host left its match
      const r = await fetch(`${c.srv.http}/api/matches`);
      const list: any[] = (await r.json()) as any[];
      if (list.length > 500) found('resource', 'P1', `lobby list holds ${list.length} abandoned matches after a create/leave flood`);
      [watcher, ...hosts].forEach((x) => x?.close());
    },
  },
  {
    name: 'concurrent',
    profile: 'open',
    weight: 4,
    desc: `${concurrent} concurrent AI matches played at once by their hosts`,
    async run(c) {
      const hosts: Client[] = [];
      const setupEnd = Date.now() + 90_000;
      for (let i = 0; i < concurrent && Date.now() < setupEnd && !c.srv.crashed; i += 20) {
        const batch = await Promise.all(
          Array.from({ length: Math.min(20, concurrent - i) }, async () => {
            const h = await connect(c.srv);
            if (h) await aiMatch(h, 'casual');
            return h;
          }),
        );
        hosts.push(...(batch.filter(Boolean) as Client[]));
      }
      arm(c);
      console.log(`  concurrent: ${hosts.length} matches started`);
      let acted = 0;
      let slow = 0;
      while (left(c) > 0 && !c.srv.crashed) {
        for (const h of hosts) {
          const st = h.last.state;
          if (!st?.actions?.length) continue;
          const t = Date.now();
          h.send({ t: 'action', matchId: st.matchId, action: pick(st.actions as any[]).action });
          acted++;
          h.last.state = undefined;
          if (Date.now() - t > 100) slow++;
        }
        await sleep(100);
      }
      console.log(`  concurrent: ${acted} actions`);
      if (hosts.length < concurrent * 0.9) found('resource', 'P2', `only ${hosts.length} of ${concurrent} matches could be started`);
      const stuck = hosts.filter((h) => h.closed).length;
      if (stuck) found('hang', 'P2', `${stuck} host sockets were closed by the server during the concurrent run`);
      void slow;
      hosts.forEach((h) => h.close());
    },
  },
  {
    name: 'limits',
    profile: 'default',
    weight: 2,
    desc: 'production limits trigger: message rate, connections per address, oversized frames, new guests, match creation',
    async run(c) {
      // oversized frame: the socket is closed, the server stays up
      const big = await connect(c.srv);
      big?.send('x'.repeat(20 * 1024));
      await sleep(200);
      if (big && !big.closed) found('resource', 'P2', 'a frame over maxPayload did not close the connection');
      // message flood
      const fl = await connect(c.srv);
      if (fl) {
        for (let i = 0; i < 300; i++) fl.send({ t: 'rename', name: 'a' });
        await sleep(300);
        if (!fl.closed && !fl.inbox.some((m) => m.t === 'error')) found('resource', 'P2', 'a 300-message burst was neither answered with slow-down nor closed');
      }
      // connections per address
      const conns: Client[] = [];
      let refused = 0;
      for (let i = 0; i < 60; i++) {
        const cl = new Client(c.srv);
        if (await cl.open()) conns.push(cl);
        else refused++;
      }
      if (refused === 0) found('resource', 'P1', '60 simultaneous connections from one address were all accepted (connectionsPerIp 20)');
      conns.forEach((x) => x.close());
      big?.close();
      fl?.close();
      await sleep(300);
      // new guests per minute, match creates
      let welcomes = 0;
      for (let i = 0; i < 25; i++) {
        const cl = new Client(c.srv);
        if (!(await cl.open())) {
          await sleep(50);
          continue;
        }
        if ((await cl.auth())?.t === 'welcome') welcomes++;
        cl.close();
      }
      if (welcomes > 12) found('resource', 'P2', `${welcomes} new guests in a minute from one address (limit 10)`);
      const g = await connect(c.srv);
      if (g) {
        let created = 0;
        for (let i = 0; i < 25; i++) {
          g.send({ t: 'create', settings: SETTINGS() });
          g.send({ t: 'leave' });
          await sleep(30);
        }
        created = g.inbox.filter((m) => m.t === 'match').length;
        if (created > 14) found('resource', 'P2', `${created} matches created in seconds by one guest (limit 10 a minute)`);
        g.close();
      }
    },
  },
  {
    name: 'slowloris',
    profile: 'default',
    weight: 3,
    desc: 'slow headers, slow bodies and slow upgrades on raw sockets; a canary request must stay fast',
    async run(c) {
      const socks: net.Socket[] = [];
      const open = () =>
        new Promise<net.Socket>((ok, bad) => {
          const s = net.connect(c.srv.port, '127.0.0.1', () => ok(s));
          s.on('error', () => {});
          s.once('error', bad);
        });
      const N = 400;
      for (let i = 0; i < N; i++) {
        try {
          const s = await open();
          socks.push(s);
          const kind = i % 4;
          if (kind === 0)
            s.write('GET /api/health HTTP/1.1\r\nHost: x\r\nX-A: '); // headers never finish
          else if (kind === 1)
            s.write('POST /api/client-errors HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100000\r\n\r\n{"a"'); // body never finishes
          else if (kind === 2)
            s.write('GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n'); // upgrade never finishes
          else s.write('POST /api/offline/results HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n{"a":\r\n'); // chunked, never ends
        } catch {
          break;
        }
      }
      console.log(`  slowloris: ${socks.length} slow sockets held`);
      // drip a byte at a time on a third of them
      const drip = setInterval(() => {
        for (const s of socks.filter((_, i) => i % 3 === 0)) if (!s.destroyed) s.write('a');
      }, 1000);
      // canary: legitimate requests and sockets while the slow ones sit there
      let worst = 0;
      let failed = 0;
      while (left(c) > 0 && !c.srv.crashed) {
        const t = Date.now();
        try {
          const r = await fetch(`${c.srv.http}/api/health`, { signal: AbortSignal.timeout(5000) });
          if (!r.ok) failed++;
        } catch {
          failed++;
        }
        worst = Math.max(worst, Date.now() - t);
        await sleep(500);
      }
      clearInterval(drip);
      const survivors = socks.filter((s) => !s.destroyed).length;
      console.log(`  slowloris: canary worst ${worst} ms, ${failed} failed, ${survivors}/${socks.length} slow sockets still open at the end`);
      if (failed > 0 || worst > 2000) found('hang', 'P1', `legitimate HTTP requests degraded during slowloris (worst ${worst} ms, ${failed} failures)`);
      // how long the server tolerates a socket that never completes (Node's headersTimeout/requestTimeout default to 60 s / 300 s)
      socks.forEach((s) => s.destroy());
    },
  },
  {
    name: 'http',
    profile: 'default',
    weight: 3,
    desc: 'HTTP fuzz: odd paths, methods, headers and bodies; offline results replay; the reports endpoints; replay and id guessing',
    async run(c) {
      const paths = [
        '/',
        '/api/health',
        '/api/version',
        '/api/matches',
        '/api/matches/abc/replay',
        '/api/matches/../replay',
        '/api/reports',
        '/api/reports/session',
        '/api/reports/x',
        '/api/report-files/' + 'a'.repeat(32) + '/screenshot',
        '/api/offline/packs',
        '/api/offline/results',
        '/api/client-errors',
        '/api/telemetry/v1/traces',
        '/api/analytics',
        '/api/packs',
        '/api/packs/ZZZZ',
        '/api/admin/packs',
        '/metrics',
        '/assets/../package.json',
        '/assets/%2e%2e/package.json',
        '/%00',
        '/%',
        '/static/x.js',
        '/ws',
      ];
      const methods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'];
      const bodies = [
        '',
        '{',
        'null',
        '[]',
        '{"a":1}',
        'x'.repeat(1000),
        JSON.stringify(deep(3000)),
        JSON.stringify({ rulesVersion: 'x', actions: 'x' }),
        JSON.stringify({ title: 'x'.repeat(100000) }),
      ];
      let n = 0;
      let fiveHundreds = 0;
      const recent: string[] = [];
      let rateLimited = 0;
      const stat = new Map<number, number>();
      while (left(c) > 0 && !c.srv.crashed) {
        const p = pick(paths);
        const m = pick(methods);
        const bi = int(bodies.length);
        const t0 = Date.now();
        try {
          const r = await fetch(c.srv.http + p, {
            method: m,
            ...(m === 'GET' || m === 'HEAD'
              ? {}
              : {
                  body: bodies[bi],
                  headers: {
                    'Content-Type': pick(['application/json', 'text/plain', 'application/x-www-form-urlencoded', '']),
                    ...(R() < 0.2 ? { Authorization: `Bearer ${pick(['x', 'a'.repeat(5000), ''])}` } : {}),
                  },
                }),
            signal: AbortSignal.timeout(8000),
          });
          stat.set(r.status, (stat.get(r.status) ?? 0) + 1);
          recent.push(`${m} ${p} #${bi} -> ${r.status} ${Date.now() - t0}ms`);
          if (recent.length > 12) recent.shift();
          if (r.status >= 500 && r.status !== 503) {
            fiveHundreds++;
            found('crash', 'P2', `HTTP ${r.status} for ${m} ${p}`);
          }
          if (r.status === 429) rateLimited++;
          await r.arrayBuffer().catch(() => {});
        } catch (e: any) {
          if (c.srv.crashed) break;
          if (e?.name === 'TimeoutError') found('hang', 'P1', `HTTP ${m} ${p} did not answer in 8 s (body #${bi}, ${bodies[bi].length} bytes)`, recent.join('\n'));
        }
        n++;
      }
      console.log(`  http: ${n} requests, statuses ${JSON.stringify([...stat])}, ${rateLimited} rate limited`);
      void fiveHundreds;
      // path traversal never reads outside the served roots
      for (const p of ['/assets/../package.json', '/assets/%2e%2e/package.json', '/assets/..%2fpackage.json', '/%2e%2e/%2e%2e/etc/passwd']) {
        const r = await fetch(c.srv.http + p).catch(() => null);
        const t = r ? await r.text() : '';
        if (/"workspaces"|root:x:0/.test(t)) found('security', 'P0', `path traversal served a file outside the roots: ${p}`);
      }
    },
  },
  {
    name: 'offline',
    profile: 'default',
    weight: 2,
    desc: 'the offline-results replay endpoint: replayed, oversized, malformed, huge-action-list and parallel posts; canary latency',
    async run(c) {
      const dir = new URL('../packages/server/test/fixtures/golden/', import.meta.url);
      const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8')) as { file: string; kind: string; status?: string; truncated?: boolean }[];
      const finished = index
        .filter((e) => e.kind === 'match' && e.status === 'finished' && !e.truncated)
        .map((e) => ({ ...JSON.parse(readFileSync(new URL(e.file, dir), 'utf8')), rulesVersion: RULES_VERSION }));
      const post = (body: string, headers: Record<string, string> = {}) =>
        fetch(`${c.srv.http}/api/offline/results`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body, signal: AbortSignal.timeout(20000) });
      const base = finished[0];
      const variants = () => [
        JSON.stringify(base),
        JSON.stringify(base),
        JSON.stringify({ ...base, actions: [...(base.actions ?? []), ...(base.actions ?? [])] }),
        JSON.stringify({ ...base, actions: Array.from({ length: 3000 }, () => ({ playerId: 'p0', action: { type: 'endTurn' } })) }),
        JSON.stringify({ ...base, seed: pick(WEIRD) }),
        JSON.stringify({ ...base, config: deep(200) }),
        JSON.stringify({ ...base, rulesVersion: pick([0, -1, 99, NaN, 'x']) }),
        '{"x":"' + 'a'.repeat(300_000) + '"}',
        '{',
      ];
      const stat = new Map<number, number>();
      let worst = 0;
      const canary = (async () => {
        while (left(c) > 0 && !c.srv.crashed) {
          const t = Date.now();
          await fetch(`${c.srv.http}/api/health`, { signal: AbortSignal.timeout(10000) }).catch(() => found('hang', 'P1', 'health check failed while offline results were being replayed'));
          worst = Math.max(worst, Date.now() - t);
          await sleep(200);
        }
      })();
      while (left(c) > 0 && !c.srv.crashed) {
        const batch = await Promise.all(
          Array.from({ length: 8 }, () =>
            post(pick(variants())).then(
              (r) => r.status,
              (e) => (e?.name === 'TimeoutError' ? 0 : -1),
            ),
          ),
        );
        for (const s of batch) stat.set(s, (stat.get(s) ?? 0) + 1);
        await sleep(50);
      }
      await canary;
      console.log(`  offline: statuses ${JSON.stringify([...stat])}, canary worst ${worst} ms`);
      if (stat.get(0)) found('hang', 'P2', `${stat.get(0)} offline result posts got no answer within 20 s`);
      void stat.get(-1); // -1: the server reset the connection (it destroys the request after a 413)
      if ([...stat.keys()].some((s) => s >= 500 && s !== 503)) found('crash', 'P2', `offline results answered ${[...stat.keys()].filter((s) => s >= 500 && s !== 503)}`);
      if (!stat.get(429) && !stat.get(503)) found('resource', 'P2', 'offline results flood was never rate limited');
      if (worst > 1000) found('hang', 'P1', `health check took ${worst} ms while offline results were replayed`);
    },
  },
  reportsScenario('reports', 'default'),
  reportsScenario('reports-open', 'open'),
];

if (arg('list') !== undefined || process.argv.includes('--list')) {
  for (const s of scenarios) console.log(`${s.name.padEnd(12)} ${s.profile.padEnd(8)} ${s.desc}`);
  process.exit(0);
}
const unknown = (only ?? []).filter((n) => !scenarios.some((s) => s.name === n));
if (unknown.length) {
  console.error(`unknown scenario(s): ${unknown.join(', ')}`);
  process.exit(2);
}

// ---- run ---------------------------------------------------------------------------------------------------------
writeFileSync(findingsFile, '');
const chosen = scenarios.filter((s) => !only || only.includes(s.name));
const totalWeight = chosen.reduce((a, s) => a + s.weight, 0);
const budgetMs = minutes * 60_000;
const rows: string[] = [];
let allSamples: Sample[] = [];
console.log(`protocol-fuzz seed=${seed} budget=${minutes} min scenarios=${chosen.map((s) => s.name).join(',')} (local only)`);

// One fresh server per scenario, so lag and heap are attributable to it.
for (const s of chosen) {
  current = s.name;
  const srv = new Server(s.profile);
  await srv.start();
  await sleep(1500);
  const start = (await srv.gc()).heapUsed;
  const ms = Math.max(3000, Math.round((budgetMs * s.weight) / totalWeight));
  console.log(`scenario ${s.name} (${s.profile} limits, ${Math.round(ms / 1000)} s) on 127.0.0.1:${srv.port}: ${s.desc}`);
  const unhandledBefore = unhandled;
  const ctx: Ctx = { srv, ms, until: Date.now() + ms };
  try {
    await Promise.race([s.run(ctx), new Promise((_, bad) => setTimeout(() => bad(new Error('scenario overran by 120 s')), ms + 120_000)), new Promise((ok) => srv.child.once('exit', ok))]);
  } catch (e: any) {
    found('hang', 'P2', `harness scenario failed: ${String(e?.message ?? e)}`, String(e?.stack ?? ''));
  }
  if (srv.crashed) {
    found('crash', 'P0', 'server process died', srv.crashed);
    await srv.stop();
    continue;
  }
  if (unhandled > unhandledBefore) found('crash', 'P2', `${unhandled - unhandledBefore} handler exceptions surfaced as "something went wrong" (an unvalidated input reached the engine)`);
  const mine = srv.samples.slice(2); // the first samples are server start-up
  const worstMax = Math.max(0, ...mine.map((x) => x.max));
  const sorted = mine.map((x) => x.p99).sort((a, b) => a - b);
  const p99 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] : 0;
  const peakHeap = Math.max(0, ...mine.map((x) => x.heapUsed)) / 1048576;
  const peakMatches = Math.max(0, ...mine.map((x) => x.matches));
  const strict = s.strictLag !== false;
  if (worstMax > (strict ? 250 : 1000)) found('hang', worstMax > 2000 ? 'P1' : 'P2', `event loop stalled ${Math.round(worstMax)} ms (limit ${strict ? 250 : 1000})`);
  if (strict && p99 > 50) found('hang', 'P2', `event-loop lag p99 ${p99.toFixed(1)} ms over the scenario (limit 50)`);
  // quiet period: sockets are closed, disconnect timers and AI turns wind down; heap must come back
  const quietFrom = srv.samples.length;
  await sleep(Number(arg('quiet', '8')) * 1000);
  const last = srv.samples[srv.samples.length - 1];
  const e = Math.min((await srv.gc()).heapUsed, (await sleep(500), (await srv.gc()).heapUsed));
  const growth = (e - start) / start;
  const quietLag = Math.max(0, ...srv.samples.slice(quietFrom).map((x) => x.p99));
  if (e - start > 20 * 1048576 && growth > 0.1)
    found(
      'resource',
      'P1',
      `heap did not return to within 10 % after ${s.name}: ${(start / 1048576).toFixed(0)} -> ${(e / 1048576).toFixed(0)} MB (${last?.matches ?? 0} matches and ${last?.guests ?? 0} guests still held)`,
    );
  rows.push(
    `| ${s.name} | ${s.profile} | ${Math.round(ms / 1000)} s | ${p99.toFixed(1)} | ${Math.round(worstMax)} | ${peakHeap.toFixed(0)} | ${peakMatches} | ${(start / 1048576).toFixed(0)} -> ${(e / 1048576).toFixed(0)} (${(growth * 100).toFixed(0)} %) | ${last?.matches ?? 0} / ${last?.guests ?? 0} | ${quietLag.toFixed(1)} |`,
  );
  console.log(
    `  health: lag p99 ${p99.toFixed(1)} ms, max ${Math.round(worstMax)} ms, peak heap ${peakHeap.toFixed(0)} MB, matches ${peakMatches}; after quiet: heap ${(start / 1048576).toFixed(1)} -> ${(e / 1048576).toFixed(1)} MB, ${last?.matches} matches, ${last?.guests} guests ${JSON.stringify(last?.status)}, idle lag p99 ${quietLag.toFixed(1)} ms`,
  );
  allSamples = allSamples.concat(srv.samples);
  await srv.stop();
}

const summary = [
  '## Protocol fuzz run',
  '',
  `seed ${seed}, budget ${minutes} min, local server only.`,
  '',
  '| scenario | profile | time | lag p99 ms | lag max ms | peak heap MB | peak matches | heap MB start -> after quiet | matches / guests left | idle lag p99 ms |',
  '|---|---|---|---|---|---|---|---|---|---|',
  ...rows,
  '',
  `Findings: ${findings.length}`,
  ...findings.map((f) => `- ${f.severity} [${f.class}] ${f.scenario}: ${f.summary}`),
].join('\n');
if (summaryFile) appendFileSync(summaryFile, summary + '\n');
console.log(summary);
process.exit(findings.length ? 1 : 0);
