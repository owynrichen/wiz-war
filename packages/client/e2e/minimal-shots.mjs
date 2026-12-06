// Minimal-UI mock-up screenshots (wiz-war-n7h): the main menu after each choice and the game screen, for each
// ?ui= option and form factor, with the share of the screen the board and hand take and whether the menu's primary
// action and the in-game Menu tab are on screen and tappable.
// Usage: BASE=http://localhost:3417 OUT=dir [UIS=current,minimal-a] [SIZES=440x796,360x640] node e2e/minimal-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT ?? 'minimal-shots';
const uis = (process.env.UIS ?? 'current,minimal-a,minimal-b,minimal-c').split(',');
const sizes = (process.env.SIZES ?? '440x796,360x640,844x390,1024x768,1440x900').split(',');
const browser = await chromium.launch();
const results = [];

/** Fraction of the viewport covered by the union of the given rects (sampled on a grid). */
const coverage = (page, sels) =>
  page.evaluate((sels) => {
    // unobstructed: the topmost element at each sample point is inside the board or the hand
    const els = sels.flatMap((s) => [...document.querySelectorAll(s)]);
    let hit = 0,
      n = 0;
    for (let y = 2; y < innerHeight; y += 6)
      for (let x = 2; x < innerWidth; x += 6) {
        n++;
        const top = document.elementFromPoint(x, y);
        if (top && els.some((e) => e.contains(top))) hit++;
      }
    return hit / n;
  }, sels);
/** Is the element on screen and the top element at its centre (tappable)? */
const tappable = (loc) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2,
      y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return r.bottom <= innerHeight && r.top >= 0 && !!top && (top === el || el.contains(top));
  });

for (const ui of uis) {
  const dir = `${out}/${ui}`;
  mkdirSync(dir, { recursive: true });
  for (const size of sizes) {
    const [w, h] = size.split('x').map(Number);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, isMobile: w < 900 });
    const page = await ctx.newPage();
    const q = ui === 'current' ? '' : `&ui=${ui}`;
    await page.goto(`${base}/?view=2d${q}`);
    await page.locator('main.menu-screen').waitFor();
    await page.waitForTimeout(800);
    const row = { ui, size, menu: {} };
    for (const tour of ['play', 'join', 'library', 'settings']) {
      const btn = page.locator(`[data-tour="${tour}"]`).first();
      if (!(await btn.count())) continue;
      if (tour === 'library' || tour === 'settings') {
        row.menu[tour] = (await tappable(btn)) ? 'reachable' : 'NOT reachable';
        continue;
      }
      await btn.click().catch(async (e) => {
        await page.screenshot({ path: `${dir}/FAILED-menu-${tour}-${size}.png` });
        throw e;
      });
      await page.waitForTimeout(400);
      const primary = page.locator('.menu-sheet button[type=submit], .menu-sheet .primary').first();
      row.menu[tour] = !(await primary.count()) ? 'no primary' : (await tappable(primary)) ? 'primary visible' : 'primary NOT visible';
      await page.screenshot({ path: `${dir}/menu-${tour}-${size}.png` });
    }
    await page.locator('[data-tour="play"]').first().click();
    await page.locator('.menu-sheet form button[type=submit]').first().click();
    await page.getByRole('button', { name: 'Start match' }).click();
    await page
      .locator('svg.board')
      .waitFor({ timeout: 20000 })
      .catch(async (e) => {
        await page.screenshot({ path: `${dir}/FAILED-${size}.png` });
        throw e;
      });
    await page.waitForTimeout(2500);
    row.board = +(await coverage(page, ['.board-wrap svg.board'])).toFixed(3);
    row.boardHand = +(await coverage(page, ['.board-wrap svg.board', '.hand-row .hand'])).toFixed(3);
    const menuTab = page.locator('.game-tray-toggle, .ui-floating[data-panel="menu"] .ui-edgetab').first();
    row.menuTab = (await menuTab.count()) ? ((await tappable(menuTab)) ? 'tappable' : 'covered') : 'none';
    await page.screenshot({ path: `${dir}/game-${size}.png` });
    results.push(row);
    await ctx.close();
  }
}
writeFileSync(`${out}/measurements.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 1));
await browser.close();
