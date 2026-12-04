// Shows each painted title option in place: on the painted-3 menu mock-up and on the game's main menu (a running
// client, its title swapped for the image), at 1440 × 900 and on a phone (390 × 844).
//   node specs/007-ui-redesign/title/mock.mjs <cutDir> <outDir> [clientUrl]
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const [cut, out, client = 'http://localhost:5391/'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const names = ['filigree', 'vines', 'gems', 'uncial'];
const menuMock = pathToFileURL(resolve('specs/007-ui-redesign/painted-3/mockups/menu.html')).href;
const browser = await chromium.launch();
for (const n of names) {
  const src = `data:image/webp;base64,${(await import('node:fs')).readFileSync(join(cut, `${n}.webp`)).toString('base64')}`;
  let pg = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await pg.goto(menuMock);
  await pg.waitForLoadState('networkidle');
  await pg.evaluate((s) => {
    const d = [...document.querySelectorAll('div')].find((e) => e.textContent === 'WIZ-WAR');
    d.innerHTML = `<img src="${s}" style="display:block;width:400px;max-width:100%;margin:0 auto">`;
  }, src);
  await pg.waitForTimeout(300);
  await pg.screenshot({ path: join(out, `${n}-mock.png`) });
  await pg.close();
  for (const [tag, w, h, scale] of [['menu', 1440, 900, 1], ['phone', 390, 844, 2]]) {
    pg = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
    await pg.goto(client);
    await pg.waitForSelector('.ui-title', { timeout: 20000 });
    await pg.waitForTimeout(1500);
    await pg.evaluate((s) => {
      for (const t of document.querySelectorAll('.ui-title')) {
        t.innerHTML = `<img class="ui-title-img" src="${s}" alt="Wiz-War" style="inline-size:min(480px,100%)">`;
      }
    }, src);
    await pg.waitForTimeout(500);
    await pg.screenshot({ path: join(out, `${n}-${tag}.png`) });
    await pg.close();
  }
  console.log(n);
}
await browser.close();
