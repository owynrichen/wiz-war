// Single player waits for the table (wiz-war-19o): with the 3D models' loading throttled and a computer player moving
// first, the computer's first move only arrives after this client reports its table ready (the veil has dropped).
// Needs a server started with E2E_SCENARIO where s1 (a computer player) moves first (tools/e2e-all.mjs does this).
// Usage: BASE=http://localhost:3200 [DELAY_MS=8000] node e2e/solo-wait.mjs
import { viewTracker } from './stateViews.mjs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const DELAY = Number(process.env.DELAY_MS ?? 8000);
const browser = await chromium.launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(30000 * SLOW);
await page.route(/\.glb(\?|$)/, async (route) => {
  await new Promise((r) => setTimeout(r, DELAY));
  await route.continue().catch(() => {});
});
// every state's chronicle length, and when the client said its table was ready
const states = [];
let readyAt = 0;
page.on('websocket', (ws) => {
  const viewOf = viewTracker();
  ws.on('framereceived', (f) => {
    const m = JSON.parse(String(f.payload));
    const view = viewOf(m);
    if (view) states.push({ at: Date.now(), log: view.log.length });
  });
  ws.on('framesent', (f) => {
    if (!readyAt && JSON.parse(String(f.payload)).t === 'ready') readyAt = Date.now();
  });
});

await page.goto(`${base}/?view=3d&debug3d&quality=low`);
await page.getByRole('button', { name: 'Create match' }).click({ timeout: 20000 });
await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
await page.locator('.board3d-veil').waitFor({ timeout: 60000 * SLOW });
const veilUp = Date.now();
await page.locator('.board3d-veil').waitFor({ state: 'detached', timeout: 180000 * SLOW });
const veilGone = Date.now();
const base0 = () => states[0]?.log ?? 0;
for (let i = 0; i < 40 * SLOW && !states.some((s) => s.log > base0()); i++) await page.waitForTimeout(500);
await browser.close();

const first = states.find((s) => s.log > base0());
const fails = [...errors];
if (!readyAt) fails.push('the client never reported its table ready');
if (!first) fails.push('the computer player never moved after the table was ready');
else if (first.at < readyAt) fails.push(`the computer player moved ${readyAt - first.at} ms before the table was ready`);
console.log(JSON.stringify({ veiledFor: veilGone - veilUp, readyAfterVeil: readyAt - veilGone, firstMoveAfterReady: first ? first.at - readyAt : null }));
if (fails.length) {
  console.error(fails.join('\n'));
  process.exit(1);
}
console.log('single player waits for the table: ok');
