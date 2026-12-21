# Client chaos testing

Last reviewed: 2026-12-20

Spec 021 WS4 (`wiz-war-nhll.4`, [specs/021-adversarial-hardening/plan.md](../../specs/021-adversarial-hardening/plan.md)).
A seeded monkey drives the real client in Playwright, against a **local** server, and looks for crashes, stuck screens,
axe violations and memory growth. Campaign results go in `docs/perf/adversarial-client-<date>.md`.

## How it works

- `tools/client-chaos.mjs` starts the real server (`packages/server/src/main.ts`, in memory, high abuse limits) on a
  random port on `localhost` and runs `packages/client/e2e/chaos.mjs` for each browser, size and run. It has no `--url`,
  so it can never touch prod or staging. Run n of a combination uses `seed + n`. It needs `npm run build` first.
  `npm run chaos:client -- --seed 1 --minutes 2 --browser both --size phone,desktop`.
- `chaos.mjs` opens the lobby (2D or 3D, by seed), creates a match against the AI and then loops: it draws an action
  from a weighted table, performs it and logs it. Actions are plain data (`steps.json`), so
  `REPLAY=steps.json SEED=<seed> node e2e/chaos.mjs` replays a recorded log verbatim (the game itself is not
  deterministic, so a replay reproduces what the player did, not always the AI's replies).
- Sizes: phone 390x844, tablet 820x1180, desktop 1440x900 (touch on phone and tablet). Browsers: Chromium (software GL
  on CI) and WebKit (an iPhone context on phone sizes, see `e2e/browser.mjs`).

| Action | What it does |
| --- | --- |
| tap | a click at the centre of a random visible, enabled control (not external links) |
| tapAt, drag, wheel | clicks, drags and wheel turns at random points (the board, overlays, the dead space) |
| key | a random key: Escape, Enter, Space, Tab, arrows, the game's letter and digit keys |
| resize, rotate | a random viewport from 320x480 up, or a swap of width and height |
| view | the Menu panel's 2D/3D button |
| background | `visibilitychange` to hidden for 1.5 s and back, with `pagehide`/`pageshow`/`blur`/`focus` |
| nav, back, reload | the menu, Library, Workshop, credits and rules routes, history back, reload |
| start | Create match and Start match from the lobby |
| loseGl | `WEBGL_lose_context` on the 3D canvas, restored half the time; the board must survive in some form |
| multiTouch | a two-finger pinch over CDP (Chromium, phone and tablet) |

## Detectors

| Check | How | Finding |
| --- | --- | --- |
| Page and console errors | `pageerror`, `console.error` (minus Cloudflare beacon, COOP on http, axe's `<base>` CSP noise), page `crash` | crash, P1 for exceptions and crashes, P2 for console errors |
| Error boundary | `.center[role=alert]` with the reload button (`app.crashed`) | crash, P1 |
| Stuck screen | every 5 steps: no enabled control, or none reachable (all covered); after 30 s (x3 on CI) it presses Escape, and it is a finding if nothing becomes tappable | hang, P1 |
| Hung action | an action that does not return in 45 s (x3 on CI) | hang, P1 |
| Context loss | after `loseGl` no board (2D or 3D) and no end-game or notice is visible | crash, P1 |
| axe | every 80 steps, WCAG 2.1 A/AA; serious and critical only; contrast is re-read after the fades end | a11y, P3 (serious) or P2 (critical) |
| Heap growth | Chromium only: CDP `Performance.getMetrics` after a forced GC every 30 s; the mean of the last fifth against the first fifth; over 50 % and over 30 MB is a finding | resource, P1 |

A finding saves `finding-<n>.png`, the Playwright trace chunk of the last 2 minutes (`finding-<n>-trace.zip`) and, at
the end, `findings.json` (class, severity, seed, browser, size, step, URL and the last 40 steps), `steps.json` and
`heap.json`, all under `chaos-out/<browser>-<size>-<seed>/`. Each finding becomes a child bead of `wiz-war-nhll.4` with
the seed and steps.

## CI

`.github/workflows/client-chaos.yml` is by hand only (`gh workflow run client-chaos.yml`, inputs `seed`, `minutes` (15),
`runs` (10), `sizes`, `browsers`, `views`, `runner` (`ubuntu` or `macos`), `skip`, `trace`): six jobs (Chromium and WebKit x phone, tablet, desktop), one at a time per workflow
(`concurrency`). The plan's budget is the default (10 x 15 min per combination); the 60-minute sessions are
`-f minutes=60 -f runs=2 -f sizes=desktop`. `trace=off` disables Playwright tracing (WebKit on Linux may freeze with it, see the beads under wiz-war-nhll.4). `views=2d` never switches to the 3D board (`VIEWS=2d` for the script), to tell a 3D rendering problem from one in the
rest of the client. Artifacts are uploaded as `chaos-<browser>-<size>`; the job fails on any
finding and writes a table to the job summary. A short local smoke is `npm run chaos:client -- --minutes 1`; keep long
runs on CI (the Mac runs hot, and WebKit on a locked Mac cannot click, see [ci.md](ci.md)).

## Platform notes

- **Playwright's WebKit on Linux freezes** after navigation churn (routes, back, reload): the page's main thread stops
  answering after a few hundred steps, in the lobby as well as in a game. The same seeds on a **macOS runner** (WebKit
  there is much closer to Safari) ran 15 minutes and 1300 to 1700 steps clean on tablet and desktop (`wiz-war-nhll.4.2`,
  downgraded to P3 as a Linux-WebKit/Playwright platform issue). So on Linux, WebKit chaos stays on one page (`nav`,
  `back` and `reload` are skipped; `LINUX_WEBKIT_NAV=1` puts them back), and WebKit navigation runs use
  `-f runner=macos`.
- Linux WebKit also can't decode the models' textures (`THREE.GLTFLoader: Couldn't load texture`, `wiz-war-y4np`), so
  the harness ignores that message there.
