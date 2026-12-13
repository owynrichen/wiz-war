// The tutorial's highlights and camera focus (wiz-war-y5k) and its click-by-click guidance (wiz-war-3e3.4.2.11),
// driven through the UI in 2D or 3D (VIEW=2d|3d). Every lesson that plays a card (cast, counter, boost, item) is done
// by clicking ONLY what the guide lights up: the card in the hand or the prompt, then the lit button in its panel,
// then the lit target on the board, then the lit confirm; walking lessons click the lit path. A cancel brings the
// card's ring back, and a different card picked up is lit to be put back. Each focused lesson must light the thing
// it talks about, inside the board view (the camera framed it), and name it in its announcement.
// SHOTS=<dir> saves a screenshot per lesson and per click.
// MEM=1 logs the 3D renderer's GPU memory (renderer.info, canvases, drawing buffer) at every lesson (wiz-war-c16);
// BROWSER=webkit DPR=3 VIEWPORT=440x796 is the iPhone it was lost on.
// Usage: BASE=http://localhost:3000 VIEW=3d node e2e/tutorialFocus.mjs   (TUTORIAL=basic|advanced|both; CI's software
// GL runs the 3D suite on the basic tutorial and the camera checks, a GPU runs both tutorials)
import { chromium, webkit } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.env.BASE ?? 'http://localhost:3000';
const view = process.env.VIEW ?? '2d';
const which = process.env.TUTORIAL ?? 'both';
const shots = process.env.SHOTS ?? '';
const [vw, vh] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const STEP_MS = 45000 * SLOW;
if (shots) mkdirSync(shots, { recursive: true });

// a Mac has a GPU to hand (Metal); elsewhere (CI) software GL
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const browser = process.env.BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const DPR = Number(process.env.DPR ?? 1);
const phone = DPR > 1 ? { deviceScaleFactor: DPR, isMobile: process.env.BROWSER !== 'firefox', hasTouch: true } : {};
const MEM = !!process.env.MEM;
const mem = [];
const errors = [];
const followed = [];

