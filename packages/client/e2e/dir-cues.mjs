// Direction choices are cues on the board (wiz-war-3e3.15), in 2D and 3D: a selected Windrider or Lightning Bolt
// draws its paths from the wizard, the arrow keys pick the path the way they point on screen (also after turning the
// 3D camera), the announcement names the outcome and never a compass point, Enter or a click on a path casts it.
// Needs a server started with E2E_SCENARIO=<dir-scenario.json> (tools/e2e-all.mjs does this).
// Usage: BASE=http://localhost:3200 [OUT=dir] node e2e/dir-cues.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT;
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const browser = await chromium.launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const results = [];
const COMPASS = /\b(north|east|south|west)\b/i;
const KEYS = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };
const DIRS = ['N', 'E', 'S', 'W'];
/** The board direction an arrow key points to on screen for a view yaw (src/dirCues.ts screenToDir). */
const expected = (key, yaw) => DIRS[(((KEYS[key] + Math.round(yaw / (Math.PI / 2))) % 4) + 4) % 4];

async function start(view) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  page.on('pageerror', (e) => errors.push(`${view}: ${e.message}`));
  await page.goto(`${base}/?view=${view}${view === '3d' ? '&debug3d&quality=low' : ''}`);
  await page.getByRole('button', { name: 'Create match' }).click({ timeout: 20000 });
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
  await page.locator('.action-bar .end-turn').waitFor({ timeout: 60000 });
  return page;
}

/** Select a hand card by name and fold its inspect panel into targeting, leaving focus on the page. */
async function select(page, name) {
  // under software GL a busy 3D frame loop can stall real input: fall back to a DOM click (the same handler)
  const card = page.locator('.hand .card.usable', { hasText: name }).first();
  // the card is playable again once the last spell resolved (an opponent's counter prompt is passed)
  for (let until = Date.now() + 60000; Date.now() < until && !(await card.count());) {
    await page
      .locator('.prompt')
      .getByRole('button', { name: /^Pass/ })
      .dispatchEvent('click', {}, { timeout: 500 })
      .catch(() => {});
    await page.waitForTimeout(500);
  }
  if (!(await card.count()))
    throw new Error(
      `${name} never became playable (${await page
        .locator('.hand .card')
        .allTextContents()
        .then((t) => t.join(' | '))})`,
    );
  // a busy software-GL frame can stall both real input and the re-render after a pass, and the hand re-renders
  // under the locator meanwhile: retry the click (real, then DOM) until the card is selected, its panel open or
  // already folded into targeting. A click toggles the selection, so each try waits long enough for a slow frame.
  const inspect = page.locator(`.card-inspect-title:has-text("${name}"), .target-chip:has-text("${name}")`);
  // A real click that Playwright reports as done can still be lost (the 3D board's drag handling takes the pointer on
  // a stalled frame): alternate real clicks with DOM clicks, so one lost path can't use up the whole window.
  for (let until = Date.now() + 90000, n = 0; Date.now() < until && !(await inspect.count()); n++) {
    await (n % 2 ? card.dispatchEvent('click', {}, { timeout: 5000 }) : card.click({ timeout: 10000 }).catch(() => card.dispatchEvent('click', {}, { timeout: 5000 }))).catch(() => {});
    await inspect
      .first()
      .waitFor({ timeout: 15000 })
      .catch(() => {});
  }
  if (!(await inspect.count()))
    throw new Error(
      `${name} could not be selected (${await page.evaluate(() =>
        JSON.stringify({
          hand: [...document.querySelectorAll('.hand .card')].map((c) => c.className),
          inspect: document.querySelector('.card-inspect')?.textContent?.slice(0, 80) ?? null,
          chip: document.querySelector('.target-chip')?.textContent ?? null,
          prompt: document.querySelector('.overlay .prompt')?.textContent?.slice(0, 80) ?? null,
        }),
      )})`,
    );
  const target = page.locator('.card-inspect .card-target');
  // the same for the button that folds the panel into targeting: it can go (the fold happened) while a click waits
  for (let until = Date.now() + 30000; Date.now() < until && (await target.isVisible().catch(() => false));) {
    await target
      .click({ timeout: 5000 })
      .catch(() => target.dispatchEvent('click', {}, { timeout: 2000 }))
      .catch(() => {});
    await target.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }
  await page.evaluate(() => document.activeElement?.blur());
}

