# Adversarial client chaos, 2026-12-20

Spec 021 WS4 (`wiz-war-nhll.4`). Harness: [client-chaos.md](../architecture/client-chaos.md)
(`packages/client/e2e/chaos.mjs`, `tools/client-chaos.mjs`, workflow `client-chaos.yml`).

## What was run

All on GitHub Actions against a server on the runner's own localhost, plus short local Chromium smoke runs.

| Run | Config | Result |
| --- | --- | --- |
| 50694814528, 50699632130, 50704541240, 50709751575, 50715*, 50717* | first campaign, seeds 100/101, 12-15 min; WebKit on **Linux** with 3D, 2D only, no tracing, actions skipped | Chromium clean; Linux WebKit froze in most runs |
| 50723430306 | WebKit on a **macOS** runner, tablet and desktop, 2 x 15 min | no freeze, 1321 to 1725 steps per run |
| 50723441069 | Chromium phone, tablet, desktop, 2 x 60 min | no heap growth; findings below |
| 50740076500 | Chromium phone, tablet, desktop, **10 x 15 min** each (30 runs, 7.5 h) | 0 real findings |

The plan's budget for Chromium is spent (10 x 15 min per size, 2 x 60 min per size on phone, tablet and desktop; the 60 min sessions
ran on all three sizes). For WebKit it is spent on macOS only for 2 x 15 min per size; the Linux runs stay in
single-page mode (below), and a full 10 x 15 min WebKit run on macOS is still to do.

## Results

- **Chromium**: no page errors, stuck screens, error-boundary hits or lost boards over about 10 hours. **Heap**
  (`performance` after a forced GC every 30 s): a flat sawtooth between about 8 and 40 MB over every one of the six
  60-minute sessions, no trend; the 15-minute runs vary by up to 2x between the first and last fifth but never by more
  than 30 MB, which the detector ignores. Live WebGL contexts at most 4, DOM nodes at most 2,350 through the Library,
  rules, Workshop and game churn.
- **WebKit on macOS** (much closer to Safari): no freeze and no page crash in 4 x 15 min, 1300 to 1700 steps each.
  The only errors were WebGL context API noise from the harness's own lose/restore calls and a "too many active WebGL
  contexts" warning (`wiz-war-nhll.4.8`).
- **WebKit on Linux** (Playwright's build): the main thread froze after 275 to 700 steps in most runs, only with
  navigation (routes, back, reload), including with no game and no 3D; staying on one page ran 12 minutes clean. The same
  seeds on macOS did not freeze, so `wiz-war-nhll.4.2` is a **Linux-WebKit/Playwright platform issue (P3)**, not a Safari
  one. Linux WebKit chaos now stays on one page by default.

## Findings

| Bead | Sev | Class | Summary | State |
| --- | --- | --- | --- | --- |
| `.4.1` | P2 | crash | `screenTransition` ignored the View Transition promises: an aborted transition was an unhandled rejection | fixed, `motion.test.ts` |
| `.4.2` | P3 (was P1) | hang | Linux Playwright WebKit freezes after navigation churn; macOS clean | platform issue, workaround in the harness |
| `.4.3` | P2 | crash | Linux WebKit `GLTFLoader` texture blob errors; same as `y4np` (not on Owyn's iPhone) | closed, ignored on Linux WebKit |
| `.4.4` | P3 | a11y | the Library's game-data `<pre>` had dark ink on its dark box (contrast) and was not keyboard-reachable | fixed, `boardA11y.test.ts` |
| `.4.5` | P2 | crash | a 3D switch just as the GPU drops the context: three.js throws on a null context and the notice showed its message | fixed: notice says "graphics context lost"; `webglFailureReason` test and a `view.mjs` e2e that loses the context at creation |
| `.4.6` | P3 | a11y | the 2D board svg was `role="img"` but holds buttons (nested-interactive); the rules figure the same; the stand-in initial on tokens mismatched the button name | fixed: board is a group, figure is inert, initials hidden; `boardA11y.test.ts` |
| `.4.7` | P3 | crash | lazy-chunk TypeErrors while a navigation aborts a load (WebKit) | open, harness ignores them |
| `.4.8` | P3 | resource | macOS WebKit: "too many active WebGL contexts" after Library and 3D churn | open |
| `.4.9` | P3 | a11y | scrollable-region-focusable on a glass panel in `/rules` and `/workshop` (Chromium phone, state-dependent) | open, not reproducible statically |

Harness false positives found and fixed on the way: axe waiting on looping animations, axe's `<base>` tripping the CSP,
scrolled-away controls counted as covered, a frozen page hanging the harness, a lost-context check on a page where the
game is hidden behind `/rules`, axe on `about:blank` after going back from the first page.

No open P0 or P1.

## Next

1. A full 10 x 15 min WebKit run on a macOS runner (`-f runner=macos -f browsers=webkit`), and the final 24 h nightly cycle
   (T8.1).
2. `.4.8` and `.4.9` (P3).