async function open(path) {
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, ...phone });
  // the tutor's dialog folds once said (wiz-war-7et); this walk-through keeps it open
  await page.addInitScript(() => localStorage.getItem('wizwar.settings') || localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } })));
  page.on('pageerror', (e) => errors.push(e.message));
  if (MEM) page.on('console', (m) => /THREE\.Clock|context lost/.test(m.text()) && mem.push({ console: m.text().slice(0, 60) }));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebGL|GPU stall/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}${path}`);
  return page;
}
const shot = async (page, name) => {
  if (shots) await page.screenshot({ path: `${shots}/${view}-${name}.png` });
};
const lesson = async (page, id) => {
  await page.locator(`.guide[data-step="${id}"]`).waitFor({ timeout: STEP_MS });
  if (MEM && view === '3d')
    mem.push({
      id,
      ...(await page.evaluate(() => {
        const gl = window.__wizwar3d?.gl;
        if (!gl) return { canvases: document.querySelectorAll('canvas').length };
        const i = gl.info;
        return {
          canvases: document.querySelectorAll('canvas').length,
          textures: i.memory.textures,
          geometries: i.memory.geometries,
          programs: i.programs?.length ?? 0,
          buffer: `${gl.domElement.width}x${gl.domElement.height}`,
          dpr: gl.getPixelRatio(),
        };
      })),
    });
};
const stepNow = (page) =>
  page
    .locator('.guide')
    .getAttribute('data-step')
    .catch(() => null);
const control = (page, id) => page.locator(`[data-tutorial="${id}"]`).first();
const myTurn = (page) => control(page, 'endMoveCast').waitFor({ timeout: STEP_MS });

/** The rings on screen: their kind and centre, and the click they're for (data-sub). */
async function rings(page) {
  return page.evaluate(() => {
    const svg = document.querySelector('.guide-highlights');
    return {
      sub: svg?.getAttribute('data-sub') ?? '',
      rings: [...document.querySelectorAll('.guide-highlights .guide-ring')].map((r) => {
        const b = r.getBoundingClientRect();
        return { kind: r.getAttribute('data-kind'), x: b.x, y: b.y, w: b.width, h: b.height };
      }),
    };
  });
}

/** Click inside a ring: the centre, else another point of it that the guide or a neighbour card doesn't cover. */
async function clickRing(page, r) {
  const pad = 8;
  const pts = [
    [0.5, 0.5],
    [0.5, 0.25],
    [0.5, 0.15],
    [0.3, 0.3],
    [0.7, 0.3],
    [0.5, 0.75],
  ].map(([fx, fy]) => [r.x + pad + (r.w - 2 * pad) * fx, r.y + pad + (r.h - 2 * pad) * fy]);
  for (const [x, y] of pts) {
    const ok = await page.evaluate(
      ([x, y, kind, ring]) => {
        const el = document.elementFromPoint(x, y);
        if (!el || el.closest('.guide')) return false;
        // a card ring: the point must be on that card (fanned cards and counter choices sit side by side)
        if (kind !== 'card') return true;
        const c = el.closest('[data-def]')?.getBoundingClientRect();
        return !!c && Math.abs(c.x - ring.x) < 14 && Math.abs(c.width - ring.w) < 28;
      },
      [x, y, r.kind, { x: r.x + 6, w: r.w - 12 }],
    );
    if (ok) {
      await page.mouse.click(x, y);
      return;
    }
  }
  await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
}

/**
 * Follow the lit clicks of the lesson's card until the lesson moves on (or `until` holds): the sub-step's ring when
 * one is under way, else the first ring of the `start` kind (the card in the hand or the prompt).
 */
async function follow(page, id, { start = 'card', until, last } = {}) {
  const seen = [];
  const deadline = Date.now() + STEP_MS;
  while (Date.now() < deadline) {
    if ((await stepNow(page)) !== id) break;
    if (until && (await until())) break;
    // wait for the ring to settle (a prompt or panel may still be sliding in)
    const before = JSON.stringify(await rings(page));
    await page.waitForTimeout(250);
    const now = await rings(page);
    if (JSON.stringify(now) !== before) continue;
    const { sub, rings: rs } = now;
    const r = sub ? rs[0] : rs.find((x) => x.kind === start);
    if (!r) {
      await page.waitForTimeout(300);
      continue;
    }
    seen.push(sub || start);
    if (shots && seen.length < 8) await shot(page, `${id}-${seen.length}-${sub || start}`);
    await clickRing(page, r);
    await page.waitForTimeout(500);
    if (last && sub === last) break;
  }
  followed.push({ id, clicks: seen });
  return seen;
}

/** Walk the lit path squares in order (the wizard's own square is skipped by the game: a click there does nothing). */
async function walkRings(page, kind = 'path', { last = false } = {}) {
  const n = (await rings(page)).rings.filter((r) => r.kind === kind).length;
  for (let i = last ? n - 1 : 0; i < n; i++) {
    // the board pans as the wizard walks: find the ring again each time
    await page.waitForTimeout(500);
    const r = (await rings(page)).rings.filter((x) => x.kind === kind)[i];
    if (!r) break;
    await clickRing(page, r);
    await page.waitForTimeout(400);
  }
}

/** The lesson card's ring comes back once nothing is under way. On a slow runner the cancel or put-back click can
 * land while the panel is still sliding in and do nothing (the flaky 2d-tutorial-sync wait): press it again. */
async function cardRingBack(page) {
  const ring = page.locator('.guide-highlights[data-sub=""] .guide-ring[data-kind="card"]');
  for (let i = 0; i < 3; i++) {
    if (
      await ring.waitFor({ timeout: 5000 * SLOW }).then(
        () => true,
        () => false,
      )
    )
      return;
    const again = page.locator('.card-inspect .card-inspect-cancel, .target-chip .row button.small').first();
    if (await again.isVisible().catch(() => false)) await again.click({ timeout: 3000 }).catch(() => {});
  }
  await ring.waitFor({ timeout: 5000 * SLOW });
}

/** The step's focus: lit, inside the board view (the camera framed it), and named in the announcement. */
async function focused(page, id, kinds) {
  // the rings come once the board is drawn (the 3D view loads its models first); then let the camera glide
  if (view === '3d') await page.locator('.board3d-setup').waitFor({ state: 'detached', timeout: 60000 * SLOW });
  for (let t = Date.now(); Date.now() - t < 30000 * SLOW; await page.waitForTimeout(300)) {
    const kindsNow = (await rings(page)).rings.map((r) => r.kind);
    if (kinds.every((k) => kindsNow.includes(k))) break;
  }
  await page.waitForTimeout(view === '3d' ? 2200 : 900);
  const { rings: rs } = await rings(page);
  const area = await page.evaluate((v) => {
    const el = document.querySelector(v === '3d' ? '.view3d canvas, canvas' : '.board2d-view');
    const r = el?.getBoundingClientRect();
    const hand = [...document.querySelectorAll('.hand .card, .hand [data-def]')].map((c) => c.getBoundingClientRect().top).filter((x) => x > 0);
    return r ? { x: r.left, y: r.top, w: r.width, h: Math.min(r.height, (hand.length ? Math.min(...hand) : r.bottom) - r.top) } : null;
  }, view);
  for (const k of kinds) {
    const r = rs.find((x) => x.kind === k);
    if (!r) throw new Error(`${id}: no ${k} ring (rings: ${rs.map((x) => x.kind)})`);
    if (!/^focus:(pile|playArea|lifeDial|hand)/.test(k) || view === '3d') {
      // its centre across the view, and at least its top clear of the hand
      const cx = r.x + r.w / 2;
      if (!area || cx < area.x || cx > area.x + area.w || r.y + r.h < area.y || r.y > area.y + area.h)
        throw new Error(`${id}: the ${k} ring (${Math.round(cx)},${Math.round(r.y)}) is outside the board view ${JSON.stringify(area)}`);
    }
  }
  const said = await page.locator('.guide [role="status"]').first().textContent();
  if (!/Look: /.test(said ?? '')) throw new Error(`${id}: the announcement doesn't name what it looks at: ${said}`);
  if (view === '3d') {
    const held = await page.evaluate(() => window.__wizwar3d?.cam?.tutorialFocus?.());
    if (!held) throw new Error(`${id}: the 3D camera holds no tutorial focus`);
  }
  await shot(page, `${id}-focus`);
}

