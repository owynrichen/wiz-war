// Resizing the window during a 3D match never stalls the game (wiz-war-fzqp): the viewport is resized 20 times in a
// burst, like a window being dragged, while it's our move. The 3D render loop must keep drawing, our move must still
// go through, no page error may surface, and no "the board seems slow" offer may appear.
// Needs a server started with E2E_SCENARIO=<camera-scenario.json> (tools/e2e-all.mjs does this): your move comes first.
// REAL_SLOW=1 hides navigator.webdriver so the slow-board detector runs as it does for players (it is off under
// automation; a slow test machine may then offer it from loading alone); LOAF=1 prints the long animation frames. BROWSER=webkit runs it in Safari's engine.
// Usage: BASE=http://localhost:3200 node e2e/resize.mjs
import { contextOptions, launch, WEBKIT } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const t0 = Date.now();
const fail = (msg) => {
  console.error(`resize: ${msg} (after ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  process.exit(1);
};
const LIMIT = Number(process.env.RESIZE_LIMIT_MS ?? 150000);
setTimeout(() => fail(`took longer than the ${LIMIT / 1000} s limit`), LIMIT).unref();

// a Mac has a GPU to hand (Metal); elsewhere (CI) software GL
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const browser = await launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage(contextOptions({ viewport: { width: 1024, height: 700 }, hasTouch: false }));
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
await page.addInitScript((real) => {
  if (real) Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
  window.__loaf = [];
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__loaf.push({ at: Math.round(e.startTime), ms: Math.round(e.duration), block: Math.round(e.blockingDuration ?? 0) });
    }).observe({ type: 'long-animation-frame', buffered: true });
  } catch {
    // not in this browser
  }
}, !!process.env.REAL_SLOW);

try {
  await page.goto(`${base}/?view=3d&debug3d${process.env.QUALITY === 'auto' ? '' : `&quality=${process.env.QUALITY ?? 'low'}`}`);
  await page.getByRole('button', { name: 'Create match' }).click({ timeout: 15000 });
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 15000 });
  await page.waitForFunction(() => window.__wizwar3d?.cam && window.__wizwar3dBoard && window.__wizwarPace, null, { timeout: 60000 });
  await page.locator('.board3d-setup').waitFor({ state: 'detached', timeout: 60000 });
  const myMove = async () => {
    const until = Date.now() + 30000;
    while (Date.now() < until) {
      if (await page.evaluate(() => window.__wizwar3dBoard.moveSquares.length > 0)) return;
      await page.waitForTimeout(250);
    }
    fail('never reached our move phase (is the server running with E2E_SCENARIO?)');
  };
  await myMove();
  const frames = () => page.evaluate(() => window.__wizwarPace.sceneAt);
  const sizes = [
    [1024, 700],
    [900, 640],
    [1280, 800],
    [760, 560],
    [1100, 720],
  ];
  const before = await frames();
  const N = Number(process.env.RESIZES ?? 20);
  // from the first resize event the page sees: a slow test machine may report slowness of its own just before
  await page.evaluate(() => addEventListener('resize', () => (window.__resizeAt ??= Date.now())));
  for (let i = 0; i < N; i++) {
    const [w, h] = sizes[i % sizes.length];
    await page.setViewportSize({ width: w + (i % 3) * 17, height: h - (i % 4) * 11 });
    await page.waitForTimeout(60);
  }
  await page.setViewportSize({ width: 1024, height: 700 });
  const resizeEnd = await page.evaluate(() => Date.now());
  // the render loop draws again once the resizing stops
  const drawn = await page
    .waitForFunction((b) => window.__wizwarPace.sceneAt > b && performance.now() - window.__wizwarPace.sceneAt < 1000, before, { timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  if (!drawn) fail('the 3D board stopped drawing after the resizes');
  const canvas = await page.evaluate(() => {
    const c = document.querySelector('.board3d canvas');
    const r = c.getBoundingClientRect();
    return { css: [Math.round(r.width), Math.round(r.height)], buf: [c.width, c.height] };
  });
  // the drawing buffer follows the final size (no stretched last frame left behind)
  if (Math.abs(canvas.buf[0] / canvas.buf[1] - canvas.css[0] / canvas.css[1]) > 0.05) fail(`canvas buffer ${canvas.buf} doesn't match its size ${canvas.css}`);
  // a turn action still works: walk one square
  await myMove();
  const was = await page.evaluate(() => JSON.stringify(window.__wizwar3dBoard.moveSquares));
  // a walkable square in view and not under the UI, clicked like a player
  const spot = await page.evaluate(() => {
    const { camera } = window.__wizwar3d;
    camera.updateMatrixWorld();
    const c = document.querySelector('.board3d canvas').getBoundingClientRect();
    for (const k of window.__wizwar3dBoard.moveSquares) {
      const [sx, sy] = k.split(',').map(Number);
      const v = new camera.position.constructor(sx + 0.5, 0.02, sy + 0.5).project(camera);
      if (Math.abs(v.x) > 0.85 || Math.abs(v.y) > 0.85 || v.z > 1) continue;
      const x = c.left + ((v.x + 1) / 2) * c.width;
      const y = c.top + ((1 - v.y) / 2) * c.height;
      if (document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y };
    }
    return null;
  });
  if (!spot) fail('no square to walk onto in view after the resizes');
  await page.mouse.click(spot.x, spot.y);
  const moved = await page
    .waitForFunction((w) => JSON.stringify(window.__wizwar3dBoard.moveSquares) !== w, was, { timeout: 15000 })
    .then(
      () => true,
      () => false,
    );
  if (!moved) fail('our move did not go through after the resizes');
  const loaf = await page.evaluate(() => window.__loaf);
  if (process.env.LOAF) console.log(`long frames: ${JSON.stringify(loaf.filter((l) => l.ms > 150))}`);
  // under automation the slow-board check records instead of offering (diagnostics.ts): nothing while resizing
  const { seen, resizeAt } = await page.evaluate(() => ({ seen: window.__wizwarSlowSeen ?? [], resizeAt: window.__resizeAt }));
  const during = seen.filter((s) => s.t >= resizeAt && s.t <= resizeEnd + 1000);
  if (during.length) fail(`the slow-board check fired while resizing: ${JSON.stringify(during)}`);
  if (await page.locator('.ui-toast').filter({ hasText: 'running slowly' }).count()) fail('a "board seems slow" offer appeared from resizing');
  if (await page.locator('.view-hint').count()) fail('the 2D dialog opened from resizing');
  if (errors.length) fail(`page errors: ${errors.slice(0, 5).join(' | ')}`);
  console.log(`resize ok${WEBKIT ? ' (webkit)' : ''}: 20 resizes, board drawing, move went through, ${loaf.length} long frames (max ${Math.max(0, ...loaf.map((l) => l.ms))} ms)`);
} catch (e) {
  fail(e.message);
} finally {
  await browser.close();
}
process.exit(0);
