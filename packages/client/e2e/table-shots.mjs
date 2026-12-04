// Review screenshots for the table wood options (wiz-war-8ew.46): each ?table= option in Top, Angled and a wide
// Angled view of a 4-player game (artifacts and props in), plus a contact sheet.
// Usage: BASE=http://localhost:3130 OUT=/Volumes/Shared_Drive/wiz-war-art/review/table node e2e/table-shots.mjs
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { pressCamera } from './cameraPanel.mjs';

const base = process.env.BASE ?? 'http://localhost:3130';
const out = process.env.OUT ?? '.';
const OPTIONS = (process.env.OPTIONS ?? 'oak,walnut,inlay').split(',');
const VIEWS = ['top', 'angled', 'wide'];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const shots = [];

for (const opt of OPTIONS) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/?view=3d&quality=high&table=${opt}`);
  await page.getByLabel('Players').selectOption('4');
  await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
  await page.locator('.board3d canvas').waitFor({ state: 'attached', timeout: 60000 });
  await page.waitForTimeout(15000);
  for (const v of VIEWS) {
    await pressCamera(page, v === 'top' ? 'Top' : 'Angled');
    await page.waitForTimeout(2500);
    if (v === 'wide') {
      const box = await page.locator('.board3d canvas').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 400);
      await page.waitForTimeout(2500);
    }
    // an opponent's spell may be waiting on a response: pass, so the view isn't dimmed
    for (let i = 0; i < 5 && (await page.getByRole('button', { name: /^Pass/ }).count()); i++) {
      await page.getByRole('button', { name: /^Pass/ }).first().dispatchEvent('click');
      await page.waitForTimeout(2500);
    }
    const path = `${out}/wood-${opt}-${v}.png`;
    await page.screenshot({ path, clip: await page.locator('.board3d').boundingBox() });
    shots.push({ opt, v, path });
  }
  await ctx.close();
}

const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
const img = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
const renders = OPTIONS.map((o) => `${out}/wood-${o}-render.png`);
const have = (p) => {
  try {
    readFileSync(p);
    return true;
  } catch {
    return false;
  }
};
await page.setContent(`<body style="margin:0;background:#222;color:#eee;font:16px sans-serif">
<table style="border-spacing:6px"><tr><th></th>${[...(renders.some(have) ? ['render'] : []), ...VIEWS].map((v) => `<th>${v}</th>`).join('')}</tr>
${OPTIONS.map((o, i) => `<tr><th>${o}</th>${have(renders[i]) ? `<td><img style="width:360px" src="${img(renders[i])}"></td>` : ''}${VIEWS.map((v) => `<td><img style="width:400px" src="${img(shots.find((s) => s.opt === o && s.v === v).path)}"></td>`).join('')}</tr>`).join('')}
</table></body>`);
await page.screenshot({ path: `${out}/wood-contact-sheet.png`, fullPage: true });
await browser.close();
console.log(shots.length, 'shots');
