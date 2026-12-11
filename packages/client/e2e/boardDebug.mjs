// The board debug overlay (wiz-war-3e3.6): off for players (no chunk, no Settings row); ?debug draws it over the 2D
// board and adds a panel with a top-down map in 3D; the line of sight follows the chosen wizard.
// Usage: BASE=http://localhost:3000 node e2e/boardDebug.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const fail = (m) => errors.push(m);

async function startMatch(q) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const chunks = [];
  page.on('request', (r) => /BoardDebug/.test(r.url()) && chunks.push(r.url()));
  await page.goto(`${base}/${q}`);
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).click();
  return { page, chunks };
}

try {
  // a normal player: nothing loads, nothing shows
  {
    const { page, chunks } = await startMatch('?deviceTier=high&view=2d');
    await page.locator('svg.board').waitFor({ timeout: 20000 });
    await page.waitForTimeout(1000);
    if (chunks.length) fail('the debug chunk loaded without ?debug');
    if (await page.locator('.board-debug, .board-debug-panel').count()) fail('debug overlay shown without ?debug');
  }

  // ?debug in 2D: drawn over the board, with walls and doors, coordinates and sight
  {
    const { page } = await startMatch('?deviceTier=high&view=2d&debug');
    const layer = page.locator('svg.board g.board-debug');
    await layer.waitFor({ timeout: 20000 }).catch(() => fail('2D: no debug layer over the board'));
    if (!(await layer.locator('[data-state="closed"]').count())) fail('2D: no closed doors marked');
    if (!(await layer.locator('.dbg-wall, .dbg-solid').count())) fail('2D: no walls marked');
    if (!(await layer.locator('text.dbg-coord').count())) fail('2D: no square coordinates');
    if (!(await layer.locator('rect.dbg-sight').count())) fail('2D: no line of sight');
    const panel = page.getByRole('region', { name: 'Board debug' });
    if (!(await panel.getByText("AI's last move:").count())) fail("2D: the panel doesn't show the AI's last move");
    const before = await layer.getAttribute('data-from');
    const other = panel.getByRole('button', { pressed: false }).first();
    await other.click();
    if ((await layer.getAttribute('data-from')) === before) fail('2D: choosing a wizard did not move the sight');
    if (await panel.locator('svg.board-debug-map').count()) fail('2D: the 3D map shows in 2D');
  }

  // ?debug in 3D: the panel carries a top-down map
  {
    const { page } = await startMatch('?deviceTier=high&view=3d&debug');
    await page.locator('.board3d canvas').waitFor({ timeout: 30000 });
    await page
      .locator('.board-debug-panel svg.board-debug-map g.board-debug')
      .waitFor({ timeout: 20000 })
      .catch(() => fail('3D: no debug map'));
  }
} catch (e) {
  fail(String(e?.message ?? e));
}

console.log(JSON.stringify({ errors }));
await browser.close();
if (errors.length) process.exit(1);
