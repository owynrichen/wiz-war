// The turn clock waits for the table (wiz-war-779): with the 3D models' loading throttled, the server holds your turn
// clock while "Preparing the table" shows, and the clock is (nearly) full when the veil drops.
// Needs a server started with E2E_SCENARIO=<camera-scenario.json> (your move first; tools/e2e-all.mjs does this).
// Usage: BASE=http://localhost:3200 [DELAY_MS=8000] node e2e/turn-clock.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const DELAY = Number(process.env.DELAY_MS ?? 8000);
// the default turn clock (DEFAULT_SETTINGS.turnSeconds)
const TURN = 120;
const browser = await chromium.launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(30000 * SLOW);
// throttled loading: every model arrives late
await page.route(/\.glb(\?|$)/, async (route) => {
  await new Promise((r) => setTimeout(r, DELAY));
  await route.continue().catch(() => {});
});
const seconds = () =>
  page.evaluate(() => {
    const m = document.querySelector('.clock')?.textContent?.match(/(\d+):(\d\d)/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  });

await page.goto(`${base}/?view=3d&debug3d&quality=low`);
await page.getByRole('button', { name: 'Create match' }).click({ timeout: 20000 });
await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
await page.locator('.board3d-veil').waitFor({ timeout: 60000 * SLOW });
const veilUp = Date.now();
// while the veil shows, no clock runs
const during = await seconds();
await page.locator('.board3d-veil').waitFor({ state: 'detached', timeout: 180000 * SLOW });
const loadedFor = Math.round((Date.now() - veilUp) / 1000);
await page
  .locator('.clock')
  .first()
  .waitFor({ timeout: 10000 * SLOW });
const after = await seconds();
await browser.close();

const fails = [...errors];
if (during !== null) fails.push(`a clock (${during}s) showed while the table was being prepared`);
if (after === null || after < TURN - 3) fails.push(`the turn clock showed ${after}s when the veil dropped after ${loadedFor}s (expected ~${TURN}s)`);
console.log(JSON.stringify({ loadedFor, during, after }));
if (fails.length) {
  console.error(fails.join('\n'));
  process.exit(1);
}
console.log('turn clock waits for the table: ok');
