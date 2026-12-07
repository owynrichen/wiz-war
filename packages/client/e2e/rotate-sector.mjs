// Rotate Sector turns the sector on the board (wiz-war-txh.10), in 2D and 3D, with and without reduced motion: the
// cast starts a spin (a turn, or a crossfade under reduced motion) that plays for its length while board clicks wait,
// then the wizard on the sector stands where the engine moved it (a quarter turn clockwise: (1,1) -> (3,1)).
// Needs a server started with E2E_SCENARIO=<rotate-scenario.json> (tools/e2e-all.mjs does this).
// Usage: BASE=http://localhost:3200 [OUT=dir] [VIEWS=2d,3d] [MOTION=full,reduce] node e2e/rotate-sector.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT;
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
// CI's software GL on 2 CPUs is slow: timeouts scale with E2E_SLOW (3 on CI), and above 1 the CPU is throttled to match
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const views = (process.env.VIEWS ?? '2d,3d').split(',');
const motions = (process.env.MOTION ?? 'full,reduce').split(',');
const browser = await chromium.launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const results = [];
const START = { x: 1, y: 1 };
const END = { x: 3, y: 1 };

async function start(view, motion) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: motion === 'reduce' ? 'reduce' : 'no-preference' });
  page.on('pageerror', (e) => errors.push(`${view}/${motion}: ${e.message}`));
  page.setDefaultTimeout(30000 * SLOW);
  if (SLOW > 1 && !process.env.CI) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: SLOW });
  await page.goto(`${base}/?view=${view}&debug3d${view === '3d' ? '&quality=low' : ''}`);
  await page.getByRole('button', { name: 'Create match' }).click({ timeout: 20000 });
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
  await page.locator('.action-bar .end-turn').waitFor({ timeout: 60000 * SLOW });
  // the board is ready: the 2D svg, or the 3D board with its set-up veil gone
  if (view === '3d') {
    await page.waitForFunction(() => window.__wizwar3d?.cam, null, { timeout: 60000 * SLOW });
    await page.locator('.board3d-veil').waitFor({ state: 'detached', timeout: 120000 * SLOW });
  } else await page.locator('svg.board').waitFor({ timeout: 30000 * SLOW });
  return page;
}

/** Select Rotate Sector and press its first "90° clockwise" action (sector 0, the one the wizard stands on). Under
 * software GL a slow frame can swallow a click or toggle the selection off again: retry until the card has gone. */
async function cast(page) {
  const card = page.locator('.hand .card.usable', { hasText: 'Rotate Sector' });
  await card.first().waitFor({ timeout: 60000 * SLOW });
  // in hand at all (a card waiting on a counter window isn't usable, but it's only gone once cast)
  const held = page.locator('.hand .card', { hasText: 'Rotate Sector' });
  const before = await held.count();
  const action = page.locator('.card-inspect .card-action', { hasText: '90° clockwise' }).first();
  for (let until = Date.now() + 120000; Date.now() < until && (await card.count()) >= before;) {
    if (await action.isVisible().catch(() => false))
      await action
        .click({ timeout: 5000 * SLOW })
        .catch(() => action.dispatchEvent('click', {}, { timeout: 5000 * SLOW }))
        .catch(() => {});
    else
      await card
        .first()
        .click({ timeout: 10000 * SLOW })
        .catch(() => card.first().dispatchEvent('click', {}, { timeout: 5000 * SLOW }))
        .catch(() => {});
    // wait for the panel's action (or the cast) before trying again: a second card click would deselect it
    await Promise.race([
      action.waitFor({ timeout: 4000 * SLOW }),
      page.waitForFunction((n) => [...document.querySelectorAll('.hand .card')].filter((c) => c.textContent.includes('Rotate Sector')).length < n, before, { timeout: 4000 * SLOW }),
    ]).catch(() => {});
  }
  if ((await held.count()) >= before) throw new Error('Rotate Sector could not be cast');
}

/** Where the wizard is drawn: its square on the 2D board, or its live spot on the 3D board. */
async function wizardSquare(page, view) {
  if (view === '3d') {
    const w = await page.evaluate(() => window.__wizwar3d.cam.wizard('s0'));
    return w && { x: Math.floor(w[0]), y: Math.floor(w[2]) };
  }
  return page.evaluate(() => {
    const g = document.querySelector('g[data-player=s0]')?.getBoundingClientRect();
    if (!g) return null;
    const cx = g.left + g.width / 2;
    const cy = g.top + g.height / 2;
    for (const r of document.querySelectorAll('rect[data-sq]')) {
      const b = r.getBoundingClientRect();
      if (cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom) {
        const [x, y] = r.dataset.sq.split(',').map(Number);
        return { x, y };
      }
    }
    return null;
  });
}

