// Clicks reach the 3D board (wiz-war-8ew.44.2 regression, wiz-war-8ew.45): a plain click, a click with 1-2 px of
// jitter, a touch tap, a click after a pan and a click after a first-person look each move the wizard or cast.
// Needs a server started with E2E_SCENARIO=<camera-scenario.json> (tools/e2e-all.mjs does this): your move comes
// first, an opponent stands in sight and the hand holds Zots.
// Usage: BASE=http://localhost:3200 node e2e/clicks.mjs
import { chromium } from 'playwright';
import { pressCamera } from './cameraPanel.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const t0 = Date.now();
const done = [];
const mark = (what) => done.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${what}`);
const fail = (msg) => {
  console.error(`clicks: ${msg} (after ${((Date.now() - t0) / 1000).toFixed(1)} s; done: ${JSON.stringify(done)})`);
  process.exit(1);
};
const LIMIT = Number(process.env.CLICKS_LIMIT_MS ?? 120000); // software GL (CI) needs ~2x the GPU time
const overall = setTimeout(() => fail(`took longer than the ${LIMIT / 1000} s limit`), LIMIT);
const step = (name, p, ms = 15000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${name}: timed out after ${ms / 1000} s`)), ms))]);

// a Mac has a GPU to hand (Metal); elsewhere (CI) software GL
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const browser = await chromium.launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 700 }, hasTouch: true, reducedMotion: 'reduce' });
// reduced motion: camera moves and walks are cuts, so the test doesn't wait on glides under software GL
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