async function basic() {
  const page = await open(`/tutorial/basic?view=${view}&debug3d&quality=low&pace=150`);
  await lesson(page, 'welcome');
  await focused(page, 'welcome', ['focus:wizard', 'focus:home', 'focus:treasure']);
  await page.locator('.guide-next').click();

  await lesson(page, 'move');
  await focused(page, 'move', ['focus:edge']);
  await walkRings(page);

  await lesson(page, 'endPhase');
  await control(page, 'endMoveCast').click();
  await control(page, 'draw').click();

  await lesson(page, 'counter');
  await focused(page, 'counter', ['focus:wizard']);
  await page.locator('.prompt').waitFor({ timeout: STEP_MS });
  const c = await follow(page, 'counter');
  if (!c.includes('counterConfirm')) throw new Error(`counter: the confirm was never lit (${c})`);

  await lesson(page, 'attack');
  await myTurn(page);
  await focused(page, 'attack', ['focus:path', 'focus:wizard']);
  // a cancel brings the card's ring back; another card picked up is lit to be put back
  const { rings: r0 } = await rings(page);
  await clickRing(
    page,
    r0.find((r) => r.kind === 'card'),
  );
  await page.locator('.guide-highlights[data-sub="aim"]').waitFor({ timeout: 5000 });
  await page.locator('.card-inspect-cancel').click();
  await cardRingBack(page);
  await page.locator('.hand [data-def="alchemy-speedstone"]').first().click();
  await page.locator('.guide-highlights[data-sub="putBack"]').waitFor({ timeout: 5000 });
  await shot(page, 'attack-putBack');
  await clickRing(page, (await rings(page)).rings[0]);
  await cardRingBack(page);
  const a = await follow(page, 'attack');
  if (!(a.includes('aim') && a.includes('target'))) throw new Error(`attack: aim and target were not both lit (${a})`);

  await lesson(page, 'treasure');
  await focused(page, 'treasure', ['focus:treasure']);
  await walkRings(page, 'focus:treasure');
  await control(page, 'pickUp').click();

  // the guide waits on the end of the turn before the next lesson (wiz-war-n8h)
  await lesson(page, 'endTurn');
  await page.waitForTimeout(1500);
  if ((await page.locator('.guide').getAttribute('data-step')) !== 'endTurn') throw new Error('endTurn: the guide moved on before the turn ended');
  await control(page, 'draw').click();

  await lesson(page, 'energy');
  await myTurn(page);
  await focused(page, 'energy', ['focus:edge']);
  const e = await follow(page, 'energy');
  if (!e.includes('target')) throw new Error(`energy: the wall's edge was never lit (${e})`);

  await lesson(page, 'items');
  await focused(page, 'items', ['focus:playArea']);
  const i = await follow(page, 'items');
  if (!i.includes('action')) throw new Error(`items: the action was never lit (${i})`);

  await lesson(page, 'home');
  await focused(page, 'home', ['focus:home']);
  await page.close();
}

