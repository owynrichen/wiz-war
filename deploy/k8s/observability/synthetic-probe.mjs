// Synthetic probe of the public site (wiz-war-s4v.21.5, docs/architecture/deploy-selfhosted.md#synthetic-monitoring).
// Runs from the wizwar-synthetic CronJob every 5 minutes with no dependencies (plain node:26). Checks, through
// Cloudflare, the tunnel and Traefik: GET /api/health, GET /api/version, GET / (the client), the cache and security
// headers (smoke-deploy.mjs checkHeaders), and a WebSocket upgrade on /ws offering permessage-deflate that must be
// negotiated and that it closes cleanly (code 1000) without signing in. With METRICS_TOKEN, /api/health?deep=1 (the
// pod's data dir, collector and GitHub). Once every MATCH_EVERY_MINUTES (default 60; 0 = never, 5 = every run) it
// also plays a turn against the AI (smoke-deploy.mjs playMatch): a smoke match, never stored, listed or counted, and
// purged with its guest when it ends. Timings go to the OTel collector as OTLP/JSON gauges when OTLP_ENDPOINT is
// set. Exits 1 when any check fails.
//   node synthetic-probe.mjs https://wizwar.owynrichen.com
// smoke-deploy.mjs sits next to this file in the ConfigMap: a copy of scripts/smoke-deploy.mjs (a test keeps it equal).
import { randomBytes, createHash } from 'node:crypto';
import { connect as tcp } from 'node:net';
import { connect as tls } from 'node:tls';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkHeaders, deepHealth, playMatch } from './smoke-deploy.mjs';

const TIMEOUT_MS = Number(process.env.PROBE_TIMEOUT_MS) || 10_000;

async function http(base, path, check) {
  const t = performance.now();
  const r = await fetch(new URL(path, base), { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'wizwar-synthetic/1' } });
  const body = await r.text();
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  check?.(body);
  return (performance.now() - t) / 1000;
}

/** Open a WebSocket on /ws (RFC 6455 handshake by hand), send a masked close 1000, wait for the server's close. */
export function wsProbe(base, timeoutMs = TIMEOUT_MS) {
  const u = new URL('/ws', base);
  const secure = u.protocol === 'https:';
  const port = Number(u.port) || (secure ? 443 : 80);
  const key = randomBytes(16).toString('base64');
  const accept = createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
  const t = performance.now();
  return new Promise((resolve, reject) => {
    const sock = secure ? tls({ host: u.hostname, port, servername: u.hostname }) : tcp({ host: u.hostname, port });
    const timer = setTimeout(() => fail(new Error('/ws: timed out')), timeoutMs);
    let buf = Buffer.alloc(0);
    let upgraded = false;
    let opened = 0;
    function fail(e) {
      clearTimeout(timer);
      sock.destroy();
      reject(e);
    }
    sock.on('error', fail);
    sock.on(secure ? 'secureConnect' : 'connect', () =>
      sock.write(
        `GET ${u.pathname} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\nSec-WebSocket-Extensions: permessage-deflate; client_max_window_bits\r\nOrigin: ${u.protocol}//${u.host}\r\nUser-Agent: wizwar-synthetic/1\r\n\r\n`,
      ),
    );
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!upgraded) {
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) return;
        const head = buf.subarray(0, end).toString();
        buf = buf.subarray(end + 4);
        if (!/^HTTP\/1\.1 101 /.test(head)) return fail(new Error(`/ws: ${head.split('\r\n')[0]}`));
        if (!head.toLowerCase().includes(`sec-websocket-accept: ${accept.toLowerCase()}`)) return fail(new Error('/ws: bad Sec-WebSocket-Accept'));
        if (!/^sec-websocket-extensions:.*permessage-deflate/im.test(head)) return fail(new Error('/ws: permessage-deflate not negotiated'));
        upgraded = true;
        opened = performance.now();
        // close frame, FIN + opcode 8, masked, payload 1000 (0x03e8) under a zero mask
        sock.write(Buffer.from([0x88, 0x82, 0, 0, 0, 0, 0x03, 0xe8]));
      }
      // skip any data frames the server sent first; done at its close frame
      while (buf.length >= 2) {
        const op = buf[0] & 0x0f;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) [len, off] = [buf.length >= 4 ? buf.readUInt16BE(2) : Infinity, 4];
        else if (len === 127) [len, off] = [buf.length >= 10 ? Number(buf.readBigUInt64BE(2)) : Infinity, 10];
        if (buf.length < off + len) return;
        buf = buf.subarray(off + len);
        if (op === 8) {
          clearTimeout(timer);
          sock.end();
          return resolve({ handshake: (opened - t) / 1000, total: (performance.now() - t) / 1000 });
        }
      }
    });
  });
}