const announce = (page) => page.locator('[data-testid=cue-announce]').textContent({ timeout: 5000 });

/** Press the arrow keys in turn until one points (on screen) at a way with a cue; checks the cue picked matches. */
async function arrowPick(page, cueDirs, yaw, label) {
  for (const key of Object.keys(KEYS)) {
    const want = expected(key, yaw);
    if (!cueDirs.includes(want)) continue;
    await page.keyboard.press(key);
    const got = await page.evaluate(() => window.__wizwarActiveCue?.());
    if (got?.dir !== want) errors.push(`${label}: ${key} at yaw ${yaw.toFixed(2)} picked ${got?.dir} (expected ${want})`);
    const text = await announce(page);
    if (COMPASS.test(text)) errors.push(`${label}: the announcement names a compass point: ${text}`);
    if (!/row \d+, column \d+/.test(text)) errors.push(`${label}: the announcement does not say where it ends: ${text}`);
    return { key, dir: want, text };
  }
  errors.push(`${label}: no arrow key points at a cue (${cueDirs.join('')})`);
  return null;
}

for (const view of ['2d', '3d']) {
  const page = await start(view);
  const r = { view };
  try {
    // ---- Windrider: cues, arrow keys, Enter casts
    await select(page, 'Windrider');
    const cues = () =>
      view === '2d'
        ? page.$$eval('[data-testid=cues-2d] .cue', (els) => els.map((e) => ({ key: e.dataset.cue, dir: e.dataset.dir, label: e.getAttribute('aria-label') })))
        : page.evaluate(() => window.__wizwar3dBoard.cues);
    await page.waitForFunction((v) => (v === '2d' ? document.querySelectorAll('[data-testid=cues-2d] .cue').length : window.__wizwar3dBoard?.cues?.length) > 0, view, { timeout: 10000 });
    const list = await cues();
    r.cues = list.length;
    for (const c of list) if (c.label && COMPASS.test(c.label)) errors.push(`${view}: a cue names a compass point: ${c.label}`);
    if (view === '3d') {
      // turn the camera a quarter (Q turns it 15° a press), then the arrow keys follow the screen
      for (let i = 0; i < 6; i++) await page.keyboard.press('q');
      await page.waitForTimeout(300);
    }
    const yaw = await page.evaluate(() => window.__wizwarBoardView.yaw);
    r.yaw = +yaw.toFixed(2);
    if (view === '3d' && Math.abs(yaw) < 0.5) errors.push(`3d: the camera did not turn (yaw ${yaw})`);
    if (out) await page.screenshot({ path: `${out}/${view}-windrider.png` });
    const picked = await arrowPick(page, [...new Set(list.map((c) => c.dir))], yaw, view);
    r.picked = picked;
    if (out) await page.screenshot({ path: `${out}/${view}-windrider-picked.png` });
    await page.keyboard.press('Enter');
    await page
      .locator('.hand .card', { hasText: 'Windrider' })
      .waitFor({ state: 'detached', timeout: 15000 })
      .catch(() => errors.push(`${view}: Enter did not cast Windrider`));
    // ---- Lightning Bolt: clicking a cue casts it
    await select(page, 'Lightning Bolt');
    await page.waitForFunction((v) => (v === '2d' ? document.querySelectorAll('[data-testid=cues-2d] .cue').length : window.__wizwar3dBoard?.cues?.length) >= 4, view, { timeout: 10000 });
    if (view === '2d') {
      // a cue whose end is in view (the card's panel may cover part of the board)
      const spot = await page.$$eval('[data-testid=cues-2d] .cue', (els) => {
        for (const g of els) {
          const r = g.querySelector('.cue-end').getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          if (document.elementFromPoint(x, y)?.closest('.cue') === g) return { x, y };
        }
        return null;
      });
      if (spot) {
        await page.mouse.move(spot.x, spot.y);
        if (!(await page.locator('[data-testid=cues-2d] .cue.on').count())) errors.push('2d: hovering a cue does not preview it');
        if (out) await page.screenshot({ path: `${out}/2d-bolt-hover.png` });
        await page.mouse.click(spot.x, spot.y);
      } else {
        // the card's actions panel covers the wizard at this size: hovering its button previews the path instead
        await page.locator('.card-inspect .card-action').first().hover();
        if (!(await page.locator('[data-testid=cues-2d] .cue.on').count())) errors.push('2d: hovering an action does not preview its path');
        if (out) await page.screenshot({ path: `${out}/2d-bolt-hover.png` });
        await page.locator('[data-testid=cues-2d] .cue .cue-end').first().dispatchEvent('click');
      }
    } else {
      // click where a cue ends, projected to the screen (a cue that ends on the caster is skipped). Under software GL
      // the camera can still be gliding to frame the cues, and a click can land between slow frames before the board
      // has hit-tested the pointer: project once the camera is still, and try again (fresh projection) if it missed
      const bolt = page.locator('.hand .card', { hasText: 'Lightning Bolt' });
      for (let i = 0; i < 3 && (await bolt.count()); i++) {
        await page.waitForFunction(() => !window.__wizwar3d.cam.gliding, null, { timeout: 15000 }).catch(() => {});
        const spots = await page.evaluate(() => {
          const { camera, cam } = window.__wizwar3d;
          camera.updateMatrixWorld();
          const me = cam.wizard(cam.firstPerson().id);
          const c = document.querySelector('.board3d canvas').getBoundingClientRect();
          const all = [];
          for (const q of window.__wizwar3dBoard.cues) {
            if (me && Math.floor(me[0]) === q.end.x && Math.floor(me[2]) === q.end.y) continue;
            const v = new camera.position.constructor(q.end.x + 0.5, 0.03, q.end.y + 0.5).project(camera);
            const x = c.left + ((v.x + 1) / 2) * c.width;
            const y = c.top + ((1 - v.y) / 2) * c.height;
            if (Math.abs(v.x) < 0.9 && Math.abs(v.y) < 0.9 && document.elementFromPoint(x, y)?.tagName === 'CANVAS') all.push({ x, y, key: q.key });
          }
          return all;
        });
        // each retry takes the next cue: a figure standing on one cue's end square takes the click there
        const spot = spots[i % Math.max(1, spots.length)];
        if (!spot) {
          errors.push('3d: no Lightning Bolt cue on screen to click');
          break;
        }
        await page.mouse.move(spot.x, spot.y);
        await page.waitForTimeout(500);
        if (out && i === 0) await page.screenshot({ path: `${out}/3d-bolt-hover.png` });
        await page.mouse.click(spot.x, spot.y);
        await bolt.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
        if (await bolt.count()) (r.misses ??= []).push(`${spot.key}@${Math.round(spot.x)},${Math.round(spot.y)}: ${await announce(page).catch(() => '?')}`);
      }
    }
    await page
      .locator('.hand .card', { hasText: 'Lightning Bolt' })
      .waitFor({ state: 'detached', timeout: 15000 })
      .catch(() => errors.push(`${view}: clicking a cue did not cast Lightning Bolt${r.misses ? ` (missed: ${r.misses.join('; ')})` : ''}`));
    r.done = true;
  } catch (e) {
    errors.push(`${view}: ${e.message.split('\n')[0]}`);
    if (out) await page.screenshot({ path: `${out}/fail-${view}.png` }).catch(() => {});
  }
  results.push(r);
  await page.close();
}
console.log(JSON.stringify({ results, errors }));
await browser.close();
process.exit(errors.length ? 1 : 0);
