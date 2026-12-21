// 2D/3D view toggle: switching, persistence, URL override and lazy loading of the 3D chunk.
// Usage: BASE=http://localhost:3000 node e2e/view.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1300, height: 850 } });
const page = await context.newPage();
const errors = [];
const chunks = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('request', (r) => r.url().includes('Board3D') && chunks.push(r.url()));
const fail = (msg) => {
  errors.push(msg);
};
/** Answer any open prompt (e.g. a counter-spell window) the way a player would, then run `fn`. */
async function whenFree(fn) {
  // a prompt can open between checking and acting (an AI counters at any time), so retry the action
  let last;
  for (let attempt = 0; attempt < 10; attempt++) {
    for (let i = 0; i < 60; i++) {
      const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
      if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 3000 }).catch(() => {});
      else if (
        !(await page
          .locator('.overlay')
          .isVisible()
          .catch(() => false))
      )
        break;
      await page.waitForTimeout(300);
    }
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

await page.goto(`${base}/?view=2d`);
await page.getByRole('button', { name: 'Create match' }).click();
await page.getByRole('button', { name: 'Start match' }).click();
await page.locator('svg.board').waitFor();
// the 2D board draws modelled pieces (walls, columns, wizards) as their models seen from above (wiz-war-8ew.31)
await page
  .locator('svg.board image.model-img')
  .nth(20)
  .waitFor({ state: 'attached', timeout: 30000 })
  .catch(() => fail('2D board has no top-down model images'));
if (chunks.length) fail('3D chunk loaded while in 2D view');

// the board view is in the game's Menu panel
const menuTab = page.locator('.ui-floating[data-panel=menu] .ui-edgetab');
await menuTab.evaluate((e) => e.click());
await whenFree(() => page.getByRole('button', { name: '3D', exact: true }).click({ timeout: 3000 }));
await page.locator('.board3d canvas').waitFor({ timeout: 30000 });
if (!chunks.length) fail('3D chunk was not loaded on demand');
if ((await page.getByRole('button', { name: '3D', exact: true }).getAttribute('aria-pressed')) !== 'true') fail('3D button not pressed');
await menuTab.evaluate((e) => e.click());

// a zoomed hand card must be drawn over the board, not behind it
const handCard = page.locator('.hand3d .card').nth(1);
if (await handCard.count()) {
  // the hand can re-render (a draw, a prompt) mid-check, so retry before calling it a failure
  let hiddenBy = null;
  for (let i = 0; i < 4; i++) {
    await whenFree(() => handCard.hover({ timeout: 5000 }).catch(() => {}));
    await page.waitForTimeout(400);
    const bb = await handCard.boundingBox();
    if (!bb) continue;
    hiddenBy = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return el?.closest('.card') ? null : el?.className || el?.tagName || 'nothing';
      },
      { x: bb.x + bb.width / 2, y: bb.y + 8 },
    );
    if (!hiddenBy) break;
  }
  if (hiddenBy) fail(`zoomed hand card is hidden (top element: ${hiddenBy})`);
}

await page.goto(base);
await page
  .locator('.board3d canvas')
  .waitFor({ timeout: 30000 })
  .catch(() => fail('3D choice did not persist across reload'));

// losing the WebGL context mid-game falls back to the 2D board with a notice
// (mid-game: let the board textures finish loading first, as they would have in a real game)
// best effort: background loads (models, top-down renders, music) can keep the network busy for long stretches on
// a slow runner, and context loss must fall back whether or not they have finished
await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
await page.evaluate(() => {
  const c = document.querySelector('.board3d canvas');
  const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
});
await page
  .locator('.board3d-fallback svg.board')
  .waitFor({ timeout: 10000 })
  .catch(() => fail('no 2D fallback after context loss'));
if (
  !(await page
    .locator('.board3d-fallback .notice')
    .isVisible()
    .catch(() => false))
)
  fail('no fallback notice');

await page.goto(`${base}/?view=2d`);
await page
  .locator('svg.board')
  .waitFor({ timeout: 30000 })
  .catch(() => fail('?view=2d did not override'));

// the GPU drops the context just as the board switches to 3D (wiz-war-nhll.4.5): three.js throws on the lost context;
// the player gets the 2D board and a notice that names the cause, not an engine message
{
  const p2 = await browser.newPage({ viewport: { width: 1300, height: 850 } });
  p2.on('pageerror', (e) => errors.push(e.message));
  await p2.goto(`${base}/?view=2d`);
  await p2.getByRole('button', { name: 'Create match' }).click();
  await p2.getByRole('button', { name: 'Start match' }).click();
  await p2.locator('svg.board').waitFor();
  await p2.evaluate(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (k, ...r) {
      const gl = get.call(this, k, ...r);
      if (gl && /webgl/.test(k)) gl.getExtension('WEBGL_lose_context')?.loseContext();
      return gl;
    };
  });
  await p2
    .locator('.ui-floating[data-panel=menu] .ui-edgetab')
    .first()
    .evaluate((e) => e.click());
  await p2.getByRole('button', { name: '3D', exact: true }).click();
  const notice = p2.locator('.board3d-fallback .notice');
  await notice.waitFor({ timeout: 20000 }).catch(() => fail('no fallback after a context lost at creation'));
  const text = (await notice.textContent().catch(() => '')) ?? '';
  if (/precision|null/.test(text)) fail(`fallback notice shows the engine message: ${text}`);
  await p2.close();
}

const result = { chunksLoaded: chunks.length, errors };
console.log(JSON.stringify(result));
await browser.close();
if (errors.length) process.exit(1);
