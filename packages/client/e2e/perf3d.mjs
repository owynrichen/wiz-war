// 3D board frame-time profile (wiz-war-8ew.42): a 4-player AI match in 3D at phone, tablet and desktop sizes,
// with the CPU throttled, reporting requestAnimationFrame deltas (median/p95) while idle on your turn and while
// the AIs play (moves, hits, effects), plus draw calls, triangles and lights from renderer.info (?perf).
// Usage: BASE=http://localhost:3130 node e2e/perf3d.mjs   (PROFILES=phone,tablet,desktop  SECONDS=10  THROTTLE=4  FOCUS=spotlight|vignette|off)
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3130';
const SECONDS = Number(process.env.SECONDS ?? 10);
const THROTTLE = Number(process.env.THROTTLE ?? 4);
const PROFILES = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  tablet: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
};
const pick = (process.env.PROFILES ?? 'phone,tablet,desktop').split(',');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });

const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0;
  return { frames: s.length, median: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1) };
};

async function sample(page, secs, act) {
  await page.evaluate(() => {
    const w = window;
    w.__dt = [];
    w.__info = [];
    let last = performance.now();
    const tick = (now) => {
      w.__dt.push(now - last);
      last = now;
      const i = w.__wizwar3d?.gl?.info;
      if (i) w.__info.push([i.render.calls, i.render.triangles, w.__dt.length % 30 === 1 ? (w.__wizwar3d.lights?.() ?? -1) : -1, i.programs?.length ?? 0]);
      w.__raf = requestAnimationFrame(tick);
    };
    w.__raf = requestAnimationFrame(tick);
  });
  const end = Date.now() + secs * 1000;
  while (Date.now() < end) await (act ? act() : page.waitForTimeout(500));
  const { dt, info } = await page.evaluate(() => (cancelAnimationFrame(window.__raf), { dt: window.__dt.slice(1), info: window.__info }));
  const max = (k) => Math.max(0, ...info.map((r) => r[k]));
  const med = (k) => stats(info.map((r) => r[k])).median;
  return { ...stats(dt), calls: med(0), maxCalls: max(0), tris: med(1), lights: max(2), programs: max(3) };
}

const results = {};
for (const name of pick) {
  const ctx = await browser.newContext(PROFILES[name]);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await page.goto(`${base}/?view=3d&debug3d&perf${process.env.FOCUS ? `&focus=${process.env.FOCUS}` : ''}`);
  await page.getByLabel('Players').selectOption('4');
  await page.getByLabel('Fill empty seats with').selectOption('competitive');
  await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
  await page.locator('.board3d canvas').waitFor({ timeout: 60000 });
  await page.waitForTimeout(Number(process.env.SETTLE ?? 12000));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  // idle: your turn, nothing happening but ambient animation (bobbing treasures, glow pulses, torches)
  const idle = await sample(page, SECONDS);
  // effects: end turns and let the AIs move, fight and cast
  const play = async () => {
    const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
    if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 3000 }).catch(() => {});
    else if (await page.getByRole('button', { name: 'End Move & Cast' }).isVisible().catch(() => false)) await page.getByRole('button', { name: 'End Move & Cast' }).click({ timeout: 3000 }).catch(() => {});
    else if (await page.getByRole('button', { name: /^End turn/ }).isVisible().catch(() => false)) await page.getByRole('button', { name: /^End turn/ }).click({ timeout: 3000 }).catch(() => {});
    else {
      const draw = page.locator('.discard-draw button.primary');
      if (await draw.isVisible().catch(() => false)) await draw.first().click({ timeout: 3000 }).catch(() => {});
    }
    await page.waitForTimeout(300);
  };
  const active = await sample(page, SECONDS * 2, play);
  results[name] = { idle, active };
  console.log(name, JSON.stringify({ idle, active }));
  await ctx.close();
}
await browser.close();
if (process.env.OUT) (await import('node:fs')).writeFileSync(process.env.OUT, JSON.stringify(results, null, 2));
