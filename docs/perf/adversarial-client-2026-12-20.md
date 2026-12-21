# Adversarial client chaos, 2026-12-20

Spec 021 WS4 (`wiz-war-nhll.4`). Harness: [client-chaos.md](../architecture/client-chaos.md)
(`packages/client/e2e/chaos.mjs`, `tools/client-chaos.mjs`, workflow `client-chaos.yml`).

## What was run

Everything on GitHub Actions against a server on the runner's own localhost, plus short local Chromium smoke runs.

| Run | Config | Result |
| --- | --- | --- |
| 50694814528 | 6 combinations, seeds 100 and 101, 15 min each | Chromium clean except one axe P3; WebKit froze in 11 of 12 runs |
| 50699632130 | WebKit, `views=2d` | still froze (not the 3D board) |
| 50704541240 | WebKit, 2D, `trace=off` | still froze (not Playwright tracing) |
| 50709751575 | both browsers, tablet and desktop, 12 min | Chromium: no leak; WebKit froze |
| 50715018704, 50715021230, 50715024084 | WebKit, one action group skipped in each | all still froze, except one clean run |
| 50717619424, 50717622869 | WebKit desktop, `skip=start` / `skip=nav,back,reload` | lobby and pages only still froze; staying on one page ran clean |

This is about a fifth of the plan's budget (10 x 15 min per combination, and the 2 x 60 min sessions were not run).
The 60-minute heap sessions and the full 10 runs are still to do once the WebKit freeze is understood, because it ends
most WebKit runs before 10 minutes.

## Results

- **Chromium (phone, tablet, desktop), about 3 hours of play**: no page errors, no stuck screens, no error boundary,
  no WebGL context loss problem. JS heap flat after warm-up (about 15 to 40 MB, no trend over 12 to 15 min; a 60-minute
  session is still to do), live WebGL contexts at most 2 and DOM nodes at most 2,200 during navigation churn.
- **WebKit**: the page's main thread freezes (no answer for 180 s) after 275 to 700 steps in most runs, once a
  Playwright WebKit page process crashed. See `wiz-war-nhll.4.2` for the narrowing: not 3D, not tracing, not one action,
  not the game, not a leak; it needs navigation (routes, back, reload); staying on one page ran 12 minutes clean.
  A 6-minute navigation-only run in WebKit on macOS did not freeze, so it may be specific to Playwright's WebKit on Linux.
  **Open, P1, not fixed.** The epic's exit criteria are not met until it is explained or shown to be a CI-environment
  artifact.

## Findings

| Bead | Sev | Class | Summary | State |
| --- | --- | --- | --- | --- |
| `wiz-war-nhll.4.1` | P2 | crash | `screenTransition` ignored the View Transition promises: an aborted transition ("Transition was aborted because of timeout in DOM update") was an unhandled rejection. Chromium desktop seed 1 step 66 | fixed, test in `motion.test.ts` |
| `wiz-war-nhll.4.2` | P1 | hang | WebKit on Linux CI: main thread frozen after a few hundred steps | open, narrowed |
| `wiz-war-nhll.4.3` | P2 | crash | WebKit: `THREE.GLTFLoader: Couldn't load texture blob:` under load (Library 3D stage) | open |
| `wiz-war-nhll.4.4` | P3 | a11y | color-contrast and scrollable-region-focusable on Library pages | open |
| `wiz-war-nhll.4.5` | P2 | crash | WebKit: 3D switch just before WebGL context loss, `getShaderPrecisionFormat` of null | open |
| `wiz-war-nhll.4.6` | P3 | a11y | nested-interactive on rules boards and the 2D board, label-content-name-mismatch on creature markers | open |
| `wiz-war-nhll.4.7` | P3 | crash | lazy-chunk TypeErrors while a navigation aborts a load (harness now ignores them) | open |

Harness bugs found and fixed on the way (not findings): axe waiting on looping animations, axe's `<base>` tripping the
CSP, scrolled-away controls counted as "covered", a frozen page hanging the harness itself.

## Next

1. Reproduce `wiz-war-nhll.4.2` on Linux (a container with Playwright's WebKit) with navigation-only steps, and capture
   the WebKit inspector or a `PWDEBUG` log; decide between an app bug and a CI artifact.
2. Then the plan's budget: 10 x 15 min per combination and 2 x 60 min per browser (the heap check needs the long runs).
3. Fix `.5` (P2) and the a11y P3s.