async function advanced() {
  const page = await open(`/tutorial/advanced?view=${view}&debug3d&quality=low&pace=150`);
  await lesson(page, 'welcome');
  await focused(page, 'welcome', ['focus:wizard', 'focus:home']);
  await page.locator('.guide-next').click();

  await lesson(page, 'boost');
  await focused(page, 'boost', ['focus:square']);
  const b = await follow(page, 'boost', { until: async () => !(await page.locator('.hand [data-def="elemental-energy-4"]').count()) });
  if (!b.includes('action')) throw new Error(`boost: the boost was never lit (${b})`);
  await walkRings(page);
  await shot(page, 'boost-walked');

  await lesson(page, 'portal');
  await focused(page, 'portal', ['focus:square']);
  await walkRings(page, 'square', { last: true });

  await lesson(page, 'durations');
  await focused(page, 'durations', ['focus:playArea']);
  const d = await follow(page, 'durations', { until: async () => !(await page.locator('.hand [data-def="thaumaturgy-invisible"]').count()) });
  if (!d.includes('target')) throw new Error(`durations: the target was never lit (${d})`);
  await control(page, 'endMoveCast').click();
  await control(page, 'draw').click();

  await lesson(page, 'evade');
  await myTurn(page);
  await focused(page, 'evade', ['focus:wizard']);
  await control(page, 'endMoveCast').click();
  await control(page, 'draw').click();
  await page.locator('.prompt').waitFor({ timeout: STEP_MS });
  const ev = await follow(page, 'evade', { last: 'counterConfirm' });
  if (!ev.includes('counterConfirm')) throw new Error(`evade: the counter's confirm was never lit (${ev})`);
  // a second prompt (a scripted counter) may follow: pass it
  await page.waitForTimeout(800);
  if ((await stepNow(page)) === 'evade' && (await page.locator('.prompt').count())) await page.locator('.prompt .ui-btn').last().click();

  await lesson(page, 'opponents');
  await myTurn(page);
  await focused(page, 'opponents', ['focus:wizard', 'focus:square']);
  await walkRings(page);
  await shot(page, 'opponents-walked');
  await control(page, 'endMoveCast').click();

  await lesson(page, 'infighting');
  await focused(page, 'infighting', ['focus:path']);
  await control(page, 'draw').click();

  await lesson(page, 'ambush');
  await page.locator('.prompt').waitFor({ timeout: STEP_MS });
  await focused(page, 'ambush', ['focus:wizard']);
  const am = await follow(page, 'ambush');
  if (!am.includes('counterConfirm')) throw new Error(`ambush: the counter's confirm was never lit (${am})`);

  await lesson(page, 'win');
  await myTurn(page);
  await focused(page, 'win', ['focus:wizard', 'focus:lifeDial']);
  const w = await follow(page, 'win');
  if (!w.includes('target')) throw new Error(`win: the target was never lit (${w})`);
  await page.locator('.guide-end').waitFor({ timeout: STEP_MS });
  await shot(page, 'advanced-end');
  await page.close();
}

