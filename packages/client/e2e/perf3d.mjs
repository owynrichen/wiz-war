// 3D board frame-time profile (wiz-war-8ew.42): a 4-player AI match in 3D at phone, tablet and desktop sizes,
// with the CPU throttled, reporting requestAnimationFrame deltas (median/p95) while idle on your turn and while
// the AIs play (moves, hits, effects), plus draw calls, triangles and lights from renderer.info (?perf).
// Also: load time and bytes, GPU memory (textures, an estimate in MB), shader compiles that cost a frame, and long frames.
// Usage: BASE=http://localhost:3130 node e2e/perf3d.mjs   (PROFILES=phone,tablet,desktop  SECONDS=10  THROTTLE=4
//   FOCUS=spotlight|vignette|off  PAINT=<mode> (wiz-war-8ew.48)  QUALITY=high|low  BUDGET=1 (fail over budget)  GPU=1 (headed, real GPU)  PROGRAMS=1 (new shaders)
//   LOAF=1 (long frames with their scripts)  TEXLIST=1 (every texture)  OUT=file.json
//   BESTIAL=1 (a Bestial Forces match: perf3dCreatures puts six creatures on the board)
//   BROWSER=webkit (Safari's engine; no CPU throttling there)  PROFILES=phone440 (440x796 @3x, wiz-war-gg6))
import { chromium, webkit } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3130';
const SECONDS = Number(process.env.SECONDS ?? 10);
const LONG_SECONDS = Number(process.env.LONG_SECONDS ?? 15);
const THROTTLE = Number(process.env.THROTTLE ?? (process.env.GPU ? 1 : 4));
const PROFILES = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  tablet: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone440: { viewport: { width: 440, height: 796 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};
const pick = (process.env.PROFILES ?? 'phone,tablet,desktop').split(',');
// GPU=1: a headed window on the real GPU (frame times are then the machine's own, unthrottled unless THROTTLE is set)
const GPU = !!process.env.GPU;
const WEBKIT = process.env.BROWSER === 'webkit';
const browser = await (WEBKIT ? webkit : chromium).launch(
  WEBKIT
    ? { headless: !GPU }
    : GPU
      ? {
          headless: false,
          args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'],
        }
      : { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] },
);

const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0;
  return {
    frames: s.length,
    median: +q(0.5).toFixed(1),
    p90: +q(0.9).toFixed(1),
    p95: +q(0.95).toFixed(1),
    p99: +q(0.99).toFixed(1),
    under16: +((100 * s.filter((x) => x <= 16.7).length) / Math.max(1, s.length)).toFixed(0),
  };
};

