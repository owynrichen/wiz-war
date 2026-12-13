// Selecting a hand card in 3D must not build anything on demand (wiz-war-tk7o: 0.6 s and 9.4 s Board3D frames on
// +665 when a card was tapped). Starts a 3D match, lets the board settle and the warm-up finish, then selects and
// deselects every usable hand card, reading the renderer's program, geometry and texture counts and the long
// animation frames around each tap.
// A diagnostic, not in CI (frame times depend on the machine). The server needs the scenario's hand:
//   E2E_SCENARIO="$(cat e2e/card-select-scenario.json)" PORT=3417 npm start -w @wizwar/server
// Usage: BASE=http://localhost:3417 [GPU=1] [BROWSER=webkit] [SETTLE_MS=12000] [QS='&quality=high&paint=hybrid'] [MAX_MS=250] [DEBUG=1] node e2e/card-select-frames.mjs
import { launch } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const MAX_MS = Number(process.env.MAX_MS ?? 250);
const browser = await launch(process.env.GPU ? { args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-gpu'] } : undefined);
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => !/^ResizeObserver loop|api\/telemetry\//.test(e.message) && errors.push(e.message));
await page.addInitScript(() => {
  window.__loaf = [];
  try {
    new PerformanceObserver((l) =>
      l.getEntries().forEach((e) =>
        window.__loaf.push({
          at: e.startTime,
          ms: e.duration,
          render: e.renderStart ? e.startTime + e.duration - e.renderStart : 0,
          scripts: (e.scripts ?? []).map((x) => `${x.invoker} ${x.sourceFunctionName || ''} ${Math.round(x.duration)}ms fl${Math.round(x.forcedStyleAndLayoutDuration)}`),
        }),
      ),
    ).observe({ type: 'long-animation-frame', buffered: false });
  } catch {
    // no LoAF (WebKit): gaps between animation frames instead
    let last = 0;
    const tick = (t) => {
      if (last && t - last > 50) window.__loaf.push({ at: last, ms: t - last, scripts: [] });
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
});
await page.goto(`${base}/?view=3d&debug3d&perf${process.env.QS ?? ''}`);
await page.getByLabel('Players').selectOption('2');
await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
await page.locator('.board3d canvas').waitFor({ timeout: 90000 });
await page.waitForFunction(() => window.__wizwar3d?.gl, null, { timeout: 90000 });
// my turn, the board settled (warm-up and the dressing in)
await page.locator('.hand3d .card.usable').first().waitFor({ timeout: 120000 });
await page.waitForTimeout(Number(process.env.SETTLE_MS ?? 12000));
const info = () =>
  page.evaluate(() => {
    const i = window.__wizwar3d.gl.info;
    return { programs: i.programs?.length ?? 0, geometries: i.memory.geometries, textures: i.memory.textures, keys: (i.programs ?? []).map((p) => `${p.name}#${p.id}`) };
  });
const env = await page.evaluate(() => {
  const c = window.__wizwar3d.gl.getContext();
  const d = c.getExtension('WEBGL_debug_renderer_info');
  return { gpu: String(c.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : c.RENDERER)), look: window.__wizwarPaint?.get?.() ?? 'none', parallel: !!c.getExtension('KHR_parallel_shader_compile') };
});
console.log(env);
const rows = [];
// a control: the same wait with no tap (the warm-up or the dressing still arriving would show here too)
for (let k = 0; k < 2; k++) {
  const a = await info();
  await page.waitForTimeout(2300);
  const b = await info();
  rows.push({ name: '(no tap)', programs: `${a.programs}→${b.programs}→${b.programs}`, geometries: `${a.geometries}→${b.geometries}`, textures: `${a.textures}→${b.textures}`, worstFrameMs: 0 });
}
const n = await page.locator('.hand3d .card.usable').count();
for (let k = 0; k < n; k++) {
  if (k >= (await page.locator('.hand3d .card.usable').count())) break;
  const card = page.locator('.hand3d .card.usable').nth(k);
  const name =
    (
      (await card
        .locator('.card-name')
        .textContent()
        .catch(() => '')) ?? ''
    ).trim() || `card ${k}`;
  const before = await info();
  const t0 = await page.evaluate(() => performance.now());
  await card.click({ force: true });
  await page.waitForTimeout(1500);
  const mid = await info();
  await card.click({ force: true });
  await page.waitForTimeout(800);
  const after = await info();
  const worst = await page.evaluate((t0) => Math.max(0, ...window.__loaf.filter((f) => f.at >= t0).map((f) => f.ms)), t0);
  const row = {
    name,
    programs: `${before.programs}→${mid.programs}→${after.programs}`,
    geometries: `${before.geometries}→${mid.geometries}→${after.geometries}`,
    textures: `${before.textures}→${mid.textures}→${after.textures}`,
    worstFrameMs: Math.round(worst),
  };
  rows.push(row);
  const fresh = mid.keys.filter((x) => !before.keys.includes(x));
  if (fresh.length) console.log(name, 'new programs', fresh.join(', '));
  if (process.env.DEBUG) console.log(JSON.stringify(await page.evaluate((t0) => window.__loaf.filter((f) => f.at >= t0 && f.ms > 50), t0)));
  if (process.env.DEBUG) console.log(row);
}
console.table(rows);
await browser.close();
const bad = rows.filter((r) => r.name !== '(no tap)' && (r.worstFrameMs > MAX_MS || r.programs.split('→')[0] !== r.programs.split('→')[1]));
if (errors.length) console.error(errors.join('\n'));
if (bad.length || errors.length) {
  console.error(`card selection built on demand or stalled: ${bad.map((r) => r.name).join(', ')}`);
  process.exit(1);
}
console.log(`ok: ${rows.length} cards, worst frame ${Math.max(0, ...rows.map((r) => r.worstFrameMs))} ms, no new programs`);
