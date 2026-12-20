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
  // not the load event: with audio on, Linux WebKit's media backend can hold it back on the music stream (wiz-war-t1ed)
  await page.goto(`${base}/?audio=on`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page
    .locator('h1, main')
    .first()
    .waitFor({ timeout: 30000 * SLOW });
  // the first gesture unlocks audio
  await page.mouse.click(5, 5);
  await page.waitForFunction(() => (window.__wizwarAudio?.musicTime()?.t ?? 0) > 0.3, null, { timeout: 30000 * SLOW });
  const first = await time();
  if (!Number.isFinite(first.duration) || first.duration < 5) throw new Error(`music has no length: ${JSON.stringify(first)}`);
  // to just before the end, then past it. Linux WebKit's media backend (GStreamer, CI) sometimes freezes the playhead
  // after a script seek (readyState 4, not paused, the time not moving: wiz-war-wb9); the watchdog then restarts the
  // track after STUCK_SECONDS. Real play never seeks the menu music, and macOS WebKit and Chromium don't freeze, so what
  // is checked is the promise itself: the music goes round and keeps playing, with the watchdog's help if need be.
  await page.evaluate((d) => window.__wizwarAudio.seekMusic(d - 1), first.duration);
  const deadline = Date.now() + 40000 * SLOW;
  let looped = null;
  let prev = null;
  for (;;) {
    await page.waitForTimeout(500);
    const now = await time();
    if (!now) throw new Error('the music stopped at the end of the track');
    if (now.id !== first.id) throw new Error(`the track changed: ${first.id} -> ${now.id}`);
    // round again (below where it was sent) and moving
    if (prev && now.t < first.duration - 1 && prev.t < first.duration - 1 && now.t > prev.t) {
      looped = now;
      break;
    }
    prev = now;
    if (Date.now() > deadline) throw new Error(`the music isn't playing after looping (at ${now.t} of ${first.duration})`);
  }
  const t2 = looped.t;
  // the Audio sliders move the mixer's gain nodes (wiz-war-ki2u): each bus follows its own slider
  await page.locator('.settings-link').click();
  await page.getByRole('tab', { name: 'Audio' }).click();
  const gains = () => page.evaluate(() => window.__wizwarAudio.gains());
  const buses = ['master', 'music', 'sfx', 'voice', 'ambience'];
  for (const [i, bus] of buses.entries()) {
    const before = await gains();
    const slider = page.locator('.settings-volume input[type=range]').nth(i);
    await slider.fill('35');
    await page.waitForFunction(([b, v]) => Math.abs(window.__wizwarAudio.gains()[b] - v) < 0.01, [bus, 0.35], { timeout: 5000 * SLOW });
    const after = await gains();
    for (const o of buses) if (o !== bus && Math.abs(after[o] - before[o]) > 0.01) throw new Error(`${bus} slider moved ${o}: ${before[o]} -> ${after[o]}`);
  }
  console.log(`music ${first.id} looped: ${first.duration.toFixed(1)}s track, now at ${t2.toFixed(1)}s`);
} catch (e) {
  errors.push(String(e.message ?? e));
}
await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