try {
  await step('open', page.goto(`${base}/?view=3d&debug3d&quality=low`));
  await page.getByRole('button', { name: 'Create match' }).click({ timeout: 10000 });
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 10000 });
  await step(
    '3D board',
    page.waitForFunction(() => window.__wizwar3d?.cam && window.__wizwar3dBoard, null, { timeout: 30000 }),
    31000,
  );
  mark('board up');
  const ME = await page.evaluate(() => window.__wizwar3d.cam.firstPerson().id);

  /** Our move phase (answering prompts, ending the turn when out of movement). */
  const myMove = async (why) => {
    const until = Date.now() + 20000;
    while (Date.now() < until) {
      if (await page.evaluate(() => window.__wizwar3dBoard.moveSquares.length > 0)) return;
      for (const loc of [page.locator('.prompt').getByRole('button', { name: /^Pass/ }), page.locator('.discard-draw button.primary').first(), page.getByRole('button', { name: 'End Move & Cast' })])
        if (await loc.isVisible().catch(() => false)) await loc.click({ timeout: 2000 }).catch(() => {});
      await page.waitForFunction(() => window.__wizwar3dBoard.moveSquares.length > 0, null, { timeout: 1000 }).catch(() => {});
    }
    throw new Error(`${why}: never reached our move phase within 20 s (is the server running with E2E_SCENARIO?)`);
  };
  /** Wait for the camera to stop, so a projected point stays put. */
  const still = async () => {
    let prev = null;
    for (let i = 0; i < 40; i++) {
      const now = await page.evaluate(() => [...window.__wizwar3d.camera.position.toArray(), ...window.__wizwar3d.controls.target.toArray()]);
      if (prev && Math.max(...now.map((v, k) => Math.abs(v - prev[k]))) < 1e-3) return;
      prev = now;
      await page.waitForTimeout(100);
    }
  };
  /** Screen points of board ids ('x,y' / 'sq:x,y' squares, 'wz:<id>' wizards) in view and not covered by the UI. */
  const spotsFor = (ids) =>
    page.evaluate((ids) => {
      const { camera, cam } = window.__wizwar3d;
      camera.updateMatrixWorld();
      const c = document.querySelector('.board3d canvas').getBoundingClientRect();
      return ids.flatMap((id) => {
        const w = id.startsWith('wz:') ? cam.wizard(id.slice(3)) : null;
        const [sx, sy] = id.startsWith('wz:') ? [] : id.replace('sq:', '').split(',').map(Number);
        const p = id.startsWith('wz:') ? w && [w[0], 0.35, w[2]] : [sx + 0.5, 0.02, sy + 0.5];
        if (!p) return [];
        const v = new camera.position.constructor(...p).project(camera);
        if (Math.abs(v.x) > 0.9 || Math.abs(v.y) > 0.9 || v.z > 1) return [];
        const x = c.left + ((v.x + 1) / 2) * c.width;
        const y = c.top + ((1 - v.y) / 2) * c.height;
        return document.elementFromPoint(x, y)?.tagName === 'CANVAS' ? [{ id, x, y }] : [];
      });
    }, ids);
  /** Squares we can walk onto (not a fight with a wizard standing there), nearest the opponent first. */
  const walkable = () =>
    page.evaluate(() => {
      const { cam } = window.__wizwar3d;
      const taken = new Set(
        Object.keys(cam.playAreas())
          .map((id) => cam.wizard(id))
          .filter(Boolean)
          .map((w) => `${w[0] - 0.5},${w[2] - 0.5}`),
      );
      return window.__wizwar3dBoard.moveSquares.filter((k) => !taken.has(k));
    });
  const at = () => page.evaluate((me) => window.__wizwar3d.cam.wizard(me), ME);
  const tap = async (how, s) => {
    if (how === 'touch') return page.touchscreen.tap(s.x, s.y);
    if (how === 'jitter') {
      await page.mouse.move(s.x, s.y);
      await page.mouse.down();
      await page.mouse.move(s.x + 1, s.y + 1);
      await page.mouse.move(s.x + 2, s.y - 1);
      return page.mouse.up();
    }
    return page.mouse.click(s.x, s.y);
  };
  /** Click a walkable square in view `how`; the wizard must move. In first person, turn until one is in view. */
  const moveBy = async (how, label) => {
    await myMove(label);
    await still();
    let s = null;
    for (let turn = 0; turn <= 16 && !s; turn++) {
      [s] = await spotsFor(await walkable());
      if (!s) {
        await page.keyboard.press('q');
        await still();
      }
    }
    if (!s)
      throw new Error(
        `${label}: no square to walk onto in view (${JSON.stringify(
          await page.evaluate(
            async (ids) => {
              const { camera, cam } = window.__wizwar3d;
              const c = document.querySelector('.board3d canvas').getBoundingClientRect();
              return {
                fp: cam.firstPerson(),
                cam: camera.position.toArray().map((v) => +v.toFixed(2)),
                wiz: cam.wizard(cam.firstPerson().id),
                ids,
                proj: ids.map((id) => {
                  const [x, y] = id.split(',').map(Number);
                  const v = new camera.position.constructor(x + 0.5, 0.02, y + 0.5).project(camera);
                  const el = document.elementFromPoint(c.left + ((v.x + 1) / 2) * c.width, c.top + ((1 - v.y) / 2) * c.height);
                  return [id, +v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(3), el?.tagName + '.' + el?.className];
                }),
              };
            },
            await walkable(),
          ),
        )})`,
      );
    const before = await at();
    await page.evaluate(() => {
      window.__wizwar3dLastTarget = null;
      window.__clickedEl = null;
      addEventListener('click', (e) => (window.__clickedEl = `${e.target.tagName}.${e.target.className}`), { capture: true, once: true });
    });
    await tap(how, s);
    const moved = await page
      .waitForFunction(
        ([b, me]) => {
          const w = window.__wizwar3d.cam.wizard(me);
          return w && (w[0] !== b[0] || w[2] !== b[2]);
        },
        [before, ME],
        { timeout: 8000 },
      )
      .then(
        () => true,
        () => false,
      );
    if (!moved)
      throw new Error(
        `${label}: clicking square ${s.id} did not move the wizard (the click reached ${JSON.stringify(await page.evaluate(() => ({ board: window.__wizwar3dLastTarget, element: window.__clickedEl, moves: window.__wizwar3dBoard.moveSquares })))})`,
      );
    mark(`${label}: moved to ${s.id}`);
  };
  const view = async (name) => {
    await pressCamera(page, name);
    mark(`${name} pressed`);
    await page.waitForTimeout(300);
    // the glide can keep easing for a while under software GL: wait a little, then for the camera to hold still
    await page.waitForFunction(() => !window.__wizwar3d.cam.gliding, null, { timeout: 6000 }).catch(() => {});
    await still();
    mark(`${name} view`);
  };

  // turn 1 (Angled): plain, jittered and touch moves, then cast Zot at the opponent with a jittered click
  await myMove('first turn');
  mark('our move');
  // fold the turn panel: squares under it can't be clicked, and the walk below must reach the opponent's sight
  await page.locator('.game-prompt-fold').evaluate((e) => e.click());
  await view('Angled');
  for (const how of ['plain', 'jitter', 'touch']) await moveBy(how, `${how} click`);
  // after the moves: an opponent may answer a spell, holding the game until they do
  const zot = page.locator('.view3d .hand-row .card.usable').first();
  await zot.evaluate((e) => e.click());
  mark('card selected');
  // its actions: "Choose a target" (the inspect folds into a chip, clearing the board)
  await page.locator('.card-inspect .card-target').evaluate((e) => e.click());
  await still();
  mark('still');
  const targets = await page.evaluate(() => window.__wizwar3dBoard.highlights.filter((h) => h.startsWith('wz:')));
  const [foe] = await spotsFor(targets);
  if (!foe) throw new Error(`cast: no wizard target in view (highlights ${JSON.stringify(targets)})`);
  await tap('jitter', foe);
  const cast = await page
    .waitForFunction(() => window.__wizwar3dBoard.highlights.length === 0 || !!document.querySelector('.menu[role="menu"]'), null, { timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
  if (!cast) throw new Error(`cast: a jittered click on ${foe.id} did not cast`);
  mark(`cast at ${foe.id}`);
  await page.keyboard.press('Escape');

  // turn 2: pan with a right-drag, then click; first person, look around with a drag, then click
  await myMove('second turn');
  await still();
  const c = await page.locator('.board3d canvas').boundingBox();
  const cx = c.x + c.width / 2;
  const cy = Math.max(c.y, 0) + 120;
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(cx + 60, cy + 30, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await moveBy('plain', 'click after a pan');
  await view('First person');
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 80, cy + 40, { steps: 4 });
  await page.mouse.up();
  const looked = await page.evaluate(() => window.__wizwar3d.cam.firstPerson());
  if (looked.look === 0) throw new Error('first person: the drag did not look around');
  await moveBy('plain', 'click after a first-person look');

  // first person: your figure is hidden, so a self-target spell is cast with the "Target yourself" button
  if (await page.locator('.self-target').isVisible()) throw new Error('self-target button shown with no spell selected');
  const cards = page.locator('.view3d .hand-row .card.usable');
  let self = false;
  for (let i = 0; i < (await cards.count()) && !self; i++) {
    await cards.nth(i).evaluate((e) => e.click());
    await page.waitForTimeout(200);
    const lit = await page.evaluate((me) => window.__wizwar3dBoard.highlights.includes(`wz:${me}`), ME);
    const shown = await page.locator('.self-target').isVisible();
    if (lit !== shown) throw new Error(`self-target button ${shown ? 'shown' : 'missing'} when you are ${lit ? '' : 'not '}a target`);
    if (!lit) {
      await page.keyboard.press('Escape');
      continue;
    }
    // by keyboard: Tab-reachable and named
    const btn = page.getByRole('button', { name: 'Target yourself with the selected spell' });
    await btn.focus();
    await page.keyboard.press('Enter');
    const cast = await page
      .waitForFunction(() => window.__wizwar3dBoard.highlights.length === 0 || !!document.querySelector('.menu[role="menu"]'), null, { timeout: 5000 })
      .then(
        () => true,
        () => false,
      );
    if (!cast) throw new Error('first person: "Target yourself" did not cast');
    mark('first person: cast on yourself');
    self = true;
  }
  if (!self) throw new Error('first person: no self-target spell in hand to cast');
} catch (e) {
  errors.push(e.message);
}
clearTimeout(overall);
console.log(JSON.stringify({ secs: +((Date.now() - t0) / 1000).toFixed(1), done, errors }));
await browser.close();
process.exit(errors.length ? 1 : 0);
