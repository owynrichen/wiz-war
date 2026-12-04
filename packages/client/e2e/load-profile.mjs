// 3D load timeline (wiz-war-8ew.48): time to the canvas, to its first drawn frame and to interactive (setup done),
// long tasks over 100 ms (with what they were: LoAF scripts where Chrome has them), shader programs built, quality
// drops, and the steady frame time afterwards. GPU=1 runs headed on the real GPU.
// Usage: BASE=http://localhost:3160 GPU=1 node e2e/load-profile.mjs   (PAINT=hybrid|off  RUNS=2  TRACE=path.json)
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3160';
const GPU = !!process.env.GPU;
const browser = await chromium.launch(
  GPU
    ? { headless: false, args: ['--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'] }
    : { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] },
);
const runs = [];
for (let r = 0; r < Number(process.env.RUNS ?? 2); r++) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__long = [];
    window.__frames = [];
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries())
          if (e.duration > 100)
            window.__long.push({
              at: Math.round(e.startTime),
              ms: Math.round(e.duration),
              what: (e.scripts ?? [])
                .slice(0, 2)
                .map((s) => `${s.sourceFunctionName || s.invoker || '?'}@${(s.sourceURL || '').split('/').pop()}`)
                .join(', '),
            });
      }).observe({ type: 'long-animation-frame', buffered: true });
    } catch {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) if (e.duration > 100) window.__long.push({ at: Math.round(e.startTime), ms: Math.round(e.duration) });
      }).observe({ type: 'longtask', buffered: true });
    }
    let last = 0;
    const tick = (t) => {
      if (last) window.__frames.push([Math.round(t), +(t - last).toFixed(1)]);
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const logs = [];
  page.on('console', (m) => /downgrad/i.test(m.text()) && logs.push(m.text()));
  await page.goto(`${base}/?view=3d&debug3d&perf&quality=${process.env.QUALITY ?? 'auto'}${process.env.PAINT ? `&paint=${process.env.PAINT}` : ''}`.replace('&quality=auto', ''));
  await page.getByLabel('Players').selectOption('4');
  await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
  const tracing = process.env.TRACE && r === 0;
  if (tracing) await browser.startTracing(page, { path: process.env.TRACE, screenshots: false, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'gpu', 'v8.execute'] });
  const t0 = await page.evaluate(() => performance.now());
  await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
  await page.locator('.board3d canvas').waitFor({ timeout: 60000 });
  const canvasAt = await page.evaluate(() => performance.now());
  await page.waitForFunction(() => (window.__wizwar3d?.gl?.info.render.frame ?? 0) > 0, null, { timeout: 60000 });
  const firstFrameAt = await page.evaluate(() => performance.now());
  await page
    .locator('.board3d-setup')
    .waitFor({ state: 'detached', timeout: 90000 })
    .catch(() => {});
  const interactiveAt = await page.evaluate(() => performance.now());
  await page.waitForTimeout(12000);
  if (tracing) await browser.stopTracing();
  const steadyFrom = await page.evaluate(() => performance.now());
  await page.waitForTimeout(8000);
  const res = await page.evaluate(
    ({ t0, steadyFrom }) => {
      const dt = window.__frames
        .filter(([t]) => t > steadyFrom)
        .map(([, d]) => d)
        .sort((a, b) => a - b);
      const q = (p) => dt[Math.min(dt.length - 1, Math.floor(p * dt.length))];
      return {
        long: window.__long.filter((l) => l.at >= t0).map((l) => ({ ...l, at: l.at - Math.round(t0) })),
        steady: { median: q(0.5), p95: q(0.95), max: dt[dt.length - 1] },
        loadFrames: window.__frames
          .filter(([t]) => t > t0 && t < steadyFrom)
          .map(([, d]) => d)
          .filter((d) => d > 50).length,
        programs: window.__wizwar3d.gl.info.programs.length,
        look: window.__wizwarPaint?.get() ?? null,
        layer: !!document.querySelector('.board3d.focus-layer'),
      };
    },
    { t0, steadyFrom },
  );
  const run = {
    canvasMs: Math.round(canvasAt - t0),
    firstFrameMs: Math.round(firstFrameAt - t0),
    interactiveMs: Math.round(interactiveAt - t0),
    ...res,
    longOver100: res.long.length,
    longTotalMs: res.long.reduce((a, l) => a + l.ms, 0),
    downgrades: logs,
  };
  runs.push(run);
  console.log(JSON.stringify({ ...run, long: run.long.slice(0, 12) }));
  await ctx.close();
}
await browser.close();
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(runs, null, 2));
