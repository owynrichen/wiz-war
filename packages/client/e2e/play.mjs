// End-to-end smoke test: create a match vs AI in a real browser and play it to the end.
// Usage: BASE=http://localhost:3000 node e2e/play.mjs
// TURNS=n stops after n of your own turns instead of finishing the game (CI's 3D run: finishing a game and
// the replay are covered by the 2D run, and rendering a whole game in software WebGL is slow).
import { CHROMIUM_GL, contextOptions, launch } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT;
const limitMs = Number(process.env.LIMIT_MS ?? 8 * 60_000);
const view = process.env.VIEW === '3d' ? '3d' : '2d';
const maxTurns = Number(process.env.TURNS ?? 0);
// wiz-war-5d9 hang hunt: GPU=1 runs headed on the real GPU, PLAYERS=n (default 3), LONG=file.json records every
// long-animation-frame and longtask over 100 ms (LONG_MS=n for another threshold; with scripts and the game phase), TRACE=file.json a Chrome trace
const GPU = !!process.env.GPU;
const browser = await launch(
  GPU
    ? { headless: false, args: ['--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'] }
    : { args: CHROMIUM_GL },
);
// VIEWPORT=WxH: CI's 3D run uses a smaller window, since software WebGL cost grows with pixel count
const [vw, vh] = (process.env.VIEWPORT ?? '1440x900').split('x').map(Number);
const page = await browser.newPage(contextOptions({ viewport: { width: vw, height: vh } }));
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// not ours: Cloudflare's injected Web Analytics beacon, refused by our CSP on the public hosts (staging-e2e), and
// Chromium ignoring our COOP header on a plain-http origin (the in-cluster staging gate's http://wizwar:3000)
page.on('console', (m) => m.type() === 'error' && !/static\.cloudflareinsights\.com|Cross-Origin-Opener-Policy header has been ignored/.test(m.text()) && errors.push(m.text()));
if (process.env.LONG)
  await page.addInitScript(
    ([glWrap, longMs]) => {
      window.__long = [];
      window.__phase = 'lobby';
      const obs = (type, map) => {
        try {
          new PerformanceObserver((l) => {
            for (const e of l.getEntries()) if (e.duration > longMs) window.__long.push({ type, phase: window.__phase, at: Math.round(e.startTime), ms: Math.round(e.duration), ...map(e) });
          }).observe({ type, buffered: true });
        } catch {}
      };
      obs('long-animation-frame', (e) => ({
        render: Math.round(e.renderStart ? e.startTime + e.duration - e.renderStart : 0),
        scripts: (e.scripts ?? []).slice(0, 4).map((x) => `${x.invoker}|${x.sourceFunctionName}@${(x.sourceURL || '').split('/').pop()}:${x.sourceCharPosition} ${Math.round(x.duration)}`),
      }));
      obs('longtask', (e) => ({ attribution: (e.attribution ?? []).map((a) => a.containerType || a.name).join(',') }));
      // time spent inside WebGL calls, per method, for every frame over 100 ms (sync program links, texture uploads)
      window.__gl = { cur: {}, slow: [], renderer: null };
      // GLWRAP=1: timing every WebGL call costs frame time of its own, so it's opt-in
      for (const C of glWrap ? [window.WebGL2RenderingContext, window.WebGLRenderingContext] : []) {
        if (!C) continue;
        for (const k of Object.getOwnPropertyNames(C.prototype)) {
          const d = Object.getOwnPropertyDescriptor(C.prototype, k);
          if (typeof d.value !== 'function' || k === 'constructor') continue;
          const f = d.value;
          C.prototype[k] = function (...a) {
            if (k === 'shaderSource' && /SHADER_TYPE|FRAGMENT|gl_FragColor|fragColor|pc_fragColor/.test(a[1]) && /void main/.test(a[1]))
              (window.__gl.src ??= []).push(
                `${this === window.__wizwar3d?.gl?.getContext() ? 'main' : (this.canvas?.width ?? '') + 'px'} ${/#define SHADER_NAME (\S+)/.exec(a[1])?.[1] ?? '?'} pl${/NUM_POINT_LIGHTS (\d+)/.exec(a[1])?.[1] ?? '-'} sh${/NUM_POINT_LIGHT_SHADOWS (\d+)/.exec(a[1])?.[1] ?? '-'} ${Math.round(a[1].length / 1000)}k`,
              );
            if (k === 'linkProgram') (window.__gl.links ??= []).push([Math.round(performance.now()), window.__phase, window.__gl.src?.at(-1) ?? '', window.__wizwar3d?.gl?.info.programs?.length ?? 0]);
            const s = performance.now();
            try {
              return f.apply(this, a);
            } finally {
              const g = window.__gl.cur;
              const e = performance.now() - s;
              if (e > 0.05) g[k] = (g[k] ?? 0) + e;
            }
          };
        }
      }
      let last = performance.now();
      const tick = (t) => {
        const dt = t - last;
        last = t;
        const g = window.__gl.cur;
        if (dt > 100) {
          const top = Object.entries(g)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([k, v]) => `${k} ${Math.round(v)}`);
          const glMs = Object.values(g).reduce((a, b) => a + b, 0);
          window.__gl.slow.push({
            phase: window.__phase,
            at: Math.round(t - dt),
            ms: Math.round(dt),
            glMs: Math.round(glMs),
            top,
            src: (window.__gl.src ?? []).slice(0, 8),
            lights: (() => {
              const c = {};
              window.__wizwar3d?.scene?.traverseVisible(
                (o) =>
                  o.isLight &&
                  (c[o.type + (o.castShadow ? '*' : '') + (o.parent?.name === 'light-pads' ? '-pad' : '')] =
                    (c[o.type + (o.castShadow ? '*' : '') + (o.parent?.name === 'light-pads' ? '-pad' : '')] ?? 0) + 1),
              );
              return JSON.stringify(c);
            })(),
            parallel: !!window.__wizwar3d?.gl?.getContext().getExtension('KHR_parallel_shader_compile'),
            programs: window.__wizwar3d?.gl?.info.programs?.length ?? 0,
          });
        }
        window.__gl.cur = {};
        window.__gl.src = [];
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [!!process.env.GLWRAP, Number(process.env.LONG_MS ?? 100)],
  );
const phase = (p) => page.evaluate((p) => ((window.__phase = p), performance.mark(`phase:${p}`)), p).catch(() => {});
await page.goto(`${base}/?view=${view}${process.env.LONG ? '&perf&debug3d' : ''}${process.env.OFFLINE ? '&offline' : ''}`);
await page.getByLabel('Players').selectOption(process.env.PLAYERS ?? '3');
await page.getByLabel('Fill empty seats with').selectOption('competitive');
await page.getByRole('button', { name: 'Create match' }).click();
if (process.env.TRACE)
  await browser.startTracing(page, {
    path: process.env.TRACE,
    screenshots: true,
    categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'gpu', 'v8.execute', 'blink.user_timing'],
  });
