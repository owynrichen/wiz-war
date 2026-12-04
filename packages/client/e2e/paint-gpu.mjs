// GPU cost of each ?paint mode (wiz-war-8ew.48): the scene pass and the paint passes, timed on the GPU with
// EXT_disjoint_timer_query_webgl2 (PaintPass), per profile, in the Angled view. Headed, real GPU.
// Usage: BASE=http://localhost:3160 node e2e/paint-gpu.mjs   (PROFILES=phone,desktop  HALF=0|1)
import { chromium } from 'playwright';
import { pressCamera } from './cameraPanel.mjs';

const base = process.env.BASE ?? 'http://localhost:3160';
const MODES = ['off', 'kuwahara', 'paper', 'toon', 'watercolour', 'hybrid'];
const PROFILES = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  tablet: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  desktop2x: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
};
const browser = await chromium.launch({
  headless: false,
  args: ['--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'],
});
for (const name of (process.env.PROFILES ?? 'phone,desktop').split(',')) {
  const ctx = await browser.newContext(PROFILES[name]);
  const page = await ctx.newPage();
  await page.goto(`${base}/?view=3d&debug3d&perf&quality=high${process.env.HALF ? `&paintHalf=${process.env.HALF}` : ''}`);
  await page.getByLabel('Players').selectOption('4');
  await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
  await page.waitForFunction(() => window.__wizwar3d?.cam && window.__wizwarPaint, null, { timeout: 90000 });
  await page
    .locator('.board3d-setup')
    .waitFor({ state: 'detached', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(8000);
  await pressCamera(page, 'Angled');
  await page.waitForTimeout(3000);
  const size = await page.evaluate(() => {
    const c = document.querySelector('.board3d canvas');
    return `${c.width}x${c.height}`;
  });
  for (const m of MODES) {
    await page.evaluate((m) => window.__wizwarPaint.set(m), m);
    await page.waitForTimeout(1000);
    await page.evaluate(() => window.__wizwarPaint.gpu());
    const t0 = await page.evaluate(() => [window.__wizwar3d.gl.info.render.calls, performance.now()]);
    await page.waitForTimeout(4000);
    const g = await page.evaluate(() => window.__wizwarPaint.gpu());
    const calls = await page.evaluate(() => window.__wizwar3d.gl.info.render.calls);
    console.log(JSON.stringify({ profile: name, canvas: size, mode: m, ...g, calls, t0: undefined }));
  }
  await ctx.close();
}
await browser.close();
