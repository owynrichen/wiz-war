// Picking where a card moves a piece on the board (wiz-war-qkjt), in 2D and 3D (and on a phone with VIEWPORT): Mental
// Force on a foe highlights its landing squares; tapping one draws the way there and selects it in the list, Cancel
// and Escape back out, a second pick and Confirm cast it. The list's buttons are the keyboard fallback.
// Needs a server started with E2E_SCENARIO=<dest-scenario.json> (tools/e2e-all.mjs does this).
// Usage: BASE=http://localhost:3200 [VIEW=3d] [VIEWPORT=390x844] [OUT=dir] node e2e/dest-picker.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT;
const view = process.env.VIEW ?? '2d';
const [vw, vh] = (process.env.VIEWPORT ?? '1280x800').split('x').map(Number);
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const browser = await chromium.launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const r = { view, viewport: `${vw}x${vh}` };
const page = await browser.newPage({ viewport: { width: vw, height: vh }, reducedMotion: 'reduce', hasTouch: vw < 600 });
page.on('pageerror', (e) => errors.push(e.message));

/** Board state the 2D or 3D board draws: highlighted ids and marked ("move") squares. */
const board = () =>
  view === '3d'
    ? page.evaluate(() => ({ hl: window.__wizwar3dBoard?.highlights ?? [], mv: window.__wizwar3dBoard?.moveSquares ?? [] }))
    : page.evaluate(() => ({
        hl: [...document.querySelectorAll('rect.sq.hl')].map((e) => `sq:${e.dataset.sq}`),
        mv: [...document.querySelectorAll('rect.sq.mv')].map((e) => e.dataset.sq),
      }));

/** Click a board spot: a wizard (pid) or a square ("x,y"). 3D projects it to the screen; 2D clicks the SVG node. */
async function clickBoard(what) {
  if (view === '2d') {
    const sel = what.pid ? `[data-player="${what.pid}"]` : `rect.sq[data-sq="${what.sq}"]`;
    await page.locator(sel).first().dispatchEvent('click');
    return;
  }
  await page.waitForFunction(() => !window.__wizwar3d?.cam?.gliding, null, { timeout: 15000 }).catch(() => {});
  const spot = await page.evaluate((w) => {
    const { camera, cam } = window.__wizwar3d;
    camera.updateMatrixWorld();
    const c = document.querySelector('.board3d canvas').getBoundingClientRect();
    let p;
    if (w.pid) {
      const q = cam.wizard(w.pid);
      p = new camera.position.constructor(q[0], (q[1] ?? 0) + 0.4, q[2]);
    } else {
      const [x, y] = w.sq.split(',').map(Number);
      p = new camera.position.constructor(x + 0.5, 0.03, y + 0.5);
    }
    const v = p.project(camera);
    return { x: c.left + ((v.x + 1) / 2) * c.width, y: c.top + ((1 - v.y) / 2) * c.height, on: Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 };
  }, what);
  if (!spot.on) throw new Error(`3d: ${JSON.stringify(what)} is off screen`);
  await page.mouse.click(spot.x, spot.y);
}

