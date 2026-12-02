// Visual parity shots for 3D performance work (wiz-war-8ew.47): Top and Angled, desktop (high quality) and phone
// (low quality), from a fixed start so before and after line up. Needs a server started with
// E2E_SCENARIO=<camera-scenario.json> (your move first, so nothing changes while the shots are taken).
// Usage: BASE=http://localhost:3130 OUT=/Volumes/Shared_Drive/wiz-war-art/review/perf TAG=before node e2e/perf-shots.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3130';
const out = process.env.OUT ?? '.';
const tag = process.env.TAG ?? 'shot';
const PROFILES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
for (const [name, profile] of Object.entries(PROFILES)) {
  const ctx = await browser.newContext(profile);
  const page = await ctx.newPage();
  await page.goto(`${base}/?view=3d&debug3d`);
  await page.getByLabel('Players').selectOption('4');
  await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
  await page.waitForFunction(() => window.__wizwar3d?.cam, null, { timeout: 60000 });
  await page.waitForTimeout(15000);
  for (const v of ['Top', 'Angled']) {
    await page.getByRole('button', { name: v, exact: true }).dispatchEvent('click');
    await page.waitForTimeout(4000);
    const path = `${out}/${tag}-${name}-${v.toLowerCase()}.png`;
    await page.screenshot({ path });
    console.log(path);
  }
  await ctx.close();
}
await browser.close();
