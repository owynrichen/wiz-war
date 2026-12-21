// Client chaos / monkey test (spec 021 WS4, wiz-war-nhll.4, docs/architecture/client-chaos.md).
// A seeded random mix of taps, keys, drags, wheel, resizes, rotation, 2D/3D switches, background/foreground
// (visibilitychange), WebGL context loss and menu / Library / Workshop / game navigation, during a real game against
// the AI, with detectors for page and console errors, the error boundary, stuck screens, axe violations and heap growth.
// Every action is plain data and is logged; REPLAY=<steps.json> runs a recorded log instead of drawing new actions.
// Usage: BASE=http://localhost:3300 SEED=1 MINUTES=15 SIZE=phone|tablet|desktop [BROWSER=webkit] [OUT=dir] node e2e/chaos.mjs
// Prefer tools/client-chaos.mjs, which starts a local server and runs the matrix. Never point BASE at prod or staging.
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CHROMIUM_GL, WEBKIT, contextOptions, launch } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const seed = Number(process.env.SEED ?? 1);
const minutes = Number(process.env.MINUTES ?? 2);
const SIZES = { phone: [390, 844], tablet: [820, 1180], desktop: [1440, 900] };
const sizeName = process.env.SIZE ?? 'desktop';
const [W, H] = SIZES[sizeName] ?? SIZES.desktop;
const out = process.env.OUT ?? `chaos-out/${WEBKIT ? 'webkit' : 'chromium'}-${sizeName}-${seed}`;
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const STUCK_MS = 30_000 * SLOW;
const AXE_EVERY = Number(process.env.AXE_EVERY ?? 80);
const HEAP_LIMIT = Number(process.env.HEAP_GROWTH ?? 0.5);
// VIEWS=2d never uses the 3D board (to tell a 3D rendering problem from one in the rest of the client)
const VIEWS = process.env.VIEWS === '2d' ? ['2D'] : ['2D', '3D'];
const replay = process.env.REPLAY ? JSON.parse(readFileSync(process.env.REPLAY, 'utf8')) : null;
mkdirSync(out, { recursive: true });

// mulberry32: small, seedable, the same in every Node
let s = seed >>> 0;
const rand = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (n) => Math.floor(rand() * n);
const pick = (a) => a[int(a.length)];
const weighted = (table) => {
  let r = rand() * table.reduce((n, [, w]) => n + w, 0);
  for (const [v, w] of table) if ((r -= w) < 0) return v;
  return table[0][0];
};

const findings = [];
const steps = [];
const seen = new Set();
let step = 0;
const IGNORE_EXTRA = [];
const IGNORE =
  /static\.cloudflareinsights\.com|Cross-Origin-Opener-Policy header has been ignored|WebSocket is closed before the connection is established|Failed to load resource: net::ERR_(ABORTED|INTERNET_DISCONNECTED)|the server responded with a status of (404|429)/;

// Playwright's Linux WebKit cannot decode the models' textures (wiz-war-y4np; macOS WebKit and real Safari can)
if (WEBKIT && process.platform === 'linux') IGNORE_EXTRA.push(/THREE\.GLTFLoader: Couldn't load texture/);
const browser = await launch({ args: [...CHROMIUM_GL, '--js-flags=--expose-gc'] });
const context = await browser.newContext(contextOptions({ viewport: { width: W, height: H }, hasTouch: sizeName !== 'desktop' }));
const page = await context.newPage();
const cdp = !WEBKIT ? await context.newCDPSession(page) : null;
// WebGL contexts made and still alive, in any browser (JS heap numbers miss GPU memory, and WebKit has no CDP)
await context.addInitScript(() => {
  const made = new Set();
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const gl = get.call(this, kind, ...rest);
    if (gl && /webgl/.test(String(kind))) made.add(new WeakRef(this));
    return gl;
  };
  window.__glStats = () => {
    let live = 0;
    for (const r of made) {
      const c = r.deref();
      if (c?.isConnected) live++;
      else if (!c) made.delete(r);
    }
    return { created: made.size, live, nodes: document.getElementsByTagName('*').length };
  };
});
const TRACE = process.env.TRACE !== '0';
if (TRACE) await context.tracing.start({ screenshots: true, snapshots: false, sources: false }).catch(() => {});

