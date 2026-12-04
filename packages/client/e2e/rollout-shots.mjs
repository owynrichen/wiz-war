// UI rollout screenshots (specs/007-ui-redesign, wiz-war-830.7.5.6): the game screen in each test language and form
// factor, plus the board-and-hand coverage (spec: about 80 % at 1440 x 900 and on a phone).
// Usage: BASE=http://localhost:3000 OUT=dir [LANGS=en,pseudo,pseudo-rtl] [SIZES=1440x900,390x844] [VIEWS=2d,3d]
//        [OPEN=chronicle] node e2e/rollout-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT ?? 'rollout-shots';
const langs = (process.env.LANGS ?? 'en,pseudo,pseudo-rtl').split(',');
const sizes = (process.env.SIZES ?? '1440x900,390x844').split(',');
const views = (process.env.VIEWS ?? '2d,3d').split(',');
const open = process.env.OPEN ? process.env.OPEN.split(',') : [];
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const report = [];

/** The share of the window covered by the board or a hand card (sampled every 8 px), and any horizontal scroll. */
const coverage = () => {
  // the 2D board counts only where it is drawn (its backdrop rect inside the svg's box), not letterboxing
  const clip = (e) => {
    const r = e.getBoundingClientRect();
    const b = e.matches('svg.board') && e.querySelector(':scope > rect')?.getBoundingClientRect();
    return b ? new DOMRect(Math.max(r.left, b.left), Math.max(r.top, b.top), Math.min(r.right, b.right) - Math.max(r.left, b.left), Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top)) : r;
  };
  const els = [...document.querySelectorAll('.stage .board, .stage .board3d, .stage .hand .card')].map(clip);
  let hit = 0;
  let n = 0;
  for (let y = 0; y < innerHeight; y += 8)
    for (let x = 0; x < innerWidth; x += 8) {
      n++;
      if (els.some((r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom)) hit++;
    }
  return { coverage: Math.round((hit / n) * 1000) / 10, hscroll: document.documentElement.scrollWidth > innerWidth };
};

for (const view of views)
  for (const size of sizes) {
    const [w, h] = size.split('x').map(Number);
    for (const lang of langs) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, isMobile: w < 900 });
      const page = await ctx.newPage();
      await page.goto(`${base}/?lang=${lang}&view=${view}`);
      const create = page.locator('form', { has: page.locator('option[value="competitive"]') }).first();
      await create.locator('select').nth(0).selectOption('4');
      await create.locator('select').nth(2).selectOption('competitive');
      await create.locator('button[type=submit]').click();
      await page.locator('.seats').waitFor({ timeout: 20000 });
      await page
        .locator('button.primary')
        .last()
        .evaluate((e) => e.click());
      await page.locator(view === '3d' ? '.board3d canvas' : 'svg.board').waitFor({ timeout: 60000 });
      await page
        .locator('.hand .card img')
        .first()
        .waitFor({ timeout: 20000 })
        .catch(() => {});
      await page.waitForTimeout(view === '3d' ? 6000 : 2500);
      const name = `${view}-${size}-${lang}`;
      await page.screenshot({ path: `${out}/${name}.png` });
      for (const id of open) {
        const tab = page.locator(`.ui-floating[data-panel=${id}] .ui-edgetab`);
        await tab.click().catch(() => {});
        await page.waitForTimeout(600);
        await page.screenshot({ path: `${out}/${name}-${id}.png` });
        await tab.click().catch(() => {});
      }
      report.push({ name, ...(await page.evaluate(coverage)) });
      await ctx.close();
    }
  }
writeFileSync(`${out}/coverage.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
await browser.close();