const t0 = await page.evaluate(() => performance.now());
await phase('startup');
await page.getByRole('button', { name: 'Start match' }).click();
await page.locator(view === '3d' ? '.board3d canvas' : 'svg.board').waitFor({ timeout: 30000 });
if (view === '3d')
  await page
    .locator('.board3d-setup')
    .waitFor({ state: 'detached', timeout: 90000 })
    .catch(() => {});
const interactiveMs = Math.round((await page.evaluate(() => performance.now())) - t0);
if (view === '3d') {
  // the 3D board must actually render (once unveiled): a drawn board compresses far larger than a blank canvas
  await page.waitForTimeout(1000);
  const png = await page.locator('.board3d canvas').screenshot({ timeout: 90000, animations: 'allow' });
  if (png.length < 100_000) errors.push(`3D board looks blank (${png.length} bytes)`);
}
await phase('game');
const start = Date.now();
let casts = 0;
let moves = 0;
let turns = 0;
let rng = 12345;
const rand = () => (rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

async function visible(locator) {
  return (await locator.count()) > 0 && (await locator.first().isVisible());
}

while (Date.now() - start < limitMs) {
  if (await visible(page.locator('.endgame'))) break;
  if (maxTurns && turns >= maxTurns) break;
  const prompt = page.locator('.prompt');
  if (await visible(prompt)) {
    // the prompt can close between the check and the read
    const title =
      (await prompt
        .locator('h3')
        .textContent({ timeout: 2000 })
        .catch(() => '')) ?? '';
    if (title.startsWith('Respond')) {
      // prompts can close on their own (timers, other players), so in-game clicks never fail the run
      const counters = prompt.locator('.options .menu-item');
      const confirmCounter = prompt.locator('.respond-confirm');
      if (await visible(confirmCounter)) await confirmCounter.click({ timeout: 5000 }).catch(() => {});
      else if ((await counters.count()) && rand() < 0.7)
        await counters
          .first()
          .click({ timeout: 5000 })
          .catch(() => {});
      else
        await prompt
          .getByRole('button', { name: /^Pass/ })
          .click({ timeout: 5000 })
          .catch(() => {});
    } else if (title.startsWith('Discard')) {
      const need = Number(title.match(/\d+/)[0]);
      for (let i = 0; i < need; i++)
        await prompt
          .locator('.card')
          .nth(i)
          .click({ timeout: 5000 })
          .catch(() => {});
      await prompt
        .getByRole('button', { name: /^Discard/ })
        .click({ timeout: 5000 })
        .catch(() => {});
    } else {
      const opts = prompt.locator('.options > *');
      await opts
        .first()
        .click({ timeout: 5000 })
        .catch(() => {});
      const confirm = prompt.getByRole('button', { name: /^Confirm/ });
      if (await visible(confirm)) await confirm.click({ timeout: 5000 }).catch(() => {});
    }
    await page.waitForTimeout(150);
    continue;
  }
  const endBtn = page.getByRole('button', { name: 'End Move & Cast' });
  if (await visible(endBtn)) {
    // try casting a usable card at a highlighted target
    const usable = page.locator('.hand .card.usable');
    if ((await usable.count()) && rand() < 0.6) {
      // the hand can change under us (an opponent's spell, the turn ending): skip and look again
      if (
        !(await usable
          .nth(Math.floor(rand() * (await usable.count())))
          .click({ timeout: 5000 })
          .then(
            () => true,
            () => false,
          ))
      )
        continue;
      await page.waitForTimeout(100);
      // the selected card's actions (wiz-war-830.7.5.6.1.1): "Choose a target" folds it into the turn panel's chip
      const chooseTarget = page.locator('.card-inspect .card-target');
      const targeted = await visible(chooseTarget);
      if (targeted) await chooseTarget.click({ timeout: 5000 }).catch(() => {});
      const targets = !targeted ? page.locator('.no-targets') : view === '3d' ? page.locator('.side .options details .menu-item') : page.locator('svg .sq.hl, svg .edge-hl, svg .wiz.hl, svg .obj.hl');
      const opts = page.locator('.card-inspect .card-action');
      // open the targeted list (a summary click would close it again if it is already open)
      if (view === '3d')
        await page
          .locator('.side .options details')
          .evaluateAll((ds) => ds.forEach((d) => (d.open = true)))
          .catch(() => {});
      if (await targets.count()) {
        // the selection can end under us (the turn ending, an opponent's spell): skip and look again
        if (
          !(await targets
            .nth(Math.floor(rand() * (await targets.count())))
            .click({ force: true, timeout: 5000 })
            .then(
              () => true,
              () => false,
            ))
        )
          continue;
        const menu = page.locator('.menu .menu-item');
        if (await visible(menu))
          await menu
            .first()
            .click({ timeout: 5000 })
            .catch(() => {});
        casts++;
      } else if (await opts.count()) {
        await opts
          .first()
          .click({ timeout: 5000 })
          .catch(() => {});
        casts++;
      } else await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      continue;
    }
    const mv = page.locator('svg .sq.mv');
    if (view === '3d' && rand() < 0.7) {
      // keyboard movement (shared with 2D); illegal directions are simply ignored
      await page.keyboard.press(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][Math.floor(rand() * 4)]);
      moves++;
      await page.waitForTimeout(150);
      continue;
    }
    // the move squares on screen (the 2D board pans; on a phone some lie outside the view, and the stage never scrolls)
    const shown =
      view === '2d'
        ? await mv.evaluateAll((els) =>
            els.flatMap((e, i) => {
              const r = e.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return hit && (hit === e || e.contains(hit) || hit.closest('svg') === e.closest('svg')) && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth ? [i] : [];
            }),
          )
        : [];
    if (view === '2d' && shown.length && rand() < 0.7) {
      await mv
        .nth(shown[Math.floor(rand() * shown.length)])
        .click({ force: true, timeout: 3000 })
        .catch(() => {}); // the set can change under us (the AI or a prompt moves on): a missed click retries
      moves++;
      await page.waitForTimeout(120);
      continue;
    }
    await endBtn.click({ timeout: 5000 }).catch(() => {});
    turns++;
    await page.waitForTimeout(150);
    continue;
  }
  const draw = page.locator('.discard-draw button.primary');
  if (await visible(draw)) {
    // the Draw choices are the top element at their centres, never under the hand (on phones: wiz-war-89z)
    await page.waitForTimeout(400);
    const under = await page.evaluate(() =>
      [...document.querySelectorAll('.discard-draw button')].flatMap((b) => {
        const r = b.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !top || b.contains(top) || top.closest('.overlay, dialog') ? [] : [`${b.textContent} under ${top.className}`];
      }),
    );
    if (under.length) errors.push(`Draw choices at ${vw}x${vh}: ${under.join('; ')}`);
    await draw
      .first()
      .click({ timeout: 5000 })
      .catch(() => {}); // the panel may close as the turn moves on
    await page.waitForTimeout(150);
    continue;
  }
  await page.waitForTimeout(200);
}

