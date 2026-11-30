// Comparison screenshots for the table focus prototype (wiz-war-8ew.50): off, spotlight and vignette in Top,
// Angled, Follow and First person at desktop size, and Angled on a phone, plus a contact sheet.
// Usage: BASE=http://localhost:3130 OUT=/Volumes/Shared_Drive/wiz-war-art/review/table node e2e/focus-shots.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3130';
const out = process.env.OUT ?? '.';
const MODES = ['off', 'spotlight', 'vignette'];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const shots = [];

async function open(ctxOpts) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  await page.goto(`${base}/?view=3d&quality=high&focus=off`);
  await page.getByLabel('Players').selectOption('4');
  await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
  await page.locator('.board3d canvas').waitFor({ timeout: 60000 });
  await page.waitForTimeout(15000);
  await page.addStyleTag({ content: '.focus-toggle{opacity:0}' });
  return { ctx, page };
}
async function setMode(page, m) {
  for (let i = 0; i < 3 && (await page.evaluate(() => window.__wizwarFocus)) !== m; i++) {
    const was = await page.evaluate(() => window.__wizwarFocus);
    await page.locator('.focus-toggle').dispatchEvent('click');
    await page.waitForFunction((w) => window.__wizwarFocus !== w, was);
  }
  await page.waitForTimeout(3000);
}
async function shoot(page, view, tag) {
  if (view) await page.getByRole('button', { name: view, exact: true }).dispatchEvent('click');
  await page.waitForTimeout(2500);
  for (const m of MODES) {
    await setMode(page, m);
    const path = `${out}/focus-${m}-${tag}.png`;
    await page.locator('.board3d').screenshot({ path });
    shots.push({ m, tag, path });
  }
}

{
  const { ctx, page } = await open({ viewport: { width: 1440, height: 900 } });
  await shoot(page, 'Top', 'top');
  await shoot(page, 'Angled', 'angled');
  await shoot(page, 'Follow', 'follow');
  await shoot(page, 'First person', 'first');
  await ctx.close();
}
{
  const { ctx, page } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await shoot(page, null, 'phone');
  await ctx.close();
}

// contact sheet: one row per view, one column per mode
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
const { readFileSync } = await import('node:fs');
const tags = [...new Set(shots.map((s) => s.tag))];
const img = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
await page.setContent(`<body style="margin:0;background:#222;color:#eee;font:16px sans-serif">
<table style="border-spacing:6px"><tr><th></th>${MODES.map((m) => `<th>${m}</th>`).join('')}</tr>
${tags.map((t) => `<tr><th>${t}</th>${MODES.map((m) => `<td><img style="width:${t === 'phone' ? 220 : 460}px" src="${img(shots.find((s) => s.m === m && s.tag === t).path)}"></td>`).join('')}</tr>`).join('')}
</table></body>`);
await page.screenshot({ path: `${out}/focus-contact-sheet.png`, fullPage: true });
await browser.close();
console.log(shots.length, 'shots');
