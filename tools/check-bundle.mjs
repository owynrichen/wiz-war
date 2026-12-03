// Bundle size budgets (ADR 001): fails if the gzipped client bundles grow past their budgets.
// Usage: node tools/check-bundle.mjs   (after `npm run build`)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dir = new URL('../packages/client/dist/static/', import.meta.url).pathname;
const KB = 1024;
// what the first screen downloads: the entry script, every chunk it preloads, and its stylesheets (index.html)
const html = readFileSync(new URL('../packages/client/dist/index.html', import.meta.url), 'utf8');
const linked = (re) => [...html.matchAll(re)].map((x) => x[1].replace(/^\/static\//, ''));
const firstJs = new Set(linked(/<(?:script[^>]*src|link[^>]*rel="modulepreload"[^>]*href)="([^"]+\.js)"/g));
const firstCss = new Set(linked(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+\.css)"/g));
const budgets = [
  { name: '2D app (entry + preloaded chunks)', match: (f) => firstJs.has(f), max: 150 * KB },
  { name: '3D board (Board3D-*.js)', match: /^Board3D-.*\.js$/, max: 300 * KB },
  { name: 'glTF loader (Gltf-*.js, loaded only when a model exists)', match: /^Gltf-.*\.js$/, max: 40 * KB },
  { name: 'Library (Library-*.js + LibraryPreview3D-*.js + SoundPreview-*.js)', match: /^(Library(Preview3D)?|SoundPreview)-.*\.js$/, max: 20 * KB },
  // OpenTelemetry SDK (wiz-war-hml/ydz): loaded after the first paint, never with telemetry off
  { name: 'telemetry SDK (telemetrySdk-*.js, lazy)', match: /^telemetrySdk-.*\.js$/, max: 50 * KB },
  // the first screen is the painted main menu: base styles, tokens, the shared components and the menu shell; the
  // board, game, Library, rules, settings and picker styles load with their own chunks
  { name: 'first-screen styles (linked from index.html)', match: (f) => firstCss.has(f), max: 8 * KB },
  // spec 007 FR-002/FR-009: the self-hosted display and heading faces (Latin + Latin Extended subsets)
  { name: 'UI fonts (*.woff2)', match: /\.woff2$/, max: 60 * KB },
];
let failed = false;
const files = readdirSync(dir);
for (const b of budgets) {
  const hits = files.filter((f) => (typeof b.match === 'function' ? b.match(f) : b.match.test(f)));
  if (!hits.length) {
    console.error(`✗ ${b.name}: no file found`);
    failed = true;
    continue;
  }
  const size = hits.reduce((n, f) => n + gzipSync(readFileSync(join(dir, f))).length, 0);
  const ok = size <= b.max;
  if (!ok) failed = true;
  console.log(`${ok ? '✓' : '✗'} ${b.name}: ${(size / KB).toFixed(1)} KB gzipped (budget ${b.max / KB} KB)`);
}
process.exit(failed ? 1 : 0);