async function finding(cls, severity, msg, key = `${cls}:${msg.slice(0, 120)}`) {
  if (seen.has(key)) return;
  seen.add(key);
  const id = findings.length + 1;
  const f = { id, class: cls, severity, msg, seed, browser: WEBKIT ? 'webkit' : 'chromium', size: sizeName, step, url: page.url(), lastSteps: steps.slice(-40) };
  findings.push(f);
  console.log(`FINDING #${id} [${cls}/${severity}] step ${step}: ${msg}`);
  await page.screenshot({ path: `${out}/finding-${id}.png`, timeout: 5000 }).catch(() => {});
  if (TRACE) {
    await context.tracing.stopChunk({ path: `${out}/finding-${id}-trace.zip` }).catch(() => {});
    await context.tracing.startChunk().catch(() => {});
  }
}
// a navigation tears the old page down mid-load: its in-flight chunks and sockets fail noisily (a lazy chunk that
// resolves to nothing, a socket closed before it opened), which is not a finding
let quietUntil = 0;
// the browser's own benign notice (an observer callback made another layout change): not an exception in our code
page.on('pageerror', (e) => !/ResizeObserver loop/.test(e.message) && Date.now() >= quietUntil && void finding('crash', 'P1', `pageerror: ${e.message}`.slice(0, 400)));
page.on('console', (m) => {
  if (Date.now() < quietUntil) return;
  // axe-core makes a <base> element to resolve stylesheet URLs, which our CSP (base-uri 'none') refuses: its noise, not the app's
  if (m.type() === 'error' && !IGNORE.test(m.text()) && !IGNORE_EXTRA.some((r) => r.test(m.text())) && !/base-uri 'none'/.test(m.text()))
    void finding('crash', 'P2', `console error: ${m.text()}`.slice(0, 400));
});
page.on('crash', () => void finding('crash', 'P1', 'the page process crashed'));

const settle = (ms) => page.waitForTimeout(ms);
const inGame = () =>
  page
    .locator('svg.board, .board3d canvas')
    .first()
    .isVisible()
    .catch(() => false);

// the interactive elements the monkey may tap, with the point that hits each
const targets = () =>
  page
    .evaluate(() => {
      const sel = 'button, a[href], [role=button], [role=tab], [role=menuitem], input, select, textarea, summary, .card, .menu-item, .ui-edgetab, [tabindex]:not([tabindex="-1"])';
      const res = [];
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none' || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
        const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2));
        const y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
        const top = document.elementFromPoint(x, y);
        const a = el.closest('a[href]');
        // external links would leave the site under test
        if (a && !a.href.startsWith(location.origin)) continue;
        res.push({
          x: Math.round(x),
          y: Math.round(y),
          hit: !!top && (el === top || el.contains(top) || top.contains(el)),
          name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30),
        });
      }
      return res;
    })
    .catch(() => []);

const KEYS = [
  'Escape',
  'Enter',
  'Space',
  'Tab',
  'Shift+Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Backspace',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'KeyQ',
  'KeyW',
  'KeyE',
  'KeyR',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyF',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Equal',
  'Minus',
  'Slash',
];
const ROUTES = ['/', '/library/cards', '/library/wizards/wizard', '/library/boards/layout-4', '/workshop', '/credits', '/rules'];

