// Hybrid look before/after (wiz-war-4zxb): the 3D board and a Library wizard at desktop and phone, for every quality
// tier, with the old tuning (?paintSharp=full) and the new crisp one, plus each one's paint-pass GPU time and a contact
// sheet. Headed (real GPU: software GL draws Hybrid as Paper).
// Usage: BASE=http://localhost:3471 OUT=/Volumes/Shared_Drive/wiz-war-art/review/fx/hybrid node e2e/hybrid-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3471';
const out = process.env.OUT ?? './hybrid-shots';
const TIERS = ['auto', 'high', 'low'];
const VERSIONS = { before: '&paintSharp=full', after: '' };
const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  headless: false,
  args: ['--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'],
});
const gpu = async (page) => {
  await page.evaluate(() => window.__wizwarPaint?.gpu());
  await page.waitForTimeout(2500);
  return page.evaluate(() => window.__wizwarPaint?.gpu() ?? null);
};
const rows = [];
for (const [device, opts] of Object.entries(DEVICES))
  for (const tier of TIERS)
    for (const [version, extra] of Object.entries(VERSIONS)) {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      const q = `quality=${tier}&paint=hybrid${extra}`;
      await page.goto(`${base}/?view=3d&${q}`);
      await page.getByLabel('Players').selectOption('2', { timeout: 90000 });
      await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
      const start = page.getByRole('button', { name: 'Start match' });
      await start.waitFor({ timeout: 60000 });
      for (let i = 0; i < 20 && !(await page.locator('canvas').count()); i++) {
        if (await start.count()) await start.dispatchEvent('click');
        await page.waitForTimeout(3000);
      }
      await page.locator('canvas').first().waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(12000);
      const board = `board-${device}-${tier}-${version}.png`;
      await page.screenshot({ path: `${out}/${board}` });
      const boardGpu = await gpu(page);
      await page.goto(`${base}/library/wizards/wizard?${q}`);
      const stage = page.locator('.library-stage').first();
      await stage.locator('canvas').waitFor({ timeout: 30000 });
      await page.waitForTimeout(4000);
      const lib = `library-${device}-${tier}-${version}.png`;
      await stage.screenshot({ path: `${out}/${lib}` });
      rows.push({ device, tier, version, board, lib, boardGpu, libGpu: await gpu(page) });
      console.log(device, tier, version, JSON.stringify(boardGpu));
      await ctx.close();
    }
writeFileSync(`${out}/costs.json`, JSON.stringify(rows, null, 2));
const ms = (g) => (g ? `scene ${g.sceneMs} / paint ${g.paintMs} ms` : 'n/a');
writeFileSync(
  `${out}/contact-sheet.html`,
  `<style>body{background:#1b140e;color:#f3e6c8;font:14px Georgia}img{max-width:560px;max-height:520px}td,th{padding:4px;vertical-align:top}</style><table><tr><th></th><th>before</th><th>after</th></tr>${Object.keys(
    DEVICES,
  )
    .flatMap((d) =>
      TIERS.map((t) => {
        const [b, a] = ['before', 'after'].map((v) => rows.find((r) => r.device === d && r.tier === t && r.version === v));
        return `<tr><th>${d}<br>${t}</th>${[b, a].map((r) => `<td><img src="${r.board}"><br><img src="${r.lib}"><br>board ${ms(r.boardGpu)}</td>`).join('')}</tr>`;
      }),
    )
    .join('')}</table>`,
);
await browser.close();