const done = await visible(page.locator('.endgame'));
const heading = done ? await page.locator('.endgame h2').textContent() : null;
if (out) await page.screenshot({ path: `${out}/e2e-end.png` });
// a game that never ended (wiz-war-vv9n): print the end of its log to see why
if (!done && !maxTurns) {
  const log = await page
    .locator('.panel.log')
    .first()
    .innerText({ timeout: 2000 })
    .catch(() => '');
  console.log(`unfinished game, last log lines:\n${log.split('\n').slice(-40).join('\n')}`);
}

// Replay: the download serves a valid file, and the viewer can step through the game
let replay = null;
async function dumpLong() {
  if (!process.env.LONG) return;
  const long = await page.evaluate(() => window.__long).catch(() => []);
  const gl = await page
    .evaluate(() => {
      const c = window.__wizwar3d?.gl?.getContext();
      const ext = c?.getExtension('WEBGL_debug_renderer_info');
      return { links: window.__gl.links, renderer: ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null, parallel: !!c?.getExtension('KHR_parallel_shader_compile'), slow: window.__gl?.slow };
    })
    .catch(() => null);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(process.env.LONG, JSON.stringify({ t0, interactiveMs, gl, long }, null, 2));
  return long;
}
await dumpLong();
if (done) await phase('replay');
// offline (the in-browser host, specs/017-offline-play): the replay comes from IndexedDB, not the server
if (done && process.env.OFFLINE)
  try {
    await page.getByRole('button', { name: 'Watch replay' }).click();
    await page.locator('.replay-controls').waitFor();
    replay = { offline: true, end: await page.locator('.replay-controls').innerText() };
  } catch (e) {
    errors.push(`offline replay: ${e.message.split('\n')[0]}`);
  }