async function sample(page, secs, act) {
  await page.evaluate(() => {
    const w = window;
    w.__dt = [];
    w.__info = [];
    w.__loaf = [];
    w.__loafObs?.disconnect();
    w.__loafObs = new PerformanceObserver((l) => {
      for (const e of l.getEntries())
        w.__loaf.push({
          d: Math.round(e.duration),
          render: Math.round(e.renderStart ? e.startTime + e.duration - e.renderStart : 0),
          scripts: e.scripts.map((x) => `${x.invoker}|${x.sourceFunctionName}@${(x.sourceURL || '').split('/').pop()}:${x.sourceCharPosition} ${Math.round(x.duration)}`).slice(0, 4),
        });
    });
    try {
      w.__loafObs.observe({ type: 'long-animation-frame' });
    } catch {}
    let last = performance.now();
    const tick = (now) => {
      w.__dt.push(now - last);
      last = now;
      const i = w.__wizwar3d?.gl?.info;
      // the last render's counts, and whether it also redrew the shadow map (about as many calls again: see ShadowCache)
      const su = w.__wizwar3d?.gl?.shadowUpdates ?? 0;
      if (i) w.__info.push([i.render.calls, i.render.triangles, w.__dt.length % 30 === 1 ? (w.__wizwar3d.lights?.() ?? -1) : -1, i.programs?.length ?? 0, su !== w.__su, i.render.frame]);
      w.__su = su;
      w.__raf = requestAnimationFrame(tick);
    };
    w.__raf = requestAnimationFrame(tick);
  });
  const end = Date.now() + secs * 1000;
  while (Date.now() < end) await (act ? act() : page.waitForTimeout(500));
  const { dt, info, loaf } = await page.evaluate(() => (cancelAnimationFrame(window.__raf), { dt: window.__dt.slice(1), info: window.__info, loaf: window.__loaf }));
  if (process.env.LOAF) for (const l of loaf.filter((x) => x.d > 60)) console.log('loaf', JSON.stringify(l));
  const max = (k) => Math.max(0, ...info.map((r) => r[k]));
  // the scene's own cost: frames that redrew shadows too are budgeted by maxCalls' report, not the median (with a
  // handful of frames on a slow runner, two shadow frames in three doubled the median)
  const plain = info.filter((r) => !r[4]);
  // a few slow frames can all be shadow frames: wait for a plain one (still a frame of this scene, a moment later)
  if (!plain.length)
    plain.push(
      ...(await page
        .evaluate(
          () =>
            new Promise((ok) => {
              const w = window;
              const end = performance.now() + 20000;
              let su = w.__wizwar3d?.gl?.shadowUpdates ?? 0;
              const tick = () => {
                const g = w.__wizwar3d?.gl;
                const now = g?.shadowUpdates ?? 0;
                if (g && now === su) return ok([[g.info.render.calls, g.info.render.triangles, -1, g.info.programs?.length ?? 0, false]]);
                su = now;
                if (performance.now() < end) requestAnimationFrame(tick);
                else ok([]);
              };
              requestAnimationFrame(tick);
            }),
        )
        .catch(() => [])),
    );
  const medPlain = (k) => stats((plain.length ? plain : info).map((r) => r[k])).median;
  // hitches: frames over 50 ms (shader compiles when a new material or effect first draws show up here)
  // frames that built new shader programs
  const compiles = info.filter((r, i) => i > 0 && r[3] > info[i - 1][3]).length;
  const long = (ms) => loaf.filter((l) => l.d > ms).length;
  return {
    ...stats(dt),
    compiles,
    max: +Math.max(0, ...dt).toFixed(1),
    hitches: dt.filter((d) => d > 50).length,
    long100: long(100),
    long250: long(250),
    calls: medPlain(0),
    maxCalls: max(0),
    tris: medPlain(1),
    lights: max(2),
    programs: max(3),
    // renders per display frame: under 1 when the board idles at a lower rate (render on demand, wiz-war-gg6)
    rendered: info.length > 1 ? +((info[info.length - 1][5] - info[0][5]) / (info.length - 1)).toFixed(2) : 0,
  };
}

// bytes fetched by kind (model, texture, script) and the total
function loadInfo() {
  const out = {};
  for (const e of performance.getEntriesByType('resource')) {
    const ext = /\.(\w+)(\?|$)/.exec(new URL(e.name).pathname)?.[1] ?? '';
    const kind = ext === 'glb' ? 'model' : /^(png|webp|jpe?g|ktx2|avif)$/.test(ext) ? 'texture' : ext === 'js' ? 'script' : 'other';
    out[kind] = (out[kind] ?? 0) + (e.encodedBodySize || e.transferSize || 0);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [`${k}KB`, Math.round(v / 1024)]));
}
// GPU memory: renderer.info counts plus an estimate of texture bytes (RGBA8 with mips, or the compressed size)
function memInfo() {
  const w = window.__wizwar3d;
  const seen = new Set();
  const big = [];
  let bytes = 0;
  w.scene.traverse((o) => {
    for (const m of [o.material].flat()) {
      if (!m) continue;
      for (const v of Object.values(m)) {
        if (!v?.isTexture || seen.has(v)) continue;
        seen.add(v);
        const img = v.image ?? {};
        const wd = img.width ?? 0;
        const ht = img.height ?? 0;
        if (v.isCompressedTexture) bytes += (v.mipmaps ?? []).reduce((a, mm) => a + (mm.data?.byteLength ?? 0), 0) || wd * ht;
        else bytes += wd * ht * 4 * (v.generateMipmaps === false ? 1 : 1.33);
        big.push([`${o.name || o.parent?.name || o.type}/${m.name}`, `${wd}x${ht}`, v.isCompressedTexture ? 'ktx2' : img.constructor?.name]);
      }
    }
  });
  const i = w.gl.info;
  return {
    geometries: i.memory.geometries,
    textures: i.memory.textures,
    sceneTextures: seen.size,
    textureMB: +(bytes / 1048576).toFixed(1),
    programs: i.programs?.length ?? 0,
    ...(new URLSearchParams(location.search).has('texlist') ? { list: big } : {}),
  };
}

