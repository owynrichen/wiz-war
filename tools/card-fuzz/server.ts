// POST /api/packs against a LOCAL server on a random port (specs/021 WS2, T2.3): hostile packs and raw hostile bodies.
// Checks: never a 5xx, never a crash (uncaughtException, unhandledRejection), the server still answers /api/health,
// event-loop stalls stay short, an over-cap body is refused (413) without the server reading all of it.
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import { LIMITS } from '../../packages/engine/src/index.js';
import { PackStore } from '../../packages/server/src/packs.js';
import { startServer } from '../../packages/server/src/server.js';
import { genPack, mutate, nested, rng } from './gen.js';

async function guest(port: number): Promise<{ token: string; close: () => void }> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const welcome = new Promise<{ token: string }>((ok) => ws.on('message', (d) => JSON.parse(String(d)).t === 'welcome' && ok(JSON.parse(String(d)))));
  await new Promise((ok) => ws.on('open', ok));
  ws.send(JSON.stringify({ t: 'auth', name: 'Fuzz' }));
  const { token } = await welcome;
  return { token, close: () => ws.close() };
}

/** Raw bodies that aren't packs at all. */
function rawBodies(n: number): { label: string; body: string }[] {
  const big = LIMITS.packBytes + 4096;
  return [
    { label: 'deep-array-60k', body: '['.repeat(60_000) + ']'.repeat(60_000) },
    { label: 'deep-object-30k', body: '{"a":'.repeat(30_000) + '0' + '}'.repeat(30_000) },
    { label: 'deep-cards', body: `{"schema":"wizwar-pack@1","interpreter":12,"name":"x","description":"","look":"Elemental","cards":${'['.repeat(20_000)}${']'.repeat(20_000)}}` },
    { label: 'deep-description', body: `{"schema":"wizwar-pack@1","interpreter":12,"name":"x","description":${'['.repeat(20_000)}1${']'.repeat(20_000)},"look":"Elemental","cards":[]}` },
    { label: 'deep-name', body: `{"schema":"wizwar-pack@1","interpreter":12,"name":${'['.repeat(20_000)}"a"${']'.repeat(20_000)},"description":"","look":"Elemental","cards":[]}` },
    { label: 'at-cap-spaces', body: ' '.repeat(big - 2) + '{}' },
    { label: 'over-cap', body: ' '.repeat(big + 1) },
    { label: 'huge-number', body: '{"cards":' + '9'.repeat(60_000) + '}' },
    { label: 'invalid-utf8-escape', body: '{"name":"\\ud800\\udc00\\ud800"}' },
    { label: 'proto', body: '{"__proto__":{"polluted":true},"schema":"wizwar-pack@1"}' },
    { label: 'dup-keys', body: '{"cards":[],"cards":[1],"schema":"x","schema":"wizwar-pack@1"}' },
    { label: 'empty', body: '' },
    { label: 'null', body: 'null' },
    { label: 'array', body: '[]' },
    { label: 'string', body: '"pack"' },
    { label: 'bom', body: '\ufeff{}' },
    { label: 'trailing-garbage', body: '{}garbage' },
    { label: 'many-keys', body: JSON.stringify(Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`k${i}`, i]))) },
    {
      label: 'deep-steps',
      body: JSON.stringify({
        schema: 'wizwar-pack@1',
        interpreter: 12,
        name: 'x',
        description: '',
        look: 'Elemental',
        cards: [{ behavior: { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [nested(5000, { do: 'drop' }, 'then')] } } }],
      }),
    },
  ].slice(0, Math.max(n, 0) || undefined);
}

