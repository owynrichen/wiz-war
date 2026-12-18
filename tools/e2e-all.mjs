// Runs every browser test against one local server, a few at a time (the same scripts as CI).
// E2E_PARALLEL sets how many run at once (default 3). E2E_LOGS=dir keeps each server's log and each suite's full output
// there (CI uploads it when a shard fails).
// Usage: npm run build && node tools/e2e-all.mjs [name ...]   (names: play, play3d, viewHint, boardDebug, menuTour, menuTourPhone, rotateSector, turnClock, soloWait, catchUp, a11y, view, camera, clicks, library, audio, tutorial, tutorialPhone, tutorialPhoneRtl, tutorialPhoneWide, tutorialPhoneWideRtl, tutorialPhoneShort, dialogs, playPhone, playPhoneShort, tutorialOffScript, tutorialFocus, tutorialFocus3d, tutorialMc3d, tutorialMc3dPhone, pseudo, cards, credits, telemetry, report, perf3d, actionLatency, visual, frameTiming, resize)
// BROWSER=webkit runs the suites that support it in Safari's engine (packages/client/e2e/browser.mjs)
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { active, load, summary } from './quarantine.mjs';
import { displayProblem } from './mac-display.mjs';
import { resolve } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
// Chromium refuses some ports (net::ERR_UNSAFE_PORT): 3659, 4045 and 4190 fall in the ranges used here
const UNSAFE = new Set([3659, 4045, 4190]);
const safe = (p) => {
  while (UNSAFE.has(p)) p++;
  return p;
};
const port = safe(3200 + Math.floor(Math.random() * 500));
const BASE = `http://localhost:${port}`;
// the camera checks run for minutes while the AI plays: no one may win (or die) before they finish
const NO_WIN = JSON.stringify({ victoryPoints: 99, scenario: { players: Object.fromEntries([0, 1, 2, 3].map((i) => [`s${i}`, { minLife: 1 }])) } });
const SUITES = {
  play: {},
  // a match against the in-browser host (specs/017-offline-play): ?offline, the whole game in a Web Worker
  playOffline: { script: 'play', env: { OFFLINE: '1' } },
  playOfflineShort: { script: 'play', env: { OFFLINE: '1', TURNS: '2' } },
  // airplane mode: the service worker's shell opens with the network off and a match starts (Chromium and WebKit)
  offline: {},
  // pass-and-play: two players on one device, the hand-off screen between them
  hotseat: {},
  // Workshop drafts in an offline match's deck (decision 7)
  offlineDrafts: { script: 'offline-drafts' },
  play3d: { script: 'play', env: { VIEW: '3d', TURNS: '3', VIEWPORT: '1024x700' } },
  // the audit waits for our turn: on a slow runner the AIs could win first (wiz-war-8sg)
  a11y: { server: { E2E_SCENARIO: NO_WIN } },
  view: {},
  // the one-time "try 2D" suggestion on a weak device, before the first match or tutorial (wiz-war-egf)
  viewHint: {},
  // the board debug overlay: off for players, ?debug in 2D and 3D (wiz-war-3e3.6)
  boardDebug: {},
  // the first-visit main menu tour: steps, Skip, Esc, Replay, second visit, axe, RTL, low tier (wiz-war-hmf)
  menuTour: { script: 'menu-tour' },
  menuTourPhone: { script: 'menu-tour', env: { VIEWPORT: '390x844' } },
  library: {},
  look: {},
  // settings that visibly take effect: text size, high contrast, 3D off, a rebound key in game, reset guest
  settings: {},
  // the 2D UI's motion: transitions end clean, the speed setting scales them, reduced motion plays none
  motion: {},
  rules: {},
  // About & Credits from the main menu and the settings menu, the credit line, Back (wiz-war-d05)
  credits: {},
  // the shared loading indicator on every lazy entry point, with slowed chunks (wiz-war-bnho)
  loading: {},
  // the Card Workshop: clone, edit, preview, drafts, sandbox, axe, RTL (specs/012-card-creator)
  workshop: {},
  workshopPhone: { script: 'workshop', env: { VIEWPORT: '390x844' } },
  // the v6-v12 blocks, one card per group built, tried against the sandbox AI and checked (wiz-war-9mjm)
  workshopBlocks: { script: 'workshop-blocks' },
  workshopBlocksPhone: { script: 'workshop-blocks', env: { VIEWPORT: '390x844' } },
  // the redesigned Workshop in the test languages, at a desktop and a phone size (specs/020-workshop-redesign)
  workshopPseudo: { script: 'workshop-i18n', env: { LANG_TAG: 'pseudo' } },
  workshopPseudoRtl: { script: 'workshop-i18n', env: { LANG_TAG: 'pseudo-rtl' } },
  workshopPseudoPhone: { script: 'workshop-i18n', env: { LANG_TAG: 'pseudo', VIEWPORT: '390x844' } },
  workshopPseudoRtlPhone: { script: 'workshop-i18n', env: { LANG_TAG: 'pseudo-rtl', VIEWPORT: '390x844' } },
  // the sandbox's tools on the 3D table (specs/016-workshop-improvements)
  workshop3d: { script: 'workshop', env: { VIEW: '3d', VIEWPORT: '1024x700' } },
  // card packs: share, import by link, host, badge and preview before joining, report (specs/012-card-creator)
  packs: {},
  packsPhone: { script: 'packs', env: { VIEWPORT: '390x844' } },
  // expansions: lobby option, school choice, badge before joining (specs/013-malefic-curses)
  expansions: {},
  expansionsPhone: { script: 'expansions', env: { VIEWPORT: '390x844' } },
  // the 9th edition options and the "9th edition feel" preset in the waiting room (specs/018)
  houseRules: {},
  // creatures: summon, tap to activate, tap a square to move, Escape to end (specs/014-bestial-forces)
  creatures: { script: 'creatures', server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/creature-scenario.json', import.meta.url), 'utf8') } },
  // the big die (wiz-war-v0yq): a summon's roll in 2D, 3D, on a phone, under reduced motion, for both players and in the replay
  dice: { script: 'dice', env: { REPLAY: '1' }, server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dice-scenario.json', import.meta.url), 'utf8') } },
  dicePhone: { script: 'dice', env: { VIEWPORT: '390x844', REDUCED: '1' }, server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dice-scenario.json', import.meta.url), 'utf8') } },
  diceMulti: { script: 'dice', env: { MULTI: '1' }, server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dice-scenario.json', import.meta.url), 'utf8') } },
  dice3d: { script: 'dice', env: { VIEW: '3d', VIEWPORT: '1024x700' }, server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dice-scenario.json', import.meta.url), 'utf8') } },
  dice3dNoGl: {
    script: 'dice',
    env: { VIEW: '3d', VIEWPORT: '1024x700', DIE_GL_FAIL: '1' },
    server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dice-scenario.json', import.meta.url), 'utf8') },
  },
  // the page's CPU slowed 4 times: the landing must show before the die goes (wiz-war-mn0m)
  dice3dSlow: {
    script: 'dice',
    env: { VIEW: '3d', VIEWPORT: '1024x700', CPU_THROTTLE: '4' },
    server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dice-scenario.json', import.meta.url), 'utf8') },
  },
  creatures3d: {
    script: 'creatures',
    env: { VIEW: '3d', VIEWPORT: '1024x700' },
    server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/creature-scenario.json', import.meta.url), 'utf8') },
  },
  creatures3dPhone: {
    script: 'creatures',
    env: { VIEW: '3d', VIEWPORT: '390x844' },
    server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/creature-scenario.json', import.meta.url), 'utf8') },
  },
  creaturesPhone: { script: 'creatures', env: { VIEWPORT: '390x844' }, server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/creature-scenario.json', import.meta.url), 'utf8') } },
  // Custom Spellbook: groups, the draft, the start (specs/015)
  spellbook: {},
  spellbookPhone: { script: 'spellbook', env: { VIEWPORT: '390x844' } },
  // music keeps going: the menu track fast-forwarded to its end goes round again (wiz-war-7pa)
  audio: {},
  // both tutorials driven through the UI (lessons, the fall and restart, Skip, Leave, timing), then in the test
  // languages, checking every lesson's screen for English left and clipped text (part of soak:i18n)
  tutorial: {},
  // the same on a phone: the action buttons never under the fanned hand (wiz-war-9mk)
  // (and wiz-war-89z: each action button is the top element at its centre, also with the browser's toolbars, in a game)
  tutorialPhone: { script: 'tutorial', env: { VIEWPORT: '390x844' } },
  // the expansion lesson (wiz-war-pjh.3): Expansions: Malefic Curses, desktop and phone
  tutorialExpansions: { script: 'tutorial', env: { TUTORIAL: 'expansions' } },
  tutorialExpansionsPhone: { script: 'tutorial', env: { TUTORIAL: 'expansions', VIEWPORT: '390x844' } },
  // the guide clear of the target and your wizard on phones, right to left and a wider phone (wiz-war-830.7.5.18)
  tutorialPhoneRtl: { script: 'tutorial', env: { VIEWPORT: '390x844', LANG_TAG: 'pseudo-rtl' } },
  tutorialPhoneWide: { script: 'tutorial', env: { VIEWPORT: '440x796' } },
  tutorialPhoneWideRtl: { script: 'tutorial', env: { VIEWPORT: '440x796', LANG_TAG: 'pseudo-rtl' } },
  // a short phone (wiz-war-6rm): the board clear of the turn panel, the guide clear of the hand
  tutorialPhoneShort: { script: 'tutorial', env: { VIEWPORT: '360x640' } },
  // every dialog fits the visible screen at phone sizes, its title and buttons showing and tappable (wiz-war-8t5);
  // Safari's engine locally: BROWSER=webkit TOUCH=1 node packages/client/e2e/dialogs.mjs
  dialogs: {},
  // the top-bar layout at phone, tablet and desktop sizes: board + hand share, the chips (and the Menu chip, 5ae) never
  // covered, the menu's primary action in view after each choice, the gem row's scroll affordances (wiz-war-n7h)
  layout: { server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/camera-scenario.json', import.meta.url), 'utf8') } },
  // the key screens against their baselines at phone, tablet and desktop sizes (wiz-war-830.7.5.7): fixed seed
  visual: { server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/camera-scenario.json', import.meta.url), 'utf8') } },
  playPhone: { script: 'play', env: { VIEWPORT: '393x852', TURNS: '3' } },
  // a phone with the browser's toolbars showing: a shorter visible height
  playPhoneShort: { script: 'play', env: { VIEWPORT: '360x640', TURNS: '3' } },
  tutorialPseudo: { script: 'tutorial', env: { LANG_TAG: 'pseudo' } },
  tutorialPseudoRtl: { script: 'tutorial', env: { LANG_TAG: 'pseudo-rtl' } },
  // every lesson of both tutorials played off script (acting before reading, other orders, early ends and passes,
  // double clicks, a fall), checking the guide and the board stay in step through ?tutorialDebug
  tutorialOffScript: {},
  // the tutorial's highlights and camera focus, and every lesson card's clicks followed by its highlights alone,
  // in 2D and 3D (wiz-war-y5k, wiz-war-3e3.4.2.11)
  tutorialFocus: { script: 'tutorialFocus', env: { VIEW: '2d' } },
  // software GL (CI) is slow: the basic tutorial and the camera checks; TUTORIAL=both on a GPU
  tutorialFocus3d: { script: 'tutorialFocus', env: { VIEW: '3d', TUTORIAL: process.env.TUTORIAL ?? 'basic' } },
  // the Malefic Curses lesson on the 3D board, desktop and phone: every target it asks for lit and tappable (wiz-war-w4g0)
  tutorialMc3d: { script: 'tutorial', env: { VIEW: '3d', TUTORIAL: 'expansions' } },
  tutorialMc3dPhone: { script: 'tutorial', env: { VIEW: '3d', TUTORIAL: 'expansions', VIEWPORT: '390x844' } },
  camera: { env: { SECONDS: '20', VIEWPORT: '1024x700' }, server: { E2E_SCENARIO: NO_WIN } },
  // the same in three parts for CI's runners: follow smoothness, pan and per-player views; framing at four sizes;
  // replays and first person
  cameraFollow: { script: 'camera', env: { PART: 'follow', SECONDS: '20', VIEWPORT: '1024x700' }, server: { E2E_SCENARIO: NO_WIN } },
  cameraFraming: { script: 'camera', env: { PART: 'framing', VIEWPORT: '1024x700' }, server: { E2E_SCENARIO: NO_WIN } },
  cameraReplay: { script: 'camera', env: { PART: 'replay', VIEWPORT: '1024x700' }, server: { E2E_SCENARIO: NO_WIN } },
  // clicks reach the 3D board (its own server with a fixed start: your move first, an opponent in sight, spells in hand)
  clicks: { server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/camera-scenario.json', import.meta.url), 'utf8') } },
  // the selected card's actions at every size: visible, never covered, and the default proceeds (same fixed start)
  cardActions: { script: 'card-actions', server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/camera-scenario.json', import.meta.url), 'utf8') } },
  // direction choices as cues on the board, 2D and 3D: arrow keys follow the screen, clicks and Enter cast (wiz-war-3e3.15)
  dirCues: { script: 'dir-cues', server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dir-scenario.json', import.meta.url), 'utf8') } },
  // picking where a card moves a piece on the board, 2D, 3D and phone (wiz-war-qkjt)
  destPicker: { script: 'dest-picker', server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dest-scenario.json', import.meta.url), 'utf8') } },
  destPicker3d: {
    script: 'dest-picker',
    env: { VIEW: '3d', VIEWPORT: '1024x700' },
    server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dest-scenario.json', import.meta.url), 'utf8') },
  },
  destPickerPhone: { script: 'dest-picker', env: { VIEWPORT: '390x844' }, server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/dest-scenario.json', import.meta.url), 'utf8') } },
  // Rotate Sector turns the sector on the board in 2D and 3D, and crossfades under reduced motion (wiz-war-txh.10)
  rotateSector: { script: 'rotate-sector', server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/rotate-scenario.json', import.meta.url), 'utf8') } },
  // resizing the window 20 times mid-match: the 3D board keeps drawing, a move still works, no "slow" offer (wiz-war-fzqp)
  resize: { server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/camera-scenario.json', import.meta.url), 'utf8') } },
  // the turn clock waits while the table is prepared: models throttled, the clock full when the veil drops (wiz-war-779)
  turnClock: { script: 'turn-clock', server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/camera-scenario.json', import.meta.url), 'utf8') } },
  // single player: the computer player (moving first) waits for the table (wiz-war-19o)
  soloWait: { script: 'solo-wait', server: { E2E_SCENARIO: JSON.stringify({ seed: 'cam', scenario: { first: 's1' } }) } },
  // multiplayer: a slow-loading player gets a catch-up replay of the moves they missed (wiz-war-19o)
  catchUp: {
    script: 'catch-up',
    server: { E2E_SCENARIO: JSON.stringify({ seed: 'late', victoryPoints: 99, scenario: { first: 's1', players: Object.fromEntries([0, 1, 2, 3].map((i) => [`s${i}`, { minLife: 1 }])) } }) },
  },
  // a counter-spell prompt at every size: the opponent attacks first and you hold counters
  counterPrompt: { script: 'card-actions', env: { MODE: 'counter' }, server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/counter-scenario.json', import.meta.url), 'utf8') } },
  // the whole game in the test languages (pseudo, pseudo-rtl): no English left, nothing clipped, RTL mirrored
  pseudo: { env: { TURNS: '20' } },
  // the Look stays on after the board settles, canvas see-through round the play area (wiz-war-8ew.48). Software GL:
  // quality pinned high (its frame rate would rightly drop it to low), and the default Hybrid draws as Paper there;
  // GPU=1 node packages/client/e2e/paint-alive.mjs checks Hybrid with auto quality on a real GPU
  paintAlive: { script: 'paint-alive', env: { QUALITY: 'high', SECONDS: '30' } },
  // 3D budgets: draw calls, triangles, texture memory and lights on phone and desktop (wiz-war-8ew.47)
  // on a fixed seed: texture memory depends on what is on the board (board objects, wizards), so a random layout
  // swung it by ~10 MB from run to run
  perf3d: { env: { BUDGET: '1', PROFILES: 'phone,desktop', SECONDS: '5', SETTLE: '8000' }, server: { E2E_SCENARIO: JSON.stringify({ seed: 'perf' }) } },
  // six animated creatures on the board (Bestial Forces, placeholders until the models are approved): the phone profile;
  // BROWSER=webkit for Safari's engine
  perf3dCreatures: {
    script: 'perf3d',
    env: { BUDGET: '1', PROFILES: 'phone', SECONDS: '5', SETTLE: '8000', BESTIAL: '1' },
    server: { E2E_SCENARIO: readFileSync(new URL('../packages/client/e2e/perf-creatures-scenario.json', import.meta.url), 'utf8') },
  },
  // every drawn card fits with real fonts (en, pseudo, pseudo-rtl), and snapshots match
  cards: {},
  // click-to-board latency split under 4x CPU throttle and an 80 ms round trip, against a render budget (wiz-war-35n)
  actionLatency: { script: 'action-latency', env: { BUDGET: '1', RENDER_BUDGET_MS: '300', ACTIONS: '16' } },
  // the 3D scene clock keeps wall time with the display at 30, 60 and 120 Hz and follows the speed setting (wiz-war-klv)
  frameTiming: { script: 'frame-timing' },
  // client spans through the relay join the server's traces (starts its own server and fake OTLP collector)
  telemetry: {},
  // a problem report filed from a match, then reproduced from the admin viewer (starts its own server, wiz-war-3e3.16)
  report: {},
  // card pack moderation in the admin viewer: list, preview, hide, promote, audit log (own server, specs/012-card-creator)
  packModeration: { script: 'pack-moderation' },
};
const pick = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SUITES);
const unknown = pick.filter((n) => !SUITES[n]);
if (unknown.length) {
  console.error(`unknown suite(s): ${unknown.join(', ')} (known: ${Object.keys(SUITES).join(', ')})`);
  process.exit(2);
}

// WebKit on a locked or sleeping Mac fails every test at its first tap: refuse to start, keep the display awake
// (caffeinate, until this run exits) and warn if it locks mid-run. E2E_IGNORE_DISPLAY=1 skips the check.
let displayLost = '';
if (process.env.BROWSER === 'webkit' && process.platform === 'darwin' && !process.env.E2E_IGNORE_DISPLAY) {
  const why = displayProblem();
  if (why) {
    console.error(`WebKit can't click on this Mac: ${why}. Unlock it and keep it awake (caffeinate -u -d -i), or set E2E_IGNORE_DISPLAY=1.`);
    process.exit(2);
  }
  spawn('caffeinate', ['-d', '-i', '-w', String(process.pid)], { stdio: 'ignore' }).unref();
  setInterval(() => {
    const now = displayProblem();
    if (now && !displayLost) console.error(`warning: ${now} mid-run; WebKit failures from here on are not real`);
    displayLost ||= now;
  }, 10_000).unref();
}

const LOGS = process.env.E2E_LOGS;
if (LOGS) mkdirSync(LOGS, { recursive: true });
const servers = [];
async function startServer(p, extra = {}) {
  const log = LOGS ? openSync(`${LOGS}/server-${p}.log`, 'w') : 'ignore';
  servers.push(
    spawn('npx', ['tsx', 'packages/server/src/main.ts'], {
      cwd: root,
      env: {
        ...process.env,
        ...extra,
        PORT: String(p),
        AI_DELAY: '100',
        PERSIST: '0',
        NEW_GUESTS_PER_MINUTE: '200',
        CONNECTIONS_PER_IP: '200',
        MATCH_CREATES_PER_MINUTE: '200',
        AI_MATCHES_PER_IP: '200',
        AI_MATCHES_PER_GUEST: '200',
      },
      stdio: ['ignore', log, log],
    }),
  );
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(`http://localhost:${p}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await new Promise((r) => setTimeout(r, 500));
  }
  return `http://localhost:${p}`;
}
await startServer(port);
// suites with server settings get a server of their own
const bases = {};
let next = port + 500;
for (const name of pick) {
  if (!SUITES[name].server) continue;
  next = safe(next);
  bases[name] = await startServer(next++, SUITES[name].server);
}
const run = (name) =>
  new Promise((ok) => {
    const s = SUITES[name];
    const t0 = Date.now();
    const env = { ...process.env, ...(LOGS ? { E2E_LOGS: resolve(LOGS) } : {}), BASE: bases[name] ?? BASE, ...s.env };
    // E2E_PHONE=WxH (CI's webkit-phone shard): every suite runs at that phone size, but the short-phone ones
    if (process.env.E2E_PHONE && !(Number(s.env?.VIEWPORT?.split('x')[1]) < 700)) env.VIEWPORT = process.env.E2E_PHONE;
    const p = spawn('node', [`e2e/${s.script ?? name}.mjs`], { cwd: `${root}/packages/client`, env });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => {
      if (LOGS) writeFileSync(`${LOGS}/${name}.log`, out);
      ok({
        name,
        code,
        secs: Math.round((Date.now() - t0) / 1000),
        out: out
          .trim()
          .split('\n')
          .filter((l) => !/^\s+at /.test(l))
          .slice(-12)
          .join('\n'),
      });
    });
  });
// software WebGL is CPU-heavy: running every suite at once overloads a laptop and makes timings flaky
const POOL = Number(process.env.E2E_PARALLEL ?? 3);
const results = [];
const queue = [...pick];
await Promise.all(
  Array.from({ length: Math.min(POOL, queue.length) }, async () => {
    while (queue.length) results.push(await run(queue.shift()));
  }),
);
for (const sv of servers) sv.kill();
// quarantined suites (tools/quarantine.json, unexpired) run and are reported, but their failure doesn't fail the run
// an entry with a `browser` only applies to runs in that engine (BROWSER, default chromium)
const engine = process.env.BROWSER === 'webkit' ? 'webkit' : 'chromium';
const quarantine = new Map(
  active(load().e2e)
    .filter((e) => !e.browser || e.browser === engine)
    .map((e) => [e.suite, e]),
);
const mark = (r) => (!r.code ? '✓' : quarantine.has(r.name) ? '⚠' : '✗');
for (const r of results) console.log(`${mark(r)} ${r.name} (${r.secs}s)${r.code || process.env.E2E_VERBOSE ? `\n${r.out}` : ''}`);
const rows = results.map((r) => {
  const q = quarantine.get(r.name);
  return `| ${mark(r)} | ${r.name} | ${r.secs}s | ${q ? `quarantined: ${q.bead}, expires ${q.expires}` : ''} |`;
});
if (displayLost) console.error(`warning: ${displayLost} during the run: re-run the WebKit failures unlocked`);
if (process.env.GITHUB_STEP_SUMMARY) summary(`### e2e suites\n\n| | Suite | Time | Note |\n|---|---|---|---|\n${rows.join('\n')}\n`);
process.exit(results.some((r) => r.code && !quarantine.has(r.name)) ? 1 : 0);