try {
  await page.goto(`${base}/?view=${view}${view === '3d' ? '&debug3d&quality=low' : ''}`);
  await page.getByRole('button', { name: 'Create match' }).click({ timeout: 20000 });
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
  await page.locator('.action-bar .end-turn').waitFor({ timeout: 60000 });
  if (view === '3d') {
    await page.locator('.board3d canvas').waitFor({ timeout: 60000 });
    await page
      .locator('.board3d-setup')
      .waitFor({ state: 'detached', timeout: 60000 })
      .catch(() => {});
    await page.waitForTimeout(1500);
  }
  const card = page.locator('.hand .card', { hasText: 'Mental Force' }).first();
  await card.click({ timeout: 15000 }).catch(() => card.dispatchEvent('click'));
  const target = page.locator('.card-inspect .card-target');
  if (await target.isVisible({ timeout: 5000 }).catch(() => false)) await target.click().catch(() => target.dispatchEvent('click'));
  const picker = page.locator('[data-testid=dest-choice]');
  // the foe on the board opens the picker (several clicks: the 3D frame loop can drop one)
  for (let i = 0; i < 4 && !(await picker.isVisible()); i++) {
    await clickBoard({ pid: 's1' }).catch((e) => errors.push(e.message));
    await picker.waitFor({ timeout: 4000 }).catch(() => {});
  }
  if (!(await picker.isVisible())) throw new Error('tapping the foe did not open the destination picker');
  const opts = await picker.locator('[data-dest]').evaluateAll((els) => els.map((e) => e.dataset.dest));
  r.dests = opts.length;
  const b0 = await board();
  for (const k of opts) if (!b0.hl.includes(`sq:${k}`)) errors.push(`landing square ${k} is not highlighted`);
  if (!(await picker.getByRole('button', { name: 'Confirm' }).isDisabled())) errors.push('Confirm is enabled before a square is picked');
  if (out) await page.screenshot({ path: `${out}/dest-${view}-${vw}-open.png` });

  // tap the farthest landing square on screen: it is picked, and the way there drawn
  const far = opts.at(-1);
  for (let i = 0; i < 3 && (await picker.locator('[aria-selected=true]').count()) === 0; i++) {
    await clickBoard({ sq: far }).catch((e) => errors.push(e.message));
    await page.waitForTimeout(300);
  }
  const sel = await picker
    .locator('[aria-selected=true]')
    .getAttribute('data-dest')
    .catch(() => null);
  if (!sel) errors.push('tapping a landing square did not pick it');
  const b1 = await board();
  if (sel && !b1.mv.includes(sel)) errors.push(`the way to ${sel} is not drawn (${b1.mv.join(' ')})`);
  if (sel && b1.hl.includes(`sq:${sel}`)) errors.push(`the picked square ${sel} is still lit as a choice, hiding the way there`);
  r.path = b1.mv.length;
  if (out) await page.screenshot({ path: `${out}/dest-${view}-${vw}-picked.png` });

  // Cancel closes it; Escape too
  await picker.getByRole('button', { name: 'Cancel' }).click();
  if (await picker.isVisible()) errors.push('Cancel did not close the picker');
  for (let i = 0; i < 4 && !(await picker.isVisible()); i++) {
    await clickBoard({ pid: 's1' }).catch(() => {});
    await picker.waitFor({ timeout: 4000 }).catch(() => {});
  }
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Escape');
  if (await picker.isVisible()) errors.push('Escape did not close the picker');

  // keyboard fallback: reopen, pick from the list with the keyboard, Confirm casts
  for (let i = 0; i < 4 && !(await picker.isVisible()); i++) {
    await clickBoard({ pid: 's1' }).catch(() => {});
    await picker.waitFor({ timeout: 4000 }).catch(() => {});
  }
  await picker.locator('summary').focus();
  await page.keyboard.press('Enter');
  await picker.locator('[data-dest]').first().focus();
  await page.keyboard.press('Enter');
  if (!(await picker.locator('[aria-selected=true]').count())) errors.push('Enter on a listed square did not pick it');
  await picker.getByRole('button', { name: 'Confirm' }).click();
  // a counter prompt for the foe (AI) may come first; the card leaves the hand when cast
  await card.waitFor({ state: 'detached', timeout: 20000 }).catch(() => errors.push('Confirm did not cast Mental Force'));
  r.done = true;
} catch (e) {
  errors.push(e.message.split('\n')[0]);
  if (out) await page.screenshot({ path: `${out}/dest-fail-${view}-${vw}.png` }).catch(() => {});
}
console.log(JSON.stringify({ result: r, errors }));
await browser.close();
process.exit(errors.length ? 1 : 0);
