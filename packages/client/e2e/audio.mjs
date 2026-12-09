// Music keeps going (wiz-war-7pa): with audio on (?audio=on, so automation streams), the menu track starts after the
// first click, and when it is fast-forwarded to its end it goes round again instead of stopping.
// Usage: BASE=http://localhost:3000 node e2e/audio.mjs
import { contextOptions, launch } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const browser = await launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader'] });
// VIEWPORT=WxH (CI's webkit-phone shard: an iPhone)
const [vw, vh] = (process.env.VIEWPORT ?? '1200x800').split('x').map(Number);
const page = await browser.newPage(contextOptions({ viewport: { width: vw, height: vh } }));
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const time = () => page.evaluate(() => window.__wizwarAudio?.musicTime() ?? null);

try {
  await page.goto(`${base}/?audio=on`);
  await page.locator('h1, main').first().waitFor();
  // the first gesture unlocks audio
  await page.mouse.click(5, 5);
  await page.waitForFunction(() => (window.__wizwarAudio?.musicTime()?.t ?? 0) > 0.3, null, { timeout: 30000 * SLOW });
  const first = await time();
  if (!Number.isFinite(first.duration) || first.duration < 5) throw new Error(`music has no length: ${JSON.stringify(first)}`);
  // to just before the end, then past it
  await page.evaluate((d) => window.__wizwarAudio.seekMusic(d - 1), first.duration);
  if (process.env.WB9_TRACE)
    for (let i = 0; i < 30; i++) {
      console.log(`trace +${i * 400}ms ${JSON.stringify(await time())}`);
      await page.waitForTimeout(400);
    }
  await page.waitForTimeout(4000 * SLOW);
  const after = await time();
  if (!after) throw new Error('the music stopped at the end of the track');
  if (after.id !== first.id) throw new Error(`the track changed: ${first.id} -> ${after.id}`);
  if (after.t >= first.duration - 1) throw new Error(`the track didn't go round again (at ${after.t} of ${first.duration})`);
  const t1 = after.t;
  await page.waitForTimeout(1500);
  const t2 = (await time())?.t ?? 0;
  if (!(t2 > t1)) {
    // wiz-war-wb9 diagnosis: how the element sits, and whether it recovers
    for (let i = 0; i < 20; i++) {
      console.log(`after loop +${i}s: ${JSON.stringify(await time())}`);
      await page.waitForTimeout(1000);
    }
  }
  if (!(t2 > t1)) throw new Error(`the music isn't playing after looping (${t1} -> ${t2})`);
  console.log(`music ${first.id} looped: ${first.duration.toFixed(1)}s track, now at ${t2.toFixed(1)}s`);
} catch (e) {
  errors.push(String(e.message ?? e));
}
await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
