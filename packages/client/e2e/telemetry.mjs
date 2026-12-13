// Browser telemetry end to end (wiz-war-hml, wiz-war-ydz): the client's spans reach the relay and are forwarded to the
// collector, and the server's spans for the same messages join the client's traces (W3C traceparent in the WebSocket
// envelope). Starts its own fake OTLP collector and game server (the built client must exist: npm run build).
// Also checks that with Global Privacy Control on, the SDK is never loaded and nothing is sent.
// Usage: node e2e/telemetry.mjs
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const root = new URL('../../..', import.meta.url).pathname;
const pick = () => 4300 + Math.floor(Math.random() * 600);
const received = { traces: [], metrics: [], logs: [] };
const collector = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const signal = req.url.split('/').pop();
    try {
      received[signal]?.push(JSON.parse(body));
    } catch {
      // not JSON (protobuf): ignore
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
  });
});
const cport = pick();
await new Promise((ok) => collector.listen(cport, '127.0.0.1', ok));
const port = cport + 700;
const server = spawn('npx', ['tsx', 'packages/server/src/main.ts'], {
  cwd: root,
  stdio: 'ignore',
  env: {
    ...process.env,
    PORT: String(port),
    PERSIST: '0',
    AI_DELAY: '100',
    OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${cport}`,
    OTEL_BSP_SCHEDULE_DELAY: '300',
    OTEL_BLRP_SCHEDULE_DELAY: '300',
    OTEL_METRIC_EXPORT_INTERVAL: '60000',
    OTEL_TRACES_SAMPLER: 'parentbased_always_on',
  },
});
const base = `http://localhost:${port}`;
const errors = [];
const done = async (code) => {
  server.kill();
  collector.close();
  await browser?.close();
  process.exit(code);
};
for (let i = 0; i < 60; i++) {
  if (
    await fetch(`${base}/api/health`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  await new Promise((r) => setTimeout(r, 500));
}

/** every span in the received batches: { service, name, traceId, spanId, parentSpanId } */
function spans() {
  const out = [];
  for (const batch of received.traces)
    for (const rs of batch.resourceSpans ?? []) {
      const service = rs.resource?.attributes?.find((a) => a.key === 'service.name')?.value?.stringValue;
      for (const ss of rs.scopeSpans ?? [])
        for (const s of ss.spans ?? []) out.push({ service, name: s.name, traceId: s.traceId?.toLowerCase(), spanId: s.spanId?.toLowerCase(), parentSpanId: (s.parentSpanId ?? '').toLowerCase() });
    }
  return out;
}
const clientMetrics = () =>
  received.metrics.flatMap((b) =>
    (b.resourceMetrics ?? []).filter((r) => r.resource?.attributes?.some((a) => a.value?.stringValue === 'wizwar-client')).flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics.map((m) => m.name))),
  );

const browser = await chromium.launch();
try {
  // 1. telemetry on, every trace sampled
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem('wizwar.telemetry.sample', '1'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const relayed = [];
  page.on('response', (r) => /\/api\/telemetry\//.test(r.url()) && relayed.push(`${r.url().split('/').pop()} ${r.status()} ${r.request().postDataBuffer()?.length ?? 0}B`));
  page.on('requestfailed', (r) => /\/api\/telemetry\//.test(r.url()) && relayed.push(`${r.url().split('/').pop()} failed ${r.failure()?.errorText}`));
  if (process.env.CPU_THROTTLE) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU_THROTTLE) });
  await page.goto(`${base}/?view=2d`);
  await page.waitForFunction(() => window.__wizwarTelemetry?.ready, null, { timeout: 30000 });
  await page.getByLabel('Players').selectOption('2');
  await page.getByLabel('Fill empty seats with').selectOption('casual');
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.locator('svg.board').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1000);
  // send what is batched now (as when the tab is hidden)
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));

  let join = null;
  for (let i = 0; i < 40 && !join; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const all = spans();
    const clientSpans = all.filter((s) => s.service === 'wizwar-client' && /^wizwar\.ui (start|create)$/.test(s.name));
    for (const c of clientSpans) {
      const srv = all.find((s) => s.service !== 'wizwar-client' && s.traceId === c.traceId && s.parentSpanId === c.spanId);
      if (srv) join = { client: c, server: srv };
    }
  }
  const all = spans();
  if (!join)
    errors.push(
      `no server span joined a client span (client: ${
        all
          .filter((s) => s.service === 'wizwar-client')
          .map((s) => s.name)
          .join(', ') || 'none'
      }; server: ${[...new Set(all.filter((s) => s.service !== 'wizwar-client').map((s) => s.name))].join(', ') || 'none'})`,
    );
  else console.log(`✓ ${join.client.name} (${join.client.traceId}/${join.client.spanId}) → server ${join.server.name}`);
  if (!all.some((s) => s.service === 'wizwar-client' && s.name === 'documentLoad')) errors.push('no documentLoad span from the client');
  if (!all.some((s) => s.service === 'wizwar-client' && s.name === 'wizwar.connect')) errors.push('no wizwar.connect span from the client');
  for (let i = 0; i < 20 && !clientMetrics().includes('wizwar.client.connect.duration'); i++) await new Promise((r) => setTimeout(r, 500));
  if (process.env.TELEMETRY_DEBUG) console.log('relay posts:', relayed.join(', '));
  if (!clientMetrics().includes('wizwar.client.connect.duration')) errors.push(`client metrics missing (got: ${clientMetrics().join(', ') || 'none'}; relay posts: ${relayed.join(', ') || 'none'})`);
  await ctx.close();

  // 2. Global Privacy Control: no SDK, nothing sent
  const gpc = await browser.newContext();
  await gpc.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
  const p2 = await gpc.newPage();
  const sent = [];
  p2.on('request', (r) => /telemetrySdk|\/api\/telemetry\//.test(r.url()) && sent.push(r.url()));
  await p2.goto(`${base}/?view=2d`);
  await p2.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
  await p2.waitForTimeout(4000);
  await p2.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await p2.waitForTimeout(500);
  if (sent.length) errors.push(`opted out, but telemetry was loaded or sent: ${sent.join(', ')}`);
  else console.log('✓ GPC: the SDK was not loaded and nothing was sent');
  await gpc.close();
} catch (e) {
  errors.push(String(e?.message ?? e));
}
if (errors.length) {
  console.error('✗ telemetry e2e:\n' + errors.join('\n'));
  await done(1);
}
console.log('✓ telemetry e2e');
await done(0);