/**
 * 3D only: the focus never fights the player (a drag during a focused step lets go of it: the camera stays where
 * they put it), and with reduced motion the camera cuts to the focus instead of gliding.
 */
async function camera3d() {
  const pose = (page) => page.evaluate(() => window.__wizwar3d.camera.position.toArray().map((v) => Math.round(v * 100) / 100));
  const page = await open(`/tutorial/basic?view=3d&debug3d&quality=low&pace=150`);
  await lesson(page, 'welcome');
  await page.waitForFunction(() => window.__wizwar3d?.cam?.tutorialFocus?.(), null, { timeout: 30000 * SLOW });
  // the board draws once its shaders and textures are ready (the start-up veil, wiz-war-av3)
  await page.locator('.board3d-setup').waitFor({ state: 'detached', timeout: 60000 * SLOW });
  await page.waitForTimeout(2500);
  // drag the board: the player takes the camera
  const box = await page.locator('.board3d canvas').boundingBox({ timeout: 30000 * SLOW });
  const [x, y] = [box.x + box.width * 0.75, box.y + box.height * 0.55];
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x - i * 12, y + i * 3);
  await page.mouse.up();
  // the orbit's own damping settles first (slow on software GL)
  await page.waitForTimeout(4000 * SLOW);
  if (await page.evaluate(() => window.__wizwar3d.cam.tutorialFocus())) throw new Error('the focus kept the camera after the player dragged it');
  const a = await pose(page);
  await page.waitForTimeout(1500);
  const b = await pose(page);
  // (the orbit's damping may still creep a few centimetres; a glide back would move metres)
  if (a.some((v, i) => Math.abs(v - b[i]) > 0.15)) throw new Error(`the camera moved after the player took it: ${a} -> ${b}`);
  await page.close();

  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, reducedMotion: 'reduce' });
  const rm = await ctx.newPage();
  // the tutor's dialog folds once said (wiz-war-7et); this walk-through keeps it open
  await rm.addInitScript(() => localStorage.getItem('wizwar.settings') || localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } })));
  rm.on('pageerror', (e) => errors.push(e.message));
  await rm.goto(`${base}/tutorial/basic?view=3d&debug3d&quality=low&pace=150`);
  await rm.locator('.guide[data-step="welcome"]').waitFor({ timeout: STEP_MS });
  await rm.waitForFunction(() => window.__wizwar3d?.cam?.tutorialFocus?.(), null, { timeout: 30000 * SLOW });
  // the board draws once its shaders and textures are ready (the start-up veil, wiz-war-av3)
  await rm.locator('.board3d-setup').waitFor({ state: 'detached', timeout: 60000 * SLOW });
  await rm.waitForTimeout(1500);
  await rm.locator('.guide-next').click();
  await rm.locator('.guide[data-step="move"]').waitFor({ timeout: STEP_MS });
  await rm.waitForFunction(() => /:1:/.test(window.__wizwar3d.cam.tutorialFocus() ?? ''), null, { timeout: 10000 });
  // a cut: two frames later the camera is where it stays
  await rm.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  const c1 = await pose(rm);
  await rm.waitForTimeout(1200);
  const c2 = await pose(rm);
  if (c1.some((v, i) => Math.abs(v - c2[i]) > 0.05)) throw new Error(`reduced motion: the camera glided to the focus (${c1} -> ${c2})`);
  await shot(rm, 'reduced-motion-move');
  await ctx.close();
}

