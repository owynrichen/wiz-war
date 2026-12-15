// Review clips of the Classic Grimoire effects (wiz-war-420k.18): each Library effect page's 3D and 2D previews
// recorded while the effect plays twice (once at full speed, once at the Library's slow speed when offered), cropped
// to the previews, and an index.html over them. Usage:
//   BASE=http://localhost:5299 OUT=dir node tools/grimoire-vfx-shots.mjs
// Needs Playwright's ffmpeg (npx playwright install ffmpeg) for the crop; without it the full-page videos are kept.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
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
const VIEW = { width: 1400, height: 900 };

/** Playwright's own ffmpeg build (it has crop and the VP9 encoder). */
function ffmpeg() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
  if (!existsSync(root)) return null;
  const dir = readdirSync(root)
    .filter((d) => d.startsWith('ffmpeg-'))
    .sort()
    .pop();
  if (!dir) return null;
  const bin = readdirSync(join(root, dir)).find((f) => f.startsWith('ffmpeg'));
  return bin ? join(root, dir, bin) : null;
}

// the 3D and 2D previews, side by side or one above the other (even sizes, for the encoder)
const panels = (page) =>
  page.evaluate(() => {
    const r = [...document.querySelectorAll('.library-fx-panel, .library-stage')].map((e) => e.getBoundingClientRect());
    const x = Math.max(0, Math.floor(Math.min(...r.map((q) => q.left))));
    const y = Math.max(0, Math.floor(Math.min(...r.map((q) => q.top))));
    const w = Math.min(innerWidth - x, Math.ceil(Math.max(...r.map((q) => q.right)) - x));
    const h = Math.min(innerHeight - y, Math.ceil(Math.max(...r.map((q) => q.bottom)) - y));
    return { x, y, w: w - (w % 2), h: h - (h % 2) };
  });

mkdirSync(out, { recursive: true });
const ff = ffmpeg();
// the GPU on a Mac (software GL elsewhere)
const browser = await chromium.launch(process.platform === 'darwin' ? {} : { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const rows = [];
for (const [id, name] of Object.entries(EFFECTS)) {
  const raw = join(out, `raw-${id}`);
  const ctx = await browser.newContext({ viewport: VIEW, recordVideo: { dir: raw, size: VIEW } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(`${base}/library/effects/${id}`);
  await page.locator('.library-stage canvas').waitFor({ timeout: 30000 });
  // the plain look (the painterly Hybrid one renders black on software GL)
  await page.getByRole('button', { name: 'Off', exact: true }).click();
  await page.waitForTimeout(2000);
  const box = await panels(page);
  const from = (Date.now() - t0) / 1000;
  await page.getByRole('button', { name: 'Play effect' }).click();
  await page.waitForTimeout(2600);
  await page.getByRole('button', { name: 'Play effect' }).click();
  await page.waitForTimeout(2600);
  const to = (Date.now() - t0) / 1000;
  const video = page.video();
  await ctx.close();
  const src = await video.path();
  const file = `${id}.webm`;
  if (ff) {
    execFileSync(ff, [
      '-y',
      '-loglevel',
      'error',
      '-ss',
      from.toFixed(2),
      '-to',
      to.toFixed(2),
      '-i',
      src,
      '-vf',
      `crop=${box.w}:${box.h}:${box.x}:${box.y}`,
      '-c:v',
      'libvpx-vp9',
      '-b:v',
      '2M',
      '-deadline',
      'realtime',
      join(out, file),
    ]);
  } else renameSync(src, join(out, file));
  rmSync(raw, { recursive: true, force: true });
  rows.push(`<section><h2>${name} <small>(${id})</small></h2><video src="${file}" autoplay loop muted playsinline controls></video></section>`);
  console.log(`${id}: ${file}`);
}
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>Classic Grimoire effects</title><style>body{background:#1a1a14;color:#e8d48a;font:15px system-ui;margin:20px}h2 small{color:#6b6a2e}section{display:inline-block;vertical-align:top;margin:0 16px 24px 0}video{width:640px;border:1px solid #6b6a2e}</style><h1>Classic Grimoire bespoke effects (wiz-war-420k.18)</h1><p>Each clip: the Library's 3D and 2D previews, the effect played twice. Olive #6b6a2e, parchment gold #e8d48a. Spec 019 §6.</p>${rows.join('')}`,
);
await browser.close();
