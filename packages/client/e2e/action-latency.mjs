// Click-to-board latency profile (wiz-war-35n): plays your turns against computer players with the CPU throttled
// and a simulated network round trip, and splits each action's latency into
//   input   – the click or key press to the action leaving the page (input handler work)
//   reply   – the action sent to its state arriving (network round trip plus the server)
//   render  – the state arriving to the next painted frame (the message handler, React and the board)
// which is what wizwar.client.action.duration measures (reply + render), plus `ack`: the click to the first
// painted frame (the local acknowledgement the player sees before the server answers).
// Usage: BASE=http://localhost:3410 node e2e/action-latency.mjs   (VIEW=2d|3d  THROTTLE=4  RTT=80 (ms)  ACTIONS=24
//   VIEWPORT=390x844  BUDGET=1 (fail when the move render p95 is over RENDER_BUDGET_MS, default 250)  TRACE=file.json  OUT=file.json)
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const base = process.env.BASE ?? 'http://localhost:3410';
const view = process.env.VIEW === '3d' ? '3d' : '2d';
const THROTTLE = Number(process.env.THROTTLE ?? 4);
const RTT = Number(process.env.RTT ?? 80);
const ACTIONS = Number(process.env.ACTIONS ?? 24);
const LIMIT = Number(process.env.LIMIT_MS ?? 240_000);
const [vw, vh] = (process.env.VIEWPORT ?? '390x844').split('x').map(Number);
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const browser = await chromium.launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.addInitScript((rtt) => {
  const w = window;
  w.__lat = [];
  w.__loaf = [];
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries())
        if (e.duration > 50)
          w.__loaf.push({
            d: Math.round(e.duration),
            render: Math.round(e.renderStart ? e.startTime + e.duration - e.renderStart : 0),
            scripts: e.scripts.map((x) => `${x.invoker}|${x.sourceFunctionName}@${(x.sourceURL || '').split('/').pop()}:${x.sourceCharPosition} ${Math.round(x.duration)}`).slice(0, 4),
          });
    }).observe({ type: 'long-animation-frame' });
  } catch {}
  let lastInput = 0;
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, (e) => (lastInput = e.timeStamp), true);
  const pending = [];
  const raf2 = (f) => requestAnimationFrame(() => requestAnimationFrame(f));
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    let m = null;
    try {
      m = JSON.parse(data);
    } catch {}
    if (m?.t === 'action') {
      const p = { type: m.action?.type ?? '?', input: lastInput, sent: performance.now() };
      pending.push(p);
      // the first frame painted after the input: what the player sees at once
      raf2(() => (p.ack = performance.now()));
    }
    setTimeout(() => this.readyState === 1 && send.call(this, data), rtt / 2);
  };
  const desc = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage');
  Object.defineProperty(WebSocket.prototype, 'onmessage', {
    configurable: true,
    get: desc.get,
    set(h) {
      desc.set.call(this, (ev) => {
        const raw = performance.now();
        setTimeout(() => {
          let t = null;
          try {
            t = JSON.parse(ev.data).t;
          } catch {}
          const p = t === 'state' || t === 'error' ? pending.shift() : null;
          const recv = performance.now();
          h.call(this, ev);
          if (!p) return;
          const handled = performance.now();
          raf2(() => w.__lat.push({ ...p, raw, recv, handled, painted: performance.now(), error: t === 'error' }));
        }, rtt / 2);
      });
    },
  });
}, RTT);