const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n').slice(0, 10).join(' | ')}`);
  }
};
if (which !== 'advanced' && !process.env.ONLY_CAMERA) await check('basic', basic);
if (which !== 'basic' && !process.env.ONLY_CAMERA) await check('advanced', advanced);
if (view === '3d' && which !== 'advanced') await check('camera', camera3d);

/** wiz-war-ea7: with the models loading slowly, the tutor (bubble, voice) waits for the setup veil to lift. */
async function slowTable() {
  const page = await browser.newPage({ viewport: { width: vw, height: vh } });
  // the tutor's dialog folds once said (wiz-war-7et); this walk-through keeps it open
  await page.addInitScript(() => localStorage.getItem('wizwar.settings') || localStorage.setItem('wizwar.settings', JSON.stringify({ v: 3, values: { 'accessibility.keepBubble': true } })));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/\.glb(\?|$)/, async (r) => {
    await new Promise((res) => setTimeout(res, 2500));
    await r.continue();
  });
  await page.goto(`${base}/tutorial/basic?view=3d&debug3d&quality=low&pace=150`);
  await page.locator('.board3d-veil').waitFor({ timeout: 60000 * SLOW });
  let early = false;
  while (await page.locator('.board3d-veil').count()) {
    if (await page.locator('.guide').count()) early = true;
    await page.waitForTimeout(150);
  }
  if (early) throw new Error('the guide showed while the table was still being prepared');
  await page.locator('.guide').waitFor({ timeout: STEP_MS });
  await page.close();
}
if (view === '3d') await check('slow table', slowTable);

/** wiz-war-c16: a lost GPU context shows the 2D board, and the 3D board comes back when the context is restored. */
async function contextRestore() {
  const page = await open(`/tutorial/basic?view=3d&debug3d&quality=low&pace=150`);
  await lesson(page, 'welcome');
  await page.locator('.board3d-setup').waitFor({ state: 'detached', timeout: 60000 * SLOW });
  await page.evaluate(() => {
    const gl = window.__wizwar3d.gl;
    window.__lose = gl.getContext().getExtension('WEBGL_lose_context');
    window.__lose.loseContext();
  });
  await page.locator('.board3d-fallback').waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__lose.restoreContext());
  // software GL (CI) re-uploads the board's textures and recompiles its shaders on restore: seconds per frame there
  await page
    .locator('.board3d-fallback')
    .waitFor({ state: 'detached', timeout: 10000 * SLOW })
    .catch(async (e) => {
      // which fallback: still the lost context, or a 3D failure while it was lost (wiz-war-2wvv)
      throw new Error(
        `${e.message.split('\n')[0]}: ${await page
          .locator('.board3d-fallback .notice')
          .textContent()
          .catch(() => '?')}`,
      );
    });
  await page.waitForFunction(() => !window.__wizwar3d.gl.getContext().isContextLost(), null, { timeout: 10000 * SLOW });
  // the board draws again: its frames render without a GL error
  await page.waitForTimeout(1500);
  if (!(await page.locator('.board3d canvas').isVisible())) throw new Error('the 3D board did not come back after the context was restored');
  await shot(page, 'context-restored');
  await page.close();
}
if (view === '3d') await check('context restore', contextRestore);
await browser.close();
if (MEM) console.log(JSON.stringify(mem, null, 1));
console.log(JSON.stringify(followed));
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`tutorial focus e2e ok (${view}, ${followed.length} lessons followed by their highlights)`);
