// Detail-adaptive Hybrid comparison (wiz-war-8ew.48): Top zoomed out, Angled and a far zoom, each as Off, the
// current Hybrid and the adaptive variants (PaintPass SHARP), cropped to the canvas, with a grid and each variant's
// GPU cost. Headed, real GPU. Usage: BASE=http://localhost:3161 OUT=/Volumes/Shared_Drive/wiz-war-art/review/paint node e2e/sharp-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { pressCamera } from './cameraPanel.mjs';

const base = process.env.BASE ?? 'http://localhost:3161';
const out = process.env.OUT ?? './sharp-shots';
const COLS = [
  ['off', 'off', 'current'],
  ['hybrid', 'hybrid', 'current'],
  ['depth', 'hybrid', 'depth'],
  ['hold', 'hybrid', 'hold'],
  ['full', 'hybrid', 'full'],
];
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  headless: false,
  args: ['--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`${base}/?view=3d&debug3d&quality=high`);
await page.getByLabel('Players').selectOption('4');
await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
await page.waitForFunction(() => window.__wizwar3d?.cam && window.__wizwarPaint, null, { timeout: 90000 });
await page
  .locator('.board3d-setup')
  .waitFor({ state: 'detached', timeout: 60000 })
  .catch(() => {});
await page.waitForTimeout(10000);
const canvas = page.locator('.board3d canvas');
const zoom = (k) =>
  page.evaluate((k) => {
    const { camera, controls } = window.__wizwar3d;
    camera.position.sub(controls.target).multiplyScalar(k).add(controls.target);
    controls.update();
  }, k);
const VIEWS = [
  ['top', async () => (await pressCamera(page, 'Top'), await page.waitForTimeout(3000), await zoom(1.25))],
  ['angled', async () => (await pressCamera(page, 'Angled'), await page.waitForTimeout(3000))],
  ['far', async () => (await pressCamera(page, 'Angled'), await page.waitForTimeout(3000), await zoom(1.6))],
];
const costs = {};
for (const [view, go] of VIEWS) {
  await go();
  await page.waitForTimeout(1500);
  for (const [name, mode, sharp] of COLS) {
    await page.evaluate(([m, s]) => (window.__wizwarPaint.set(m), window.__wizwarPaint.sharp(s)), [mode, sharp]);
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__wizwarPaint.gpu());
    await page.waitForTimeout(2000);
    const g = await page.evaluate(() => window.__wizwarPaint.gpu());
    (costs[view] ??= {})[name] = g?.paintMs;
    await canvas.screenshot({ path: `${out}/sharp-${view}-${name}.png` });
    console.log(view, name, g?.paintMs);
  }
}
writeFileSync(`${out}/sharp-costs.json`, JSON.stringify(costs, null, 2));
writeFileSync(
  `${out}/sharp-grid.html`,
  `<style>body{background:#1b140e;color:#f3e6c8;font:14px Georgia}img{width:360px}td,th{padding:3px}</style><table><tr><th></th>${COLS.map(([n]) => `<th>${n}</th>`).join('')}</tr>${VIEWS.map(
    ([v]) => `<tr><th>${v}</th>${COLS.map(([n]) => `<td><img src="sharp-${v}-${n}.png"><br>${costs[v][n] ?? '?'} ms</td>`).join('')}</tr>`,
  ).join('')}</table>`,
);
await page.goto(`file://${out}/sharp-grid.html`);
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}/sharp-grid.png`, fullPage: true });
await browser.close();