else if (done)
  try {
    const href = await page.locator('.endgame a', { hasText: 'Download replay' }).getAttribute('href');
    const rec = await (await page.request.get(new URL(href, base).toString())).json();
    await page.getByRole('button', { name: 'Watch replay' }).click();
    await page.locator('.replay-controls').waitFor();
    const total = rec.actions.length;
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    const played = await page
      .locator('.side .panel .small')
      .filter({ hasText: /^Step / })
      .textContent();
    await page.locator('input[type=range]').fill(String(Math.floor(total / 2)));
    const mid = await page
      .locator('.side .panel .small')
      .filter({ hasText: /^Step / })
      .textContent();
    await page.getByRole('button', { name: 'Last step', exact: true }).click();
    const end = await page
      .locator('.side .panel .small')
      .filter({ hasText: /^Step / })
      .textContent();
    if (out) await page.screenshot({ path: `${out}/e2e-replay.png` });
    const boards = view === '3d' ? 4 : await page.locator('svg.board image').count();
    replay = { total, played, mid, end, boards, format: rec.format };
    if (!end.startsWith(`Step ${total}/${total}`) || boards < 2) errors.push(`replay check failed: ${JSON.stringify(replay)}`);
  } catch (e) {
    errors.push(`replay: ${e.message.split('\n')[0]}`);
  }
// one click on Back to lobby is enough (wiz-war-3e3.7)
let lobbyOneClick = null;
if (done) {
  await page
    .getByRole('button', { name: 'Close', exact: true })
    .first()
    .click({ timeout: 5000 })
    .catch(() => {});
  const back = page.getByRole('button', { name: 'Back to lobby' });
  if (await back.isVisible().catch(() => false)) {
    await back.click();
    lobbyOneClick = await page
      .getByRole('button', { name: 'Create match' })
      .waitFor({ timeout: 5000 })
      .then(
        () => true,
        () => false,
      );
    if (!lobbyOneClick) errors.push('Back to lobby needed more than one click');
  }
}
if (process.env.TRACE) await browser.stopTracing().catch(() => {});
if (process.env.LONG) {
  const long = await dumpLong();
  const by = {};
  for (const l of long) (by[`${l.type} ${l.phase}`] ??= []).push(l.ms);
  console.log(JSON.stringify({ interactiveMs, long: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { n: v.length, max: Math.max(...v), total: v.reduce((a, b) => a + b, 0) }])) }));
}
console.log(JSON.stringify({ finished: done, lobbyOneClick, heading, replay, casts, moves, turns, seconds: Math.round((Date.now() - start) / 1000), errors }));
await browser.close();
const enough = maxTurns ? done || (turns >= maxTurns && moves + casts > 0) : done;
if (!enough || errors.length) process.exit(1);