for (const view of views)
  for (const motion of motions) {
    const label = `${view}/${motion}`;
    const page = await start(view, motion);
    const r = { view, motion };
    try {
      const before = await wizardSquare(page, view);
      if (before?.x !== START.x || before?.y !== START.y) errors.push(`${label}: the wizard starts at ${JSON.stringify(before)}, not ${JSON.stringify(START)}`);
      // 3D: shader programs before, and long frames from here on (the spin must not recompile or stall)
      if (view === '3d') {
        // once the board has warmed up: the shader count holds still for 3 s
        await page
          .locator('.board3d-veil')
          .waitFor({ state: 'detached', timeout: 120000 })
          .catch(() => {});
        const programs = () => page.evaluate(() => window.__wizwar3d.gl.info.programs?.length ?? 0);
        for (let last = -1, same = 0, until = Date.now() + 60000; same < 3 && Date.now() < until; await page.waitForTimeout(1000)) {
          const n = await programs();
          same = n === last ? same + 1 : 0;
          last = n;
        }
        await page.evaluate(() => {
          window.__spinLong = [];
          new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__spinLong.push([e.startTime, e.duration]))).observe({ type: 'long-animation-frame' });
        });
      }
      if (view === '2d')
        // the 2D board marks a spin on its svg (data-spinning="turn|fade sector quarters"): log its start and end
        await page.evaluate(() => {
          const log = (window.__wizwarSpins = []);
          const svg = document.querySelector('svg.board');
          new MutationObserver(() => {
            const v = svg.getAttribute('data-spinning');
            const open = log.length && log.at(-1).end === undefined;
            if (v && !open) {
              const [kind, sector, quarters] = v.split(' ');
              log.push({ sector: +sector, quarters: +quarters, fade: kind === 'fade', start: performance.now(), frames: 0 });
            } else if (!v && open) log.at(-1).end = performance.now();
          }).observe(svg, { attributes: true, attributeFilter: ['data-spinning'] });
        });
      await cast(page);
      if (view === '3d') {
        r.programsBefore = await page.evaluate(() => window.__wizwar3d.gl.info.programs?.length ?? 0);
        await page.evaluate(() => (window.__progBefore = new Set(window.__wizwar3d.gl.info.programs.map((p) => p.cacheKey))));
      }
      // the opponent holds no counters, so the spell resolves straight away and the spin starts
      await page.waitForFunction(() => (window.__wizwarSpins ?? []).length > 0, null, { timeout: 30000 * SLOW });
      const t0 = Date.now();
      if (view === '2d') {
        const turning = await page.locator(motion === 'reduce' ? 'svg.board .sector-fade' : 'svg.board .sector-spin').count();
        r.turningElements = turning;
        if (!turning) errors.push(`${label}: nothing on the sector animates`);
        const state = (await page.locator('svg.board').getAttribute('data-spinning'))?.split(' ')[0];
        if (state !== (motion === 'reduce' ? 'fade' : 'turn')) errors.push(`${label}: the board says it is ${state}`);
      }
      if (out && motion === 'full') {
        await page.waitForTimeout(view === '3d' ? 500 : 700);
        await page.screenshot({ path: `${out}/${view}-mid-spin.png` });
      }
      await page.waitForFunction(() => window.__wizwarSpins.at(-1).end !== undefined, null, { timeout: 30000 * SLOW });
      const spin = await page.evaluate(() => window.__wizwarSpins.at(-1));
      r.spin = { ...spin, ms: Math.round(spin.end - spin.start) };
      r.waited = Date.now() - t0;
      if (spin.sector !== 0 || spin.quarters !== 1) errors.push(`${label}: turned sector ${spin.sector} by ${spin.quarters} quarters`);
      if (spin.fade !== (motion === 'reduce')) errors.push(`${label}: fade is ${spin.fade} under ${motion} motion`);
      const ms = spin.end - spin.start;
      // the 3D spin runs on the scene clock in wall time (wiz-war-1a8): the crossfade is a short fade, or a few frames
      // where software GL's slow frames hit the per-frame step cap
      if (view === '3d' && motion === 'reduce' ? ms > 1000 && spin.frames > 8 : motion === 'reduce' ? ms > 1000 : ms < 1000)
        errors.push(`${label}: the spin took ${Math.round(ms)} ms (${spin.frames} frames)`);
      if (view === '3d') {
        // the spin's own frames (the cast before it can load a card face, so only frames once it started count)
        r.longFrames = await page.evaluate(({ a, b }) => window.__spinLong.filter(([t, d]) => t + d >= a && t <= b).map(([, d]) => Math.round(d)), { a: spin.start, b: spin.end });
        r.programsAfter = await page.evaluate(() => window.__wizwar3d.gl.info.programs?.length ?? 0);
        r.newPrograms = await page.evaluate(() =>
          window.__wizwar3d.gl.info.programs.filter((p) => !window.__progBefore.has(p.cacheKey)).map((p) => `${p.name}: ${p.cacheKey.replace(/\(s,o\)=>.*$/s, '')}`),
        );
        if (r.programsAfter > r.programsBefore) errors.push(`${label}: the spin compiled ${r.programsAfter - r.programsBefore} shader program(s)`);
        if (r.longFrames.filter((d) => d > 250).length > 0) errors.push(`${label}: frames over 250 ms during the spin (${r.longFrames.join(', ')})`);
      }
      if (view === '3d' && motion === 'full' && spin.frames < 5) errors.push(`${label}: the spin ran only ${spin.frames} frames`);
      await page.waitForTimeout(300);
      const after = await wizardSquare(page, view);
      r.after = after;
      if (after?.x !== END.x || after?.y !== END.y) errors.push(`${label}: the wizard ends at ${JSON.stringify(after)}, not ${JSON.stringify(END)}`);
      if (view === '2d' && (await page.locator('svg.board .sector-spin, svg.board .sector-fade').count())) errors.push(`${label}: the sector still animates after the spin`);
      if (out) await page.screenshot({ path: `${out}/${view}-${motion}-after.png` });
    } catch (e) {
      errors.push(`${label}: ${e.message}`);
    }
    results.push(r);
    await page.close();
  }

await browser.close();
console.log(JSON.stringify(results, null, 2));
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('rotate-sector: ok');
