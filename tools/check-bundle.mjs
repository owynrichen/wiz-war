// Bundle size budgets (ADR 001): fails if the gzipped client bundles grow past their budgets.
// Usage: node tools/check-bundle.mjs   (after `npm run build`)
import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
// a pure-JS gzip at a fixed level, so every machine and Node version gets the same sizes (node:zlib's output depends
// on the zlib build Node ships with)
import { gzipSync as fflateGzip } from 'fflate';

const dir = new URL('../packages/client/dist/static/', import.meta.url).pathname;
const KB = 1024;
const gzipSize = (buf) => fflateGzip(buf, { level: 9, mem: 8, mtime: 0 }).length;
// what the first screen downloads: the entry script, every chunk it preloads, and its stylesheets (index.html)
const html = readFileSync(new URL('../packages/client/dist/index.html', import.meta.url), 'utf8');
const linked = (re) => [...html.matchAll(re)].map((x) => x[1].replace(/^\/static\//, ''));
const firstJs = new Set(linked(/<(?:script[^>]*src|link[^>]*rel="modulepreload"[^>]*href)="([^"]+\.js)"/g));
const firstCss = new Set(linked(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+\.css)"/g));
const budgets = [
  // 125 KB (was 140): the expansion schools load on demand (wiz-war-pjh.5); the core keeps their hooks, the teleport
  // rule and the block steps (about 3.5 KB). The art manifest's menu part only (wiz-war-czh.29), and the cards' data
  // and the engine's messages load after the first screen (engine-text, wiz-war-pjh.5). 128 KB (wiz-war-czh.30):
  // React DOM is about half of it; room for the Classic Grimoire's core hooks (its cards load on demand)
  { name: '2D app (entry + preloaded chunks)', match: (f) => firstJs.has(f), max: 128 * KB },
  // the engine's part of the first screen: school names, looks, the art manifest's menu part, the protocol and the
  // server's messages
  { name: 'engine on the first screen (engine-core-*.js)', match: /^engine-core-.*\.js$/, max: 8 * KB },
  // the cards' data and the engine's messages: fetched while the menu is idle, needed by every screen with cards
  { name: 'cards and engine text (engine-text-*.js, after the first screen)', match: /^engine-text-.*\.js$/, max: 24 * KB },
  // the rules engine and the base schools' behaviour (by card kind, not school: one chunk), loaded with the game
  { name: 'rules engine (engine-rules-*.js, with the game)', match: /^engine-rules-.*\.js$/, max: 66 * KB },
  { name: '3D board (Board3D-*.js)', match: /^Board3D-.*\.js$/, max: 110 * KB },
  { name: 'glTF loader (Gltf-*.js, loaded only when a model exists)', match: /^Gltf-.*\.js$/, max: 30 * KB },
  // the tutorial (wiz-war-3e3.4.2.4): its own chunk with its text, loaded only when a tutorial starts
  { name: 'tutorial (TutorialGame-*.js, lazy)', match: /^TutorialGame-.*\.js$/, max: 12 * KB },
  // the Card Workshop (specs/012-card-creator): its chunk with its text and the sandbox screen; the sandbox's AI worker
  // bundles its own engine and AI (loaded only when a card is tried); 85 KB: the expansion schools load on
  // demand (wiz-war-pjh.5), the core's share of them and the v3/v4 block steps stay
  // 15 KB (specs/016-workshop-improvements, wiz-war-czh.30): the sandbox's tools (Reset, Cast again, Skip, set-ups)
  // and the hooks for the look in play; the result panel, the set-up dialog, the pickers and their text are lazy
  // chunks of their own (the lines after)
  { name: 'Card Workshop (Workshop-*.js + Sandbox-*.js, lazy)', match: /^(Workshop|Sandbox)-.*\.js$/, max: 15 * KB },
  // the redesigned editor (specs/020-workshop-redesign): its sections and the Workshop's controls, lazy chunks of their own
  { name: 'Workshop editor, controls and preview (Editor, workshopControls, Preview, en.fx; lazy)', match: /^(Editor|workshopControls|Preview|en\.fx)-.*\.js$/, max: 10 * KB },
  { name: 'sandbox result panel and set-ups (SandboxResult-*.js + SandboxSetup-*.js, lazy)', match: /^Sandbox(Result|Setup)-.*\.js$/, max: 4 * KB },
  // the look in play and the art picker (specs/016-workshop-improvements WS-3), with their text
  { name: 'look-in-play picker (FxPicker-*.js, lazy)', match: /^FxPicker-.*\.js$/, max: 6 * KB },
  { name: 'look-in-play 3D vignette (FxStage3D-*.js, lazy; the 3D effect code is shared chunks)', match: /^FxStage3D-.*\.js$/, max: 3 * KB },
  { name: 'block editor (BlockEditor-*.js, lazy: cards built from blocks)', match: /^BlockEditor-.*\.js$/, max: 6 * KB },
  // the expansion schools' rules and cards: one chunk per school, loaded only for the matches, replays, sandboxes and
  // packs that use it (and the Library and rules: all of them), each with its expansion's shared code (wiz-war-pjh.5)
  { name: 'Malefic Curses shared code (engine-malefic-*.js, the hexes)', match: /^engine-malefic-.*\.js$/, max: 2 * KB },
  { name: 'Hexcraft (engine-hexcraft-*.js, on demand)', match: /^engine-hexcraft-.*\.js$/, max: 5 * KB },
  { name: 'Chaos (engine-chaos-*.js, on demand)', match: /^engine-chaos-.*\.js$/, max: 6 * KB },
  { name: 'Necromancy (engine-necromancy-*.js, on demand)', match: /^engine-necromancy-.*\.js$/, max: 5 * KB },
  { name: 'Bestial Forces creature system (engine-bestial-*.js, with any of its schools)', match: /^engine-bestial-.*\.js$/, max: 12 * KB },
  { name: 'Mythology (engine-mythology-*.js, on demand)', match: /^engine-mythology-.*\.js$/, max: 10 * KB },
  { name: 'Totem (engine-totem-*.js, on demand)', match: /^engine-totem-.*\.js$/, max: 5 * KB },
  { name: 'Draconic (engine-draconic-*.js, on demand)', match: /^engine-draconic-.*\.js$/, max: 8 * KB },
  // the Classic Grimoire (specs/019): its 16 cards grow this as they are built (420k.8-.14)
  { name: 'Grimoire (engine-grimoire-*.js, on demand)', match: /^engine-grimoire-.*\.js$/, max: 12 * KB },
  // 75 KB: no art manifest (wiz-war-czh.29); 80 KB (wiz-war-czh.30): the Classic Grimoire's core share; 84 KB
  // (wiz-war-bf9s): the worker carries the whole rules engine, and each Workshop block group (interpreter 6-12: the
  // expansions' mechanics as blocks, their validation, power score and text) adds about 0.3 KB to its custom-card code
  { name: 'sandbox AI worker (sandbox.worker-*.js, lazy)', match: /^sandbox\.worker-.*\.js$/, max: 84 * KB },
  // the in-browser match host for offline play (specs/017-offline-play): host, engine, AI and every expansion school
  { name: 'offline match host (host.worker-*.js, lazy)', match: /^host\.worker-.*\.js$/, max: 105 * KB },
  // the art manifest's views (wiz-war-czh.29, packages/client/src/artManifestView.ts): the game's asset index (loaded
  // with the game, the board and the voice lines) and the Library's full entries; both grow with every asset
  { name: 'game art index (art-index-*.js, lazy)', match: /^art-index-.*\.js$/, max: 12 * KB },
  { name: 'Library art manifest (art-library-*.js, lazy)', match: /^art-library-.*\.js$/, max: 16 * KB },
  { name: 'Library (Library-*.js + LibraryPreview3D-*.js + SoundPreview-*.js)', match: /^(Library(Preview3D)?|SoundPreview)-.*\.js$/, max: 20 * KB },
  // the rules' illustrations (wiz-war-3e3.4.3): example cards, board snippets, the annotated card; after the text
  { name: 'rules illustrations (RulesFigures-*.js, lazy)', match: /^RulesFigures-.*\.js$/, max: 6 * KB },
  // OpenTelemetry SDK (wiz-war-hml/ydz): loaded after the first paint, never with telemetry off
  { name: 'telemetry SDK (telemetrySdk-*.js, lazy)', match: /^telemetrySdk-.*\.js$/, max: 50 * KB },
  // the first screen is the painted main menu: base styles, tokens, the shared components and the menu shell; the
  // board, game, Library, rules, settings and picker styles load with their own chunks; the animations too
  // (ui/motion.css, loaded just after the first screen)
  { name: 'first-screen styles (linked from index.html)', match: (f) => firstCss.has(f), max: 10 * KB },
  // spec 007 FR-002/FR-009: the self-hosted display and heading faces. A browser downloads only the unicode-range
  // subsets a page uses: Latin pages stay within the Latin budget; the Cyrillic and Greek subsets
  // (wiz-war-830.7.5.11, one Alegreya SC file each, shared by both faces) are counted in the total.
  { name: 'UI fonts, Latin (cinzel-*.woff2)', match: /^cinzel-.*\.woff2$/, max: 50 * KB },
  { name: 'UI fonts, all scripts (*.woff2)', match: /\.woff2$/, max: 72 * KB },
];
let failed = false;
// headroom (wiz-war-czh.17): a budget past 90% warns, as a CI annotation and in the job summary
const WARN_AT = 0.9;
const near = [];
const sizes = {};
const check = (name, size, max) => {
  sizes[name] = Math.round((size / KB) * 10) / 10;
  if (size <= max && size > max * WARN_AT) near.push(`${name}: ${(size / KB).toFixed(1)} of ${max / KB} KB (${Math.round((size / max) * 100)}%)`);
};
const files = readdirSync(dir);
for (const b of budgets) {
  const hits = files.filter((f) => (typeof b.match === 'function' ? b.match(f) : b.match.test(f)));
  if (!hits.length) {
    console.error(`✗ ${b.name}: no file found`);
    failed = true;
    continue;
  }
  const size = hits.reduce((n, f) => n + gzipSize(readFileSync(join(dir, f))), 0);
  const ok = size <= b.max;
  if (!ok) failed = true;
  check(b.name, size, b.max);
  console.log(`${ok ? '✓' : '✗'} ${b.name}: ${(size / KB).toFixed(1)} KB gzipped (budget ${b.max / KB} KB)`);
}

// spec 007 FR-003 (wiz-war-830.7.5.10): the painted UI kit at 2x, as files on disk (WebP doesn't gzip), and the
// portrait background crops phones get instead of the 2x backgrounds
const uiDir = new URL('../assets/ui/', import.meta.url).pathname;
const uiFiles = readdirSync(uiDir);
for (const k of [
  { name: 'UI kit at 2x (assets/ui/*@2x.webp)', match: /@2x\.webp$/, max: 400 * KB },
  { name: 'UI portrait backgrounds (assets/ui/*-portrait.webp)', match: /-portrait\.webp$/, max: 100 * KB },
]) {
  const hits = uiFiles.filter((f) => k.match.test(f));
  const size = hits.reduce((n, f) => n + statSync(join(uiDir, f)).size, 0);
  const ok = hits.length > 0 && size <= k.max;
  if (!ok) failed = true;
  check(k.name, size, k.max);
  console.log(`${ok ? '✓' : '✗'} ${k.name}: ${(size / KB).toFixed(1)} KB in ${hits.length} files (budget ${k.max / KB} KB)`);
}
for (const n of near) console.log(`::warning title=Bundle budget over 90%::${n}`);
if (process.env.GITHUB_STEP_SUMMARY && near.length) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Bundle budgets over ${WARN_AT * 100}%\n\n${near.map((n) => `- ⚠ ${n}`).join('\n')}\n\n`);
// one machine-readable line: the promote readiness summary reads it from the last main runs' logs (the size trend)
console.log(`bundle-sizes: ${JSON.stringify(sizes)}`);
process.exit(failed ? 1 : 0);