await page.goto(`${base}/?view=${view}&quality=low`);
await page.getByLabel('Players').selectOption('2');
await page.getByRole('button', { name: 'Create match' }).click();
await page.getByRole('button', { name: 'Start match' }).click();
await page.locator(view === '3d' ? '.board3d canvas' : 'svg.board').waitFor({ timeout: 60000 });
if (view === '3d')
  await page
    .locator('.board3d-setup')
    .waitFor({ state: 'detached', timeout: 120000 })
    .catch(() => {});
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
if (process.env.TRACE) await browser.startTracing(page, { path: process.env.TRACE, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute', 'blink.user_timing'] });

const visible = async (l) => (await l.count()) > 0 && (await l.first().isVisible());
const count = () => page.evaluate(() => window.__lat.length);
// wait for the action's reply to be painted, so each sample is one action on its own
async function settle(before) {
  const end = Date.now() + 10000;
  while (Date.now() < end && (await count()) <= before) await page.waitForTimeout(50);
  await page.waitForTimeout(300);
}
const t0 = Date.now();
let movesThisTurn = 0;
let rng = 7;
const rand = () => (rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
while ((await count()) < ACTIONS && Date.now() - t0 < LIMIT) {
  if (await visible(page.locator('.endgame'))) break;
  const before = await count();
  const prompt = page.locator('.prompt');
  if (await visible(prompt)) {
    const pass = prompt.getByRole('button', { name: /^Pass/ });
    if (await visible(pass)) await pass.click({ timeout: 3000 }).catch(() => {});
    else await page.keyboard.press('Escape');
    await settle(before);
    continue;
  }
  const end = page.getByRole('button', { name: 'End Move & Cast' });
  if (await visible(end)) {
    const mv = page.locator('svg .sq.mv');
    if (movesThisTurn < 3 && view === '2d' && (await mv.count())) {
      await mv
        .nth(Math.floor(rand() * (await mv.count())))
        .click({ force: true, timeout: 3000 })
        .catch(() => {});
      movesThisTurn++;
    } else if (movesThisTurn < 3 && view === '3d') {
      await page.keyboard.press(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][Math.floor(rand() * 4)]);
      movesThisTurn++;
    } else {
      await end.click({ timeout: 3000 }).catch(() => {});
      movesThisTurn = 0;
    }
    await settle(before);
    continue;
  }
  const draw = page.locator('.discard-draw button.primary');
  if (await visible(draw)) {
    await draw
      .first()
      .click({ timeout: 3000 })
      .catch(() => {});
    await settle(before);
    continue;
  }
  await page.waitForTimeout(200);
}
if (process.env.TRACE) await browser.stopTracing();
const lat = (await page.evaluate(() => window.__lat)).filter((x) => !x.error && x.input);
if (process.env.LOAF) for (const l of await page.evaluate(() => window.__loaf)) console.log('loaf', JSON.stringify(l));
await browser.close();

const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => +(s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0).toFixed(0);
  return { n: s.length, p50: q(0.5), p95: q(0.95) };
};
const parts = (xs) => ({
  input: stats(xs.map((x) => x.sent - x.input)),
  ack: stats(xs.filter((x) => x.ack).map((x) => x.ack - x.input)),
  reply: stats(xs.map((x) => x.recv - x.sent)),
  wire: stats(xs.map((x) => x.raw - x.sent)),
  handler: stats(xs.map((x) => x.handled - x.recv)),
  render: stats(xs.map((x) => x.painted - x.recv)),
  metric: stats(xs.map((x) => x.painted - x.sent)),
  total: stats(xs.map((x) => x.painted - x.input)),
});
const byType = {};
for (const x of lat) (byType[x.type] ??= []).push(x);
const report = { view, throttle: THROTTLE, rttMs: RTT, viewport: `${vw}x${vh}`, all: parts(lat), ...Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, parts(v)])) };
console.log(`${view} throttle ${THROTTLE}x rtt ${RTT} ms ${vw}x${vh} (p50/p95 ms)`);
for (const [k, v] of Object.entries(report).filter(([, v]) => typeof v === 'object'))
  console.log(
    `${k.padEnd(12)} n=${String(v.total.n).padEnd(3)} ${Object.entries(v)
      .map(([p, s]) => `${p} ${s.p50}/${s.p95}`)
      .join('  ')}`,
  );
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(report, null, 2));
if (errors.length) {
  console.error(`action-latency: page errors: ${errors.slice(0, 5).join(' | ')}`);
  process.exit(1);
}
if (!lat.length) {
  console.error('action-latency: no actions measured');
  process.exit(1);
}
const budget = Number(process.env.RENDER_BUDGET_MS ?? 250);
const moveRender = parts(byType.move ?? lat).render.p95;
if (process.env.BUDGET && moveRender > budget) {
  console.error(`action-latency: move render p95 ${moveRender} ms is over the ${budget} ms budget`);
  process.exit(1);
}
