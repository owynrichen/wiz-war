// The painterly Look stays on after the board settles (wiz-war-8ew.48): after the models load and the shader warm-up
// runs, the paint pass is still drawing (window.__wizwarPaint), the canvas has alpha, and under the default focus
// (vignette-layer) the table's far corners are see-through. TRACE=1 prints the state every second while loading.
// Usage: BASE=http://localhost:3160 node e2e/paint-alive.mjs   (PAINT=hybrid adds ?paint=, GPU=1 headed real GPU)
import { chromium } from 'playwright';
import { pressCamera } from './cameraPanel.mjs';

const base = process.env.BASE ?? 'http://localhost:3160';
const GPU = !!process.env.GPU;
const browser = await chromium.launch(
  GPU
    ? { headless: false, args: ['--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'] }
    : { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] },
);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => /paint|quality|downgrad/i.test(m.text()) && console.log('console:', m.text()));
await page.goto(`${base}/?view=3d&debug3d${process.env.PAINT ? `&paint=${process.env.PAINT}` : ''}${process.env.QUALITY ? `&quality=${process.env.QUALITY}` : ''}`);
await page.getByLabel('Players').selectOption('2');
await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
await page.locator('.board3d canvas').waitFor({ timeout: 60000 });
const state = () =>
  page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => {
          const c = document.querySelector('.board3d canvas');
          const g = window.__wizwar3d?.gl;
          let corner = null;
          if (c) {
            const x = document.createElement('canvas');
            x.width = c.width;
            x.height = c.height;
            const k = x.getContext('2d');
            k.drawImage(c, 0, 0);
            const a = (px, py) => k.getImageData(Math.floor(px * (c.width - 1)), Math.floor(py * (c.height - 1)), 1, 1).data[3];
            // the most see-through point round the edges (the play area sits in the middle)
            corner = Math.min(...[0.01, 0.25, 0.5, 0.75, 0.99].flatMap((t) => [a(0.01, t), a(0.99, t), a(t, 0.01), a(t, 0.99)]));
          }
          done({
            look: window.__wizwarPaint?.get() ?? null,
            painted: window.__wizwarPaint?.painted() ?? 0,
            alpha: g ? g.getContext().getContextAttributes().alpha : null,
            layer: !!document.querySelector('.board3d.focus-layer'),
            setup: !!document.querySelector('.board3d-setup'),
            corner,
          });
        });
      }),
  );
const settleBy = Date.now() + Number(process.env.SECONDS ?? 30) * 1000;
let s;
while (Date.now() < settleBy) {
  s = await state();
  if (process.env.TRACE) console.log(JSON.stringify(s));
  await page.waitForTimeout(1000);
}
// a fixed framing for the transparency check (a replay or follow view can fill the canvas with table)
await pressCamera(page, 'Top');
await page.waitForTimeout(4000);
const before = (await state()).painted;
await page.waitForTimeout(1500);
s = await state();
console.log('settled', JSON.stringify(s));
const fail = [];
if (s.setup) fail.push('still setting up');
if (!s.look || s.look === 'off') fail.push(`look is ${s.look}`);
if (!(s.painted > before)) fail.push('paint pass stopped drawing');
if (s.alpha !== true) fail.push('canvas has no alpha');
if (!s.layer) fail.push('focus is not vignette-layer');
if (!(s.corner < 255)) fail.push(`table corners are opaque (alpha ${s.corner})`);
if (errors.length) fail.push(...errors);
await browser.close();
if (fail.length) {
  console.error(`✗ paint-alive: ${fail.join('; ')}`);
  process.exit(1);
}
console.log('✓ paint pass still on after load, canvas transparent outside the play area');