// SKIP=resize,rotate,... leaves actions out, to bisect which one provokes a finding
const SKIP = new Set((process.env.SKIP ?? '').split(',').filter(Boolean));
// Playwright's WebKit on Linux freezes after navigation churn, macOS WebKit and Chromium do not (wiz-war-nhll.4.2): there it
// stays on one page unless LINUX_WEBKIT_NAV=1
if (WEBKIT && process.platform === 'linux' && !process.env.LINUX_WEBKIT_NAV) for (const k of ['nav', 'back', 'reload']) SKIP.add(k);
async function draw() {
  const kind = weighted(
    [
      ['tap', 40],
      ['tapAt', 8],
      ['key', 16],
      ['drag', 8],
      ['wheel', 4],
      ['resize', 4],
      ['rotate', 2],
      ['view', 5],
      ['background', 3],
      ['nav', 3],
      ['back', 1],
      ['reload', 0.5],
      ['start', 4],
      ['loseGl', VIEWS.length > 1 ? 1.5 : 0],
      ['multiTouch', sizeName === 'desktop' ? 0 : 2],
      ['wait', 4],
    ].filter(([k]) => !SKIP.has(k)),
  );
  switch (kind) {
    case 'tap': {
      const ts = await targets();
      if (!ts.length) return { t: 'tapAt', x: int(W), y: int(H) };
      const e = pick(ts);
      return { t: 'tapAt', x: e.x, y: e.y, name: e.name };
    }
    case 'tapAt':
      return { t: 'tapAt', x: int(W), y: int(H) };
    case 'key':
      return { t: 'key', key: pick(KEYS) };
    case 'drag':
      return { t: 'drag', x1: int(W), y1: int(H), x2: int(W), y2: int(H), n: 3 + int(12) };
    case 'wheel':
      return { t: 'wheel', x: int(W), y: int(H), dy: int(1200) - 600 };
    case 'resize':
      return { t: 'resize', w: 320 + int(1300), h: 480 + int(700) };
    case 'rotate':
      return { t: 'rotate' };
    default:
      return kind === 'nav' ? { t: 'nav', path: pick(ROUTES) } : kind === 'multiTouch' ? { t: 'multiTouch', x: int(W), y: int(H) } : { t: kind };
  }
}

let size = { w: W, h: H };
async function perform(a) {
  switch (a.t) {
    case 'tapAt':
      return page.mouse.click(a.x, a.y, { delay: 20 });
    case 'key':
      return page.keyboard.press(a.key.replace(/^(Key|Digit)/, ''));
    case 'drag': {
      await page.mouse.move(a.x1, a.y1);
      await page.mouse.down();
      for (let i = 1; i <= a.n; i++) await page.mouse.move(a.x1 + ((a.x2 - a.x1) * i) / a.n, a.y1 + ((a.y2 - a.y1) * i) / a.n);
      return page.mouse.up();
    }
    case 'wheel':
      await page.mouse.move(a.x, a.y);
      return page.mouse.wheel(0, a.dy);
    case 'resize':
      size = { w: a.w, h: a.h };
      return page.setViewportSize({ width: a.w, height: a.h });
    case 'rotate':
      size = { w: size.h, h: size.w };
      return page.setViewportSize({ width: size.w, height: size.h });
    case 'view': {
      // the board view is in the game's Menu panel
      const tab = page.locator('.ui-floating[data-panel=menu] .ui-edgetab');
      if (await tab.count()) await tab.first().evaluate((e) => e.click());
      const want = page.getByRole('button', { name: pick(VIEWS), exact: true });
      await want
        .first()
        .click({ timeout: 2000 })
        .catch(() => {});
      return;
    }
    case 'background':
      // a tab sent to the background and brought back: the page sees visibilitychange, rAF and timers throttle
      await page.evaluate(() => {
        const set = (v) => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' });
          document.dispatchEvent(new Event('visibilitychange'));
          window.dispatchEvent(new Event(v === 'hidden' ? 'pagehide' : 'pageshow'));
          window.dispatchEvent(new Event(v === 'hidden' ? 'blur' : 'focus'));
        };
        set('hidden');
        setTimeout(() => set('visible'), 1500);
      });
      return settle(1800);
    case 'nav':
      return page.goto(base + a.path, { timeout: 30000 });
    case 'back':
      await page.goBack({ timeout: 10000 }).catch(() => {});
      // back from the first page is about:blank, which is not the app
      if (page.url() === 'about:blank') await page.goto(base + '/', { timeout: 30000 });
      return;
    case 'reload':
      return page.reload({ timeout: 30000 });
    case 'start': {
      // from the lobby: create a match against the AI and start it
      const create = page.getByRole('button', { name: 'Create match' });
      if (await create.isVisible().catch(() => false)) {
        await create.click({ timeout: 3000 }).catch(() => {});
        await page
          .getByRole('button', { name: 'Start match' })
          .click({ timeout: 8000 })
          .catch(() => {});
      }
      return;
    }
    case 'loseGl':
      // only a board that was showing can be missing afterwards (a canvas on another page is not the game's)
      // (on /rules or /library the game stays mounted behind the page and is not visible, which is not a lost board)
      if (new URL(page.url()).pathname === '/' && (await page.locator('.board3d canvas').count()) && (await inGame())) {
        await page.evaluate(() => {
          const c = document.querySelector('.board3d canvas');
          const ext = (c?.getContext('webgl2') || c?.getContext('webgl'))?.getExtension('WEBGL_lose_context');
          ext?.loseContext();
          // sometimes the browser gives it back, sometimes it doesn't
          if (Math.random() < 0.5) setTimeout(() => ext?.restoreContext(), 700);
        });
        await settle(1500);
        // the board must still be there in some form (3D restored or the 2D fallback)
        if (
          !(await inGame()) &&
          !(await page
            .locator('.board3d, .endgame, .center')
            .first()
            .isVisible()
            .catch(() => false))
        )
          await finding('crash', 'P1', 'no board after WebGL context loss');
      }
      return;
    case 'multiTouch': {
      // a pinch: touch events with two points (CDP in Chromium; WebKit gets a synthesized TouchEvent)
      if (!cdp) return;
      const p = (x, y, id) => ({ x, y, id });
      const [x, y] = [a.x, a.y];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p(x - 20, y, 1), p(x + 20, y, 2)] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p(x - 60, y, 1), p(x + 60, y, 2)] });
      return cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    case 'wait':
      return settle(300 + int(1200));
  }
}