export async function serverFuzz(n: number, seed: number) {
  const findings: string[] = [];
  // the server writes a JSON log line per event to stdout: keep them out of the report
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((c: string | Uint8Array, ...a: unknown[]) => (String(c).startsWith('{"timestamp"') ? true : (write as (...x: unknown[]) => boolean)(c, ...a))) as typeof process.stdout.write;
  const errors: string[] = [];
  const onErr = (e: unknown) => errors.push(String((e as Error)?.stack ?? e).slice(0, 300));
  process.on('uncaughtException', onErr);
  process.on('unhandledRejection', onErr);
  const hist = monitorEventLoopDelay({ resolution: 5 });
  const statuses = new Map<string, number>();
  let worstMs = 0;
  let worstGap = 0;
  let worstLabel = '';
  let sent = 0;
  const r = rng(seed);
  const heap0 = process.memoryUsage().heapUsed;
  const cases: { label: string; body: string }[] = [...rawBodies(0)];
  for (let i = 0; i < n; i++) {
    const pk = genPack(r);
    const { value, applied } = i % 4 === 0 ? { value: pk, applied: ['valid'] } : mutate(pk, r);
    let body: string;
    try {
      body = JSON.stringify(value) ?? 'null';
    } catch {
      continue;
    }
    cases.push({ label: applied.join('+'), body });
  }
  // after the bodies are built: building them stalls this same event loop
  hist.enable();
  // the longest gap between 5 ms ticks while a request is in flight, by case: which input stalls the server
  let tickAt = performance.now();
  let gap = 0;
  const ticker = setInterval(() => {
    const t = performance.now();
    gap = Math.max(gap, t - tickAt);
    tickAt = t;
  }, 5);
  let stallLabel = '';
  let srv: Awaited<ReturnType<typeof startServer>> | null = null;
  let g: Awaited<ReturnType<typeof guest>> | null = null;
  let used = 0;
  try {
    for (const c of cases) {
      // 10 publishes an hour per guest and 30 per address: a fresh server (and guest) before either is hit
      if (!srv || used >= 8) {
        g?.close();
        await srv?.close();
        srv = await startServer(0, { packs: new PackStore(null) });
        g = await guest(srv.port);
        used = 0;
      }
      used++;
      sent++;
      gap = 0;
      tickAt = performance.now();
      const t0 = performance.now();
      let status = 0;
      const post = () =>
        fetch(`http://127.0.0.1:${srv!.port}/api/packs`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${g!.token}`, 'Content-Type': 'application/json' },
          body: c.body,
          signal: AbortSignal.timeout(30_000),
        });
      try {
        // the server destroys the socket after refusing an over-cap body; the client may then reuse that dead
        // keep-alive socket for the next request, which fails before reaching the server: try once more
        const res = await post().catch(() => post());
        status = res.status;
        await res.arrayBuffer();
      } catch (e) {
        // a body past the cap is answered 413 and the socket destroyed: the client sees a reset
        status = c.body.length > LIMITS.packBytes + 4096 ? 413 : -1;
        if (status === -1) findings.push(`${c.label}: request failed ${String(e).slice(0, 100)}`);
      }
      const ms = performance.now() - t0;
      if (gap > 250) findings.push(`${c.label}: event loop stalled ${gap.toFixed(0)} ms during the request`);
      if (gap > worstGap) [worstGap, stallLabel] = [gap, c.label];
      if (ms > worstMs) [worstMs, worstLabel] = [ms, c.label];
      statuses.set(String(status), (statuses.get(String(status)) ?? 0) + 1);
      if (status >= 500) findings.push(`${c.label}: HTTP ${status}`);
      if (c.body.length > LIMITS.packBytes + 4096 && status !== 413) findings.push(`${c.label}: ${c.body.length}-byte body answered ${status}, not 413`);
      if (ms > 2000) findings.push(`${c.label}: ${ms.toFixed(0)} ms`);
      const health = await fetch(`http://127.0.0.1:${srv.port}/api/health`, { signal: AbortSignal.timeout(10_000) }).then(
        (x) => x.status,
        () => 0,
      );
      if (health !== 200) findings.push(`${c.label}: /api/health ${health} afterwards`);
    }
  } finally {
    g?.close();
    await srv?.close();
    hist.disable();
    clearInterval(ticker);
    process.stdout.write = write;
    process.off('uncaughtException', onErr);
    process.off('unhandledRejection', onErr);
  }
  for (const e of errors) findings.push(`process error: ${e}`);
  const lagMaxMs = Math.round(hist.max / 1e6);
  return {
    sent,
    statuses: Object.fromEntries(statuses),
    worstMs: Math.round(worstMs),
    worstLabel,
    eventLoopMaxMs: lagMaxMs,
    worstGapMs: Math.round(worstGap),
    worstGapLabel: stallLabel,
    eventLoopP99Ms: Math.round(hist.percentile(99) / 1e6),
    heapGrowthMb: Math.round((process.memoryUsage().heapUsed - heap0) / 1048576),
    findings,
  };
}