// Budgets per profile (wiz-war-8ew.47), checked with BUDGET=1 (CI runs phone and desktop). Phone and tablet start in low
// quality (1024 px texture cap, no shadows), desktop in high. Frame times under software WebGL with the CPU throttled
// swing with the machine's load, so they're reported, not budgeted (judge them on the real-GPU run, GPU=1); draw
// calls, triangles, texture memory and lights are what the scene itself costs, and are budgeted. Long animation
// frames (main-thread work over 100 and 250 ms, wiz-war-7cs) are counted unthrottled for LONG_SECONDS after the board
// has settled, with the AIs playing a fixed-seed match (E2E_SCENARIO seed "perf"), and budgeted with headroom for
// CI's software GL (locally 0 to 1 over 100 ms, none over 250). Measured: docs/architecture/rendering-3d.md.
const BUDGETS = {
  phone440: { calls: 330, tris: 130000, textureMB: 130, lights: 14, over100: 6, over250: 2 },
  phone: { calls: 330, tris: 130000, textureMB: 130, lights: 14, over100: 6, over250: 2 },
  tablet: { calls: 330, tris: 130000, textureMB: 130, lights: 14, over100: 6, over250: 2 },
  desktop: { calls: 360, tris: 130000, textureMB: 360, lights: 14, over100: 6, over250: 2 },
};
const over = [];
function check(name, r) {
  const b = BUDGETS[name];
  const got = {
    calls: Math.max(r.idle.calls, r.active.calls),
    tris: Math.max(r.idle.tris, r.active.tris),
    textureMB: r.mem.textureMB,
    lights: Math.max(r.idle.lights, r.active.lights),
    over100: r.long.over100,
    over250: r.long.over250,
  };
  for (const k of Object.keys(b)) if (got[k] > b[k]) over.push(`${name}: ${k} ${got[k]} over the budget of ${b[k]}`);
}

/** memInfo once the scene's texture set has stopped changing (same textures and bytes for 3 s, at most 60 s). */
async function settledMem(page) {
  let last = null;
  let same = 0;
  for (let end = Date.now() + 60000; Date.now() < end; await page.waitForTimeout(1000)) {
    const m = await page.evaluate(memInfo);
    if (last && m.sceneTextures === last.sceneTextures && m.textureMB === last.textureMB) {
      if (++same >= 3) return m;
    } else same = 0;
    last = m;
  }
  return { ...last, unsettled: true };
}