// a page whose main thread is frozen never answers evaluate(): that is the finding, so every detector call is bounded
const guard = (p, what, ms = 60_000 * SLOW) => {
  let timer;
  return Promise.race([p, new Promise((_, rej) => (timer = setTimeout(() => rej(new Error(`UNRESPONSIVE ${what}`)), ms)))]).finally(() => clearTimeout(timer));
};
let unresponsive = 0;
async function bounded(fn, what) {
  try {
    await guard(fn(), what);
    unresponsive = 0;
  } catch (e) {
    if (!/UNRESPONSIVE/.test(String(e))) return;
    // slow work (axe on a big board) or a frozen main thread? a trivial evaluate tells them apart
    const alive = await guard(
      page.evaluate(() => 1),
      'ping',
      15_000,
    ).then(
      () => true,
      () => false,
    );
    if (alive) {
      await finding('resource', 'P3', `${what} took over ${60 * SLOW} s on ${new URL(page.url()).pathname} (page still responsive)`, `slow:${what}`);
      return;
    }
    await finding('hang', 'P1', `page unresponsive for ${60 * SLOW} s in ${what} (main thread frozen)`, `frozen:${what}`);
    if (++unresponsive >= 2) throw new Error('page stays frozen', { cause: e });
    await page.goto(base + '/', { timeout: 30000 }).catch(() => {});
  }
}

