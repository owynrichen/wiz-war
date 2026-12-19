// Which CI lanes a run gets (docs/architecture/ci.md#lanes): the e2e shards for the event, and whether the change
// touches anything but docs. Used by .github/workflows/ci.yml's plan job; prints GitHub outputs.
// Usage: EVENT=pull_request LABELS='full-e2e' BASE_SHA=... HEAD_SHA=... node tools/ci-plan.mjs
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Each shard runs its tools/e2e-all.mjs suites one after another on its own runner, in `browser` (default chromium). */
export const SHARDS = {
  // the fast lane: every pull request
  '2d-game': { lane: 'pr', suites: ['play', 'view', 'viewHint', 'boardDebug', 'look', 'settings'] },
  '2d-a11y': { lane: 'pr', suites: ['a11y', 'library', 'credits', 'audio', 'loading', 'menuTour', 'workshop', 'packs', 'expansions', 'houseRules', 'spellbook', 'creatures', 'dice', 'diceMulti'] },
  '2d-tutorial': { lane: 'pr', suites: ['tutorial', 'tutorialExpansions', 'telemetry', 'report', 'packModeration', 'playOffline', 'offline', 'hotseat', 'offlineDrafts'] },
  // the phone suites in three shards of about 8 minutes (wiz-war-217u: one shard took 24, the PR critical path)
  '2d-phone': { lane: 'pr', suites: ['tutorialPhone', 'dialogs', 'menuTourPhone', 'packsPhone', 'tutorialExpansionsPhone'] },
  '2d-phone-rtl': { lane: 'pr', suites: ['tutorialPhoneRtl', 'tutorialPhoneWideRtl', 'layout'] },
  '2d-phone-sizes': {
    lane: 'pr',
    suites: ['tutorialPhoneWide', 'tutorialPhoneShort', 'playPhone', 'playPhoneShort', 'creaturesPhone', 'dicePhone', 'spellbookPhone', 'expansionsPhone'],
  },
  '2d-cues': {
    lane: 'pr',
    suites: [
      'cardActions',
      'dirCues',
      'destPicker',
      'destPickerPhone',
      'motion',
      'workshopPhone',
      'workshopBlocks',
      'workshopBlocksPhone',
      'workshopPseudo',
      'workshopPseudoRtl',
      'workshopPseudoPhone',
      'workshopPseudoRtlPhone',
    ],
  },
  visual: { lane: 'pr', suites: ['visual'] },
  '3d-game': { lane: 'pr', suites: ['play3d', 'rotateSector', 'turnClock', 'soloWait', 'catchUp', 'dice3d', 'dice3dNoGl', 'dice3dSlow', 'resize'] },
  // Bestial Forces creatures picked on the 3D board; apart from play3d, whose turns ran out of time beside them
  '3d-creatures': { lane: 'pr', suites: ['creatures3d', 'creatures3dPhone', 'workshop3d', 'destPicker3d'] },
  // Safari's engine as an iPhone (440x796 at DPR 3, touch, isMobile, Safari's user agent; G1 in change-safety.md), in
  // three shards of about 8 minutes each
  'webkit-phone': {
    lane: 'pr',
    browser: 'webkit',
    env: { E2E_PHONE: '440x796', TOUCH: '1' },
    suites: ['tutorialPhone', 'playPhone', 'playPhoneShort', 'frameTiming'],
  },
  'webkit-phone-ui': {
    lane: 'pr',
    browser: 'webkit',
    env: { E2E_PHONE: '440x796', TOUCH: '1' },
    suites: ['dialogs', 'playOfflineShort', 'offline', 'hotseat'],
  },
  'webkit-phone-layout': {
    lane: 'pr',
    browser: 'webkit',
    env: { E2E_PHONE: '440x796', TOUCH: '1' },
    suites: ['layout', 'menuTourPhone', 'tutorialExpansionsPhone', 'report', 'audio'],
  },
  // the main lane: every push to main
  '3d-camera-follow': { lane: 'main', suites: ['cameraFollow'] },
  '3d-camera-framing': { lane: 'main', suites: ['cameraFraming'] },
  '3d-camera-replay': { lane: 'main', suites: ['cameraReplay'] },
  '3d-perf': { lane: 'main', suites: ['perf3d'] },
  '2d-tutorial-sync': { lane: 'main', suites: ['tutorialOffScript', 'tutorialFocus'] },
  '3d-tutorial-focus': { lane: 'main', suites: ['tutorialFocus3d'] },
  '3d-tutorial-mc': { lane: 'main', suites: ['tutorialMc3d'] },
  '3d-tutorial-mc-phone': { lane: 'main', suites: ['tutorialMc3dPhone'] },
  // the Malefic Curses lesson's targets in Safari's engine, 2D and 3D, desktop (1280x800) and phone (wiz-war-g1bi);
  // the 2D phone run is webkit-phone-layout's tutorialExpansionsPhone
  'webkit-mc-desktop': { lane: 'main', browser: 'webkit', env: { TOUCH: '1' }, suites: ['tutorialExpansions', 'tutorialMc3d'] },
  'webkit-mc-phone-3d': { lane: 'main', browser: 'webkit', env: { E2E_PHONE: '440x796', TOUCH: '1' }, suites: ['tutorialMc3dPhone'] },
  // the slow lane: nightly, workflow_dispatch, or a pull request labelled full-e2e
  'counter-prompt': { lane: 'slow', suites: ['counterPrompt'] },
  'i18n-soak': { lane: 'slow', suites: ['pseudo', 'tutorialPseudo', 'tutorialPseudoRtl'] },
};