const results = {};
for (const name of pick) {
  const ctx = await browser.newContext(PROFILES[name]);
  const page = await ctx.newPage();
  const cdp = WEBKIT ? null : await ctx.newCDPSession(page);
  await page.goto(
    `${base}/?view=3d&debug3d&perf${process.env.TEXLIST ? '&texlist' : ''}${process.env.FOCUS ? `&focus=${process.env.FOCUS}` : ''}${process.env.PAINT ? `&paint=${process.env.PAINT}` : ''}${process.env.QUALITY ? `&quality=${process.env.QUALITY}` : ''}`,
  );
  await page.getByLabel('Players').selectOption('4');
  await page.getByLabel('Fill empty seats with').selectOption('competitive');
  await page.getByRole('button', { name: 'Create match' }).dispatchEvent('click');
  // BESTIAL=1: a Bestial Forces match (the scenario puts creatures on the board)
  if (process.env.BESTIAL) {
    const box = page.getByRole('checkbox', { name: /Bestial Forces/ });
    await box.waitFor({ timeout: 20000 });
    if (!(await box.isChecked())) await box.dispatchEvent('click');
    await page.waitForFunction(() => [...document.querySelectorAll('input[type=checkbox]')].some((b) => b.checked && b.closest('label')?.textContent?.includes('Bestial')), null, { timeout: 10000 });
  }
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Start match' }).dispatchEvent('click');
  await page.locator('.board3d canvas').waitFor({ timeout: 60000 });
  const canvasMs = Date.now() - t0;
  await page
    .locator('.board3d-setup')
    .waitFor({ state: 'detached', timeout: 60000 })
    .catch(() => {});
  const readyMs = Date.now() - t0;
  await page.waitForTimeout(Number(process.env.SETTLE ?? 12000));
  // texture memory is budgeted on the settled board before anyone plays: models and their textures stream in (and are
  // re-capped at 1024 px on low quality) after the canvas shows, so wait until the estimate stops changing; measured
  // after the AIs had played it swung 114-168 MB with whatever spells, effects and items happened to be on the board
  const settled = await settledMem(page);
  const load = { canvasMs, readyMs, ...(await page.evaluate(loadInfo)) };
  if (process.env.SHADOW_TOGGLE) {
    // wiz-war-ce5: flip Settings → Graphics shadows off and on a few times on the settled board; the worst frame
    // after each flip (a shader recompile shows up here) and the programs it built
    const flips = [];
    for (const on of [null, false, true, false, true]) {
      flips.push(
        await page.evaluate(async (on) => {
          const w = window;
          const gl = w.__wizwar3d.gl;
          const progs = gl.info.programs.length;
          const dts = [];
          await new Promise((r) => requestAnimationFrame(r));
          if (on !== null) w.__wizwar3d.setSetting('graphics.shadows', on);
          let last = performance.now();
          for (let i = 0; i < 20; i++) {
            await new Promise((r) => requestAnimationFrame(r));
            const now = performance.now();
            dts.push(now - last);
            last = now;
          }
          return { on, maxMs: Math.round(Math.max(...dts)), newPrograms: gl.info.programs.length - progs };
        }, on),
      );
      await page.waitForTimeout(1500);
    }
    console.log(name, 'shadow toggle', JSON.stringify(flips));
    results[name] = { shadowToggle: flips };
    await ctx.close();
    continue;
  }
  // effects: end turns and let the AIs move, fight and cast
  const play = async () => {
    const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
    if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 3000 }).catch(() => {});
    else if (
      await page
        .getByRole('button', { name: 'End Move & Cast' })
        .isVisible()
        .catch(() => false)
    )
      await page
        .getByRole('button', { name: 'End Move & Cast' })
        .click({ timeout: 3000 })
        .catch(() => {});
    else if (
      await page
        .getByRole('button', { name: /^End turn/ })
        .isVisible()
        .catch(() => false)
    )
      await page
        .getByRole('button', { name: /^End turn/ })
        .click({ timeout: 3000 })
        .catch(() => {});
    else {
      const draw = page.locator('.discard-draw button.primary');
      if (await draw.isVisible().catch(() => false))
        await draw
          .first()
          .click({ timeout: 3000 })
          .catch(() => {});
    }
    await page.waitForTimeout(300);
  };
  // long frames after interactive (wiz-war-7cs): the AIs playing, CPU not throttled, every animation frame over
  // 100 and 250 ms (the main-thread hangs players feel: shader builds, uploads, big React commits)
  const longs = await sample(page, LONG_SECONDS, play);
  await cdp?.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  // idle: your turn, nothing happening but ambient animation (bobbing treasures, glow pulses, torches)
  const progs = () => page.evaluate(() => window.__wizwar3d.gl.info.programs.map((p) => p.name + ':' + p.cacheKey.length));
  const before = new Set(await progs());
  const idle = await sample(page, SECONDS);
  const active = await sample(page, SECONDS * 2, play);
  const mem = { ...settled, afterPlayMB: (await page.evaluate(memInfo)).textureMB };
  if (process.env.PROGRAMS) {
    console.log(
      'new programs',
      (await progs()).filter((p) => !before.has(p)),
    );
    const keys = await page.evaluate(() => window.__wizwar3d.gl.info.programs.map((p) => [p.name, p.cacheKey]));
    const old = keys.filter(([n, k]) => before.has(n + ':' + k.length));
    for (const [n, k] of keys.filter(([n, k]) => !before.has(n + ':' + k.length))) {
      const sib = old.find(([m]) => m === n) ?? old[0];
      const a = k.split(','),
        b = sib[1].split(',');
      console.log(
        '  ',
        n || '(unnamed)',
        'vs',
        sib[0],
        a
          .map((x, i) => (x !== b[i] ? `${i}:${x}/${b[i]}` : ''))
          .filter(Boolean)
          .slice(0, 12)
          .join(' '),
        '|',
        k.slice(0, 160),
      );
    }
  }
  results[name] = { load, mem, long: { seconds: LONG_SECONDS, over100: longs.long100, over250: longs.long250, max: longs.max }, idle, active };
  console.log(name, JSON.stringify(results[name]));
  if (process.env.BUDGET) check(name, results[name]);
  await ctx.close();
}
await browser.close();
if (process.env.OUT) (await import('node:fs')).writeFileSync(process.env.OUT, JSON.stringify(results, null, 2));
if (over.length) {
  console.error(`✗ 3D performance budgets:\n  ${over.join('\n  ')}`);
  process.exit(1);
}
if (process.env.BUDGET) console.log('✓ 3D performance within budget');
