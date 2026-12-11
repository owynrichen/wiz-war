// The browser an e2e script runs in. BROWSER=webkit: Safari's engine (CI's webkit-phone shard, or locally on a Mac);
// otherwise Chromium with software GL on Linux (CI) and the GPU on a Mac. Phone-sized contexts in WebKit are an iPhone:
// DPR 3, touch, isMobile and Safari's user agent (isMobile only on Linux: Playwright's macOS WebKit can't emulate it).
import { chromium, webkit } from 'playwright';
import { displayProblem } from '../../../tools/mac-display.mjs';

export const WEBKIT = process.env.BROWSER === 'webkit';
export const engine = WEBKIT ? webkit : chromium;
export const CHROMIUM_GL = ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'];

/** Launch the chosen engine; `chromiumOpts` only apply to Chromium. */
// a script run on its own (not through tools/e2e-all.mjs) also refuses a locked or sleeping Mac (wiz-war-ib1h)
const checkDisplay = () => {
  const why = WEBKIT && !process.env.E2E_IGNORE_DISPLAY ? displayProblem() : '';
  if (why) throw new Error(`WebKit can't click on this Mac: ${why}. Unlock it and run caffeinate -u -d -i`);
};
export const launch = (chromiumOpts = { args: CHROMIUM_GL }) => {
  checkDisplay();
  return WEBKIT ? webkit.launch() : chromium.launch(chromiumOpts);
};

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** Context options: in WebKit a phone-sized viewport (under 900 px wide) becomes an iPhone, unless hasTouch: false. */
export function contextOptions(opts = {}) {
  const w = opts.viewport?.width ?? 1280;
  if (!WEBKIT || w >= 900 || opts.hasTouch === false) return opts;
  return { deviceScaleFactor: 3, userAgent: IPHONE_UA, ...opts, hasTouch: true, isMobile: process.platform !== 'darwin' };
}
