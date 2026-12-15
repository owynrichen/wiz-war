// Review frames of the Classic Grimoire effects (wiz-war-420k.18): each Library effect page's 3D and 2D previews at a few
// moments after "Play effect", and an index.html over them. Usage: BASE=http://localhost:5299 OUT=dir node tools/grimoire-vfx-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:5299';
const out = process.env.OUT ?? 'grimoire-vfx';
const EFFECTS = {
  'sector-slide': 'Swap Sectors',
  'lair-swirl': 'Trade Lairs',
  'seam-close': 'Abolish Portals (the seam closes)',
  'seam-open': 'Renew Portals (the seam opens)',
  'wave-ring': 'Wall of Water',
  'shadow-veil': 'Wall of Shadow',
  'hasp-decal': 'Remove Lock',
  'spectral-chain': 'Drag',
  'mirror-flash': 'Reflection',
  'face-flash': 'Ugly',
  'speed-trail': 'Power Run',
  'foe-tint': 'Teleport Foe',
};
// the 3D and 2D previews, one above the other
const panels = (page) =>
  page.evaluate(() => {
    const r = [...document.querySelectorAll('.library-fx-panel, .library-stage')].map((e) => e.getBoundingClientRect());
    const x = Math.min(...r.map((q) => q.left));
    const y = Math.min(...r.map((q) => q.top));
    return { x, y, width: Math.max(...r.map((q) => q.right)) - x, height: Math.max(...r.map((q) => q.bottom)) - y };
  });
const TIMES = [100, 200, 250, 300];
mkdirSync(out, { recursive: true });
// the GPU on a Mac (software GL elsewhere)
const browser = await chromium.launch(process.platform === 'darwin' ? {} : { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const rows = [];
for (const [id, name] of Object.entries(EFFECTS)) {
  await page.goto(`${base}/library/effects/${id}`);
  await page.locator('.library-stage canvas').waitFor({ timeout: 30000 });
  // the plain look (the painterly Hybrid one renders black on software GL)
  await page.getByRole('button', { name: 'Off', exact: true }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Play effect' }).click();
  const files = [];
  for (const [i, ms] of TIMES.entries()) {
    await page.waitForTimeout(ms);
    // the 2D board's CSS animations are held at the same moments, so frames match across effects
    await page.evaluate(
      (t) =>
        document.getAnimations().forEach((a) => {
          a.pause();
          a.currentTime = t;
        }),
      [350, 700, 1000, 1400][i],
    );
    const f = `${id}-${i}.png`;
    await page.screenshot({ path: `${out}/${f}`, clip: await panels(page) });
    files.push(f);
  }
  rows.push(`<section><h2>${name} <small>(${id})</small></h2><div>${files.map((f) => `<img src="${f}" alt="${id} frame">`).join('')}</div></section>`);
}
writeFileSync(
  `${out}/index.html`,
  `<!doctype html><meta charset="utf-8"><title>Classic Grimoire effects</title><style>body{background:#1a1a14;color:#e8d48a;font:15px system-ui;margin:20px}h2 small{color:#6b6a2e}div{display:flex;gap:8px;flex-wrap:wrap}img{width:480px;border:1px solid #6b6a2e}</style><h1>Classic Grimoire bespoke effects (wiz-war-420k.18)</h1><p>Each: the 3D and 2D previews at four moments after Play effect. Olive #6b6a2e, parchment gold #e8d48a.</p>${rows.join('')}`,
);
await browser.close();