/** Node's built-in WebSocket with the `ws` package's on/send/close shape, for playMatch. */
export class NodeWs {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.extensions = '';
  }
  on(ev, f) {
    if (ev === 'open') this.ws.addEventListener('open', () => ((this.extensions = this.ws.extensions), f()));
    else if (ev === 'message') this.ws.addEventListener('message', (e) => f(e.data));
    else if (ev === 'close') this.ws.addEventListener('close', (e) => f(e.code));
    else if (ev === 'error') this.ws.addEventListener('error', (e) => f(e.error ?? new Error('websocket error')));
  }
  send(d) {
    this.ws.send(d);
  }
  close() {
    if (this.ws.readyState < 2) this.ws.close();
  }
}

/** Whether this run plays the match: the first run in each `everyMinutes` window (cron runs on 5-minute marks). */
export function matchDue(everyMinutes, now = Date.now()) {
  const every = Number(everyMinutes);
  if (!every || every < 0) return false;
  return Math.floor(now / 60_000) % every < 5;
}

const timed = async (f) => {
  const t = performance.now();
  await f();
  return (performance.now() - t) / 1000;
};

/** Run every check; returns per-check seconds (or the error). */
export async function probe(base, { token = '', match = false, matchTimeoutMs = 60_000 } = {}) {
  const out = {};
  const run = async (name, f) => {
    try {
      out[name] = { ok: true, seconds: await f() };
    } catch (e) {
      out[name] = { ok: false, error: String(e?.message ?? e) };
    }
  };
  await run('health', () => http(base, '/api/health', (b) => JSON.parse(b)));
  await run('version', () =>
    http(base, '/api/version', (b) => {
      if (!JSON.parse(b).version) throw new Error('/api/version: no version');
    }),
  );
  await run('client', () =>
    http(base, '/', (b) => {
      if (!b.includes('<div id="root"')) throw new Error('/: no app root');
    }),
  );
  await run('headers', () =>
    timed(async () => {
      const bad = await checkHeaders(base, { staging: /staging/.test(new URL(base).hostname) });
      if (bad.length) throw new Error(bad.join('; '));
    }),
  );
  await run('websocket', async () => (await wsProbe(base)).handshake);
  if (token)
    await run('deep', () =>
      timed(async () => {
        const r = await deepHealth(base, token);
        if (!r.ok) throw new Error(`deep health: ${r.error}`);
      }),
    );
  if (match)
    await run('match', () =>
      timed(async () => {
        const v = await (await fetch(new URL('/api/version', base), { signal: AbortSignal.timeout(TIMEOUT_MS) })).json();
        if (!v.smokeMatches) return; // a server that would store it as a real match is not played against
        const r = await playMatch(base, { WebSocketImpl: NodeWs, requireDeflate: false, timeoutMs: matchTimeoutMs });
        if (!r.ok) throw new Error(`match: ${r.error}`);
      }),
    );
  return out;
}

/** The results as OTLP/JSON gauges wizwar.synthetic.duration (s) and wizwar.synthetic.success, by check. */
export function otlpBody(results, now = Date.now()) {
  const t = String(BigInt(now) * 1_000_000n);
  const pts = (f) =>
    Object.entries(results).flatMap(([check, r]) => (f(r) === undefined ? [] : [{ timeUnixNano: t, asDouble: f(r), attributes: [{ key: 'wizwar.synthetic.check', value: { stringValue: check } }] }]));
  return {
    resourceMetrics: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: 'wizwar-synthetic' } }] },
        scopeMetrics: [
          {
            scope: { name: 'wizwar-synthetic' },
            metrics: [
              { name: 'wizwar.synthetic.duration', unit: 's', description: 'Synthetic check time', gauge: { dataPoints: pts((r) => (r.ok ? r.seconds : undefined)) } },
              { name: 'wizwar.synthetic.success', description: 'Synthetic check passed (1) or failed (0)', gauge: { dataPoints: pts((r) => (r.ok ? 1 : 0)) } },
            ],
          },
        ],
      },
    ],
  };
}

// realpath: a ConfigMap mount is a symlink (/x/f.mjs -> ..data/f.mjs) and import.meta.url is the resolved file
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const base = process.argv[2] || process.env.PROBE_URL;
  if (!base) {
    console.error('usage: node synthetic-probe.mjs <base url>');
    process.exit(2);
  }
  const results = await probe(base, { token: process.env.METRICS_TOKEN ?? '', match: matchDue(process.env.MATCH_EVERY_MINUTES ?? 60) });
  console.log(JSON.stringify({ base, results }));
  if (process.env.OTLP_ENDPOINT)
    try {
      await fetch(new URL('/v1/metrics', process.env.OTLP_ENDPOINT), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(otlpBody(results)),
        signal: AbortSignal.timeout(5000),
      });
    } catch (e) {
      console.error(`metrics push failed: ${e.message}`);
    }
  process.exit(Object.values(results).every((r) => r.ok) ? 0 : 1);
}