// ---- detectors ----
let lastSig = '';
let lastChange = Date.now();
let blockedSince = 0;
async function checkStuck() {
  const look = () =>
    page
      .evaluate(() => {
        const sel = 'button, a[href], [role=button], [role=tab], input, select, textarea, summary';
        let enabled = 0;
        let reachable = 0;
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          // only controls on screen: one scrolled out of view is not covered, and a scroll gets it back
          if (r.width < 4 || r.height < 4 || el.disabled || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden' || cs.display === 'none') continue;
          enabled++;
          const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
          if (top && (el === top || el.contains(top) || top.contains(el))) reachable++;
        }
        const sig = `${location.pathname}|${document.body.innerText.length}|${document.querySelectorAll('*').length}|${enabled}`;
        return {
          enabled,
          reachable,
          sig,
          crashed:
            !!document.querySelector('[role=alert] button') && /reload/i.test(document.querySelector('[role=alert]')?.textContent ?? '') && document.querySelector('.center[role=alert]') !== null,
        };
      })
      .catch(() => null);
  let probe = await look();
  if (probe && probe.reachable === 0) {
    // a page scrolled past all its controls is not stuck: scroll everything to the top and look again
    await page
      .evaluate(() => {
        scrollTo(0, 0);
        for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0;
      })
      .catch(() => {});
    await settle(300);
    probe = await look();
  }
  if (!probe) return;
  if (probe.crashed) await finding('crash', 'P1', 'the error boundary is showing (app.crashed)', 'boundary');
  if (probe.sig !== lastSig) {
    lastSig = probe.sig;
    lastChange = Date.now();
  }
  // nothing to press, or everything that could be pressed is covered
  if (probe.enabled === 0 || probe.reachable === 0) blockedSince ||= Date.now();
  else blockedSince = 0;
  if (blockedSince && Date.now() - blockedSince > STUCK_MS) {
    // the way out a player has: Escape, then the browser's back
    await page.keyboard.press('Escape').catch(() => {});
    await settle(500);
    const again = await targets();
    if (!again.some((t) => t.hit))
      await finding(
        'hang',
        'P1',
        `stuck screen: ${probe.enabled} controls, ${probe.reachable} reachable for ${Math.round((Date.now() - blockedSince) / 1000)} s (Escape did not help)`,
        `stuck:${new URL(page.url()).pathname}`,
      );
    blockedSince = 0;
  }
  void lastChange;
}

