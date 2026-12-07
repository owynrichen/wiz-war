// Animations keep wall time at any display rate and follow the animation speed setting (wiz-war-klv, GitHub #50: on
// a 120 Hz iPhone every clip and effect ran far too fast). The page's requestAnimationFrame is driven at 30, 60 and
// 120 Hz; with the board kept busy (drawn every display frame) the 3D scene clock, which every clip, walk and effect
// reads, must advance at the wall clock times the speed setting. Runs in WebKit on CI's webkit-phone shard.
// Usage: BASE=http://localhost:3000 [BROWSER=webkit] [VIEWPORT=440x796] [RATES=30,60,120] [DEBUG=1] node e2e/frame-timing.mjs
import { contextOptions, launch } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const [vw, vh] = (process.env.VIEWPORT ?? '440x796').split('x').map(Number);
const RATES = (process.env.RATES ?? '30,60,120').split(',').map(Number);
const SPEEDS = { normal: 1, faster: 2 }; // settings.ts ANIM_SPEED
const SAMPLE_MS = 4000;
const TOLERANCE = 0.15;
const browser = await launch();
const errors = [];
const rows = [];

async function measure(hz, speed) {
  const ctx = await browser.newContext(contextOptions({ viewport: { width: vw, height: vh } }));
  await ctx.addInitScript(
    ([hz, speed]) => {
      localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'gameplay.animSpeed': speed } }));
      // a display refreshing at `hz`: callbacks batched per vsync, with that vsync's time
      const queue = new Map();
      let id = 0;
      const step = 1000 / hz;
      const t0 = performance.now();
      const vsync = () => {
        const now = performance.now();
        const next = t0 + Math.ceil((now - t0 + 0.01) / step) * step;
        setTimeout(() => {
          const due = [...queue.entries()];
          queue.clear();
          const t = performance.now();
          for (const [, cb] of due) cb(t);
          if (queue.size) vsync();
          else pending = false;
        }, next - now);
      };
      let pending = false;
      window.requestAnimationFrame = (cb) => {
        queue.set(++id, cb);
        if (!pending) {
          pending = true;
          vsync();
        }
        return id;
      };
      window.cancelAnimationFrame = (h) => queue.delete(h);
    },
    [hz, speed],
  );
  const page = await ctx.newPage();
  // WebKit reports the telemetry upload cut off by closing the context as an access control error
  page.on('pageerror', (e) => !/^ResizeObserver loop|api\/telemetry\//.test(e.message) && errors.push(`${hz} Hz ${speed}: ${e.message}`));
  try {
    await page.goto(`${base}/?view=3d&debug3d`);
    await page.getByLabel('Players').selectOption('2');
    await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
    await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
    await page.locator('.board3d canvas').waitFor({ timeout: 90000 });
    await page.waitForFunction(() => window.__wizwarPace?.scene > 0, null, { timeout: 90000 });
    // busy: drawn every display frame (as while a wizard walks), not at the idle rate. Sampled every 200 ms; a stretch
    // where a battle replay's slow motion (cam.timeScale() below 1) was on doesn't count
    const sample = () =>
      page.evaluate(() => {
        window.__wizwarPace.busyUntil = performance.now() + 60_000;
        return { scene: window.__wizwarPace.scene, wall: window.__wizwarPace.sceneAt, slow: window.__wizwar3d?.cam?.timeScale?.() ?? 1 };
      });
    await page.waitForTimeout(500);
    let scene = 0;
    let wall = 0;
    let prev = await sample();
    for (const end = Date.now() + SAMPLE_MS; Date.now() < end || wall < SAMPLE_MS / 2000;) {
      await page.waitForTimeout(200);
      const cur = await sample();
      if (prev.slow === 1 && cur.slow === 1 && cur.wall > prev.wall) {
        scene += cur.scene - prev.scene;
        if (process.env.DEBUG) console.log(hz, speed, cur.wall - prev.wall, cur.scene - prev.scene);
        wall += (cur.wall - prev.wall) / 1000;
      }
      prev = cur;
      if (Date.now() > end + 20_000) break;
    }
    const ratio = scene / wall;
    const want = SPEEDS[speed];
    rows.push({ hz, speed, ratio: Number(ratio.toFixed(3)), want });
    if (!(Math.abs(ratio - want) <= want * TOLERANCE)) errors.push(`${hz} Hz ${speed}: scene clock ran at ${ratio.toFixed(3)}x wall time, want ${want}x`);
  } catch (e) {
    errors.push(`${hz} Hz ${speed}: ${e.message.split('\n')[0]}`);
  } finally {
    await ctx.close();
  }
}

for (const hz of RATES) await measure(hz, 'normal');
await measure(RATES.at(-1), 'faster');
await browser.close();
console.table(rows);
if (errors.length) {
  console.error(`frame timing: ${errors.length} problem(s)\n${errors.join('\n')}`);
  process.exit(1);
}
console.log('frame timing ok: the scene clock keeps wall time at every display rate and follows the speed setting');