/** Changes that can't affect the game, its build or its tests' browsers: they skip e2e and docker. */
const DOCS_ONLY = [/^docs\//, /^specs\//, /^\.beads\//, /^\.specify\//, /^review\//, /\.md$/];
export const docsOnly = (files) => files.length > 0 && files.every((f) => DOCS_ONLY.some((re) => re.test(f)));

/** Changes that need the Kubernetes manifests re-rendered and validated (the `k8s` job). */
const K8S = [/^deploy\/k8s\//, /^tools\/k8s-validate\.mjs$/, /^\.github\/workflows\/ci\.yml$/];
export const k8sChanged = (files) => !files || files.some((f) => K8S.some((re) => re.test(f)));

export const FULL_LABEL = 'full-e2e';

export function plan({ event, labels = [], files = null }) {
  const lanes = new Set(['pr']);
  if (event === 'push' || event === 'merge_group' || event === 'schedule' || event === 'workflow_dispatch') lanes.add('main');
  if (event === 'schedule' || event === 'workflow_dispatch' || labels.includes(FULL_LABEL)) lanes.add('main').add('slow');
  // unknown changes (a new branch, a force push) count as code
  const code = !(files && docsOnly(files)) || lanes.has('slow');
  const shards = code ? Object.entries(SHARDS).filter(([, s]) => lanes.has(s.lane)) : [];
  return { code, k8s: k8sChanged(files), lanes: [...lanes], e2e: shards.map(([name, s]) => ({ name, suites: s.suites.join(' '), browser: s.browser ?? 'chromium', env: s.env ?? {} })) };
}

function changedFiles(base, head) {
  if (!base || /^0+$/.test(base)) return null;
  try {
    return execFileSync('git', ['diff', '--name-only', base, head], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch {
    return null;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { EVENT, LABELS = '', BASE_SHA, HEAD_SHA = 'HEAD', GITHUB_OUTPUT } = process.env;
  const p = plan({ event: EVENT, labels: LABELS.split(',').filter(Boolean), files: changedFiles(BASE_SHA, HEAD_SHA) });
  console.log(JSON.stringify(p, null, 2));
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `code=${p.code}\nk8s=${p.k8s}\ne2e=${JSON.stringify(p.e2e)}\n`);
}