async function axe() {
  try {
    // looping animations never finish: wait only for the finite ones, for at most 3 s
    await page.evaluate(() =>
      Promise.race([
        Promise.all(
          document
            .getAnimations()
            .filter((x) => Number.isFinite(x.effect?.getComputedTiming().endTime))
            .map((x) => x.finished.catch(() => {})),
        ),
        new Promise((r) => setTimeout(r, 3000)),
      ]),
    );
    let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    let bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    if (bad.some((v) => v.id === 'color-contrast')) {
      // contrast is read at one instant: re-check after the fades end
      await settle(1200);
      const again = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      bad = [...bad.filter((v) => v.id !== 'color-contrast'), ...again.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')];
    }
    for (const v of bad)
      await finding(
        'a11y',
        v.impact === 'critical' ? 'P2' : 'P3',
        `axe ${v.id} (${v.impact}) on ${new URL(page.url()).pathname}: ${v.nodes[0]?.target?.join(' ')}`,
        `axe:${v.id}:${new URL(page.url()).pathname}:${v.nodes[0]?.target?.join(' ')}`,
      );
  } catch {
    // the page navigated under axe: try again later
  }
}

const heap = [];
async function sampleGl() {
  const g = await page.evaluate(() => window.__glStats?.()).catch(() => null);
  if (g) gl.push({ t: Math.round((Date.now() - t0) / 1000), step, ...g });
}
const gl = [];
async function sampleHeap() {
  await sampleGl();
  if (!cdp) return;
  try {
    await cdp.send('Performance.enable');
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await cdp.send('Performance.getMetrics');
    const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
    heap.push({ t: Math.round((Date.now() - t0) / 1000), usedMB: +(m.JSHeapUsedSize / 1048576).toFixed(1), nodes: m.Nodes, listeners: m.JSEventListeners, docs: m.Documents });
  } catch {
    // the page is navigating
  }
}
function heapVerdict() {
  if (heap.length < 6) return;
  const n = Math.max(2, Math.floor(heap.length / 5));
  const avg = (a) => a.reduce((x, y) => x + y.usedMB, 0) / a.length;
  const first = avg(heap.slice(0, n));
  const last = avg(heap.slice(-n));
  const growth = (last - first) / first;
  // heap use legitimately rises as the 3D chunk and textures load: only flag a rise that is also large in absolute terms
  if (growth > HEAP_LIMIT && last - first > 30)
    return finding('resource', 'P1', `JS heap grew ${(growth * 100).toFixed(0)} % (${first.toFixed(0)} MB to ${last.toFixed(0)} MB over ${heap.at(-1).t} s)`, 'heap');
}

// ---- run ----
const t0 = Date.now();
await page.goto(`${base}/?view=${pick(VIEWS).toLowerCase()}`, { timeout: 60000 });
if (!SKIP.has('start')) await perform({ t: 'start' });
await settle(1000);
const endAt = t0 + minutes * 60_000;
let nextHeap = Date.now() + 30_000;
let nextChunk = Date.now() + 120_000;
const script = replay ?? null;
while (Date.now() < endAt && (!script || step < script.length)) {
  step++;
  let a;
  try {
    a = script ? script[step - 1] : await guard(draw(), 'draw');
  } catch (e) {
    await finding('hang', 'P1', `page unresponsive choosing an action: ${e.message}`, 'frozen:draw');
    await page.goto(base + '/', { timeout: 30000 }).catch(() => {});
    continue;
  }
  steps.push({ n: step, ...a });
  if (process.env.VERBOSE) console.log(step, JSON.stringify(a));
  try {
    // an action that never returns (a navigation or a click waiting on a frozen page) is itself a hang
    let timer;
    const hung = new Promise((_, rej) => (timer = setTimeout(() => rej(new Error(`HUNG ${a.t}`)), 45_000 * SLOW)));
    if (['nav', 'reload', 'back'].includes(a.t)) quietUntil = Infinity;
    await Promise.race([perform(a), hung]).finally(() => {
      clearTimeout(timer);
      if (quietUntil === Infinity) quietUntil = Date.now() + 3000;
    });
  } catch (e) {
    if (/^Error: HUNG/.test(String(e))) {
      await finding('hang', 'P1', `action never finished: ${JSON.stringify(a)}`, `hung:${a.t}`);
      await page.goto(base + '/', { timeout: 30000 }).catch(() => {});
    }
    // an action can fail because the page changed under it: that is the monkey's normal life, not a finding
    if (/Target (page|closed)|browser has been closed/.test(String(e))) {
      await finding('crash', 'P1', `page or browser closed during ${a.t}`);
      break;
    }
  }
  try {
    if (step % 5 === 0) await bounded(checkStuck, 'stuck check');
    if (step % AXE_EVERY === 0) await bounded(axe, 'axe');
  } catch {
    break;
  }
  // a game that has ended or a page left on a bare route: go back to playing
  if (!script && step % 40 === 0 && !(await guard(inGame(), 'board check').catch(() => true)) && rand() < 0.5) {
    await page.goto(base + '/', { timeout: 30000 }).catch(() => {});
    if (!SKIP.has('start')) await perform({ t: 'start' }).catch(() => {});
  }
  if (Date.now() > nextHeap) {
    await bounded(sampleHeap, 'heap sample').catch(() => {});
    nextHeap = Date.now() + 30_000;
  }
  if (step % 50 === 0) console.log(`step ${step} at ${Math.round((Date.now() - t0) / 1000)} s ${JSON.stringify(gl.at(-1) ?? {})} ${JSON.stringify(heap.at(-1) ?? {})}`);
  if (TRACE && Date.now() > nextChunk) {
    // keep only the last window of the trace: a finding saves the chunk that holds it
    await context.tracing.stopChunk().catch(() => {});
    await context.tracing.startChunk().catch(() => {});
    nextChunk = Date.now() + 120_000;
  }
}
await bounded(sampleHeap, 'final heap sample').catch(() => {});
await heapVerdict();
writeFileSync(`${out}/steps.json`, JSON.stringify(steps));
writeFileSync(`${out}/heap.json`, JSON.stringify(heap));
writeFileSync(`${out}/gl.json`, JSON.stringify(gl));
writeFileSync(`${out}/findings.json`, JSON.stringify(findings, null, 2));
await browser.close();
console.log(`chaos ${WEBKIT ? 'webkit' : 'chromium'} ${sizeName} seed ${seed}: ${step} steps, ${findings.length} findings${heap.length ? `, heap ${heap[0].usedMB} to ${heap.at(-1).usedMB} MB` : ''}`);
process.exit(findings.length ? 1 : 0);
