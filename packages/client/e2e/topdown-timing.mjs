// How long the 2D board takes to draw its pieces as top-down model renders (wiz-war-8ew.31.8): time from the
// board showing to every wizard having its render, and to all renders being in (the count settling), on a
// fresh browser and again after a reload (renders cached across sessions).
// Usage: BASE=http://localhost:3124 node e2e/topdown-timing.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1300, height: 850 } });
const page = await context.newPage();

async function measure() {
  await page.locator('svg.board').waitFor();
  const t0 = Date.now();
  const wizards = await page.locator('svg.board g.wiz').count();
  let wizardsAt = null;
  let last = -1;
  let stableSince = Date.now();
  let allAt = null;
  while (Date.now() - t0 < 90000) {
    const [imgs, wizImgs] = await page.evaluate(() => [document.querySelectorAll('svg.board image.model-img').length, document.querySelectorAll('svg.board g.wiz image.model-img').length]);
    if (wizardsAt === null && wizImgs >= wizards) wizardsAt = Date.now() - t0;
    if (imgs !== last) {
      last = imgs;
      stableSince = Date.now();
      allAt = Date.now() - t0;
    } else if (imgs > 0 && Date.now() - stableSince > 4000) break;
    await page.waitForTimeout(100);
  }
  return { wizardsMs: wizardsAt, allMs: allAt, images: last };
}

await page.goto(`${base}/?view=2d`);
await page.getByRole('button', { name: 'Create match' }).click();
await page.getByRole('button', { name: 'Start match' }).click();
const fresh = await measure();
await page.reload();
const reload = await measure();
console.log(JSON.stringify({ fresh, reload }));
await browser.close();
