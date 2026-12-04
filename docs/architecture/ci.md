# CI and test suites

Last reviewed: 2026-12-04

`.github/workflows/ci.yml` runs on every push to `main` and every pull request. A newer push cancels the run it
supersedes (`concurrency`). Checkouts use full history (the version's commit count) with `filter: blob:none` (the
history holds gigabytes of art).

```mermaid
flowchart LR
  push["push to main / PR"] --> game["game: typecheck, build,<br/>check-bundle, check-models, check-audio"]
  push --> test["test: vitest with coverage,<br/>2 shards"] --> cov["coverage: merge shards,<br/>≥ 90% lines on engine, AI, server"]
  push --> docker["docker: build image (GHA cache),<br/>smoke test health, version, assets,<br/>USER node, compose config"]
  push --> e2e["e2e 2D: play + replay, a11y, view toggle,<br/>Library, look, telemetry"]
  push --> e3c["e2e-3d camera:<br/>no-win server, camera.mjs"]
  push --> e3g["e2e-3d game:<br/>3 turns in 3D, perf3d BUDGET=1"]
```

| Job | What it checks |
|---|---|
| `game` | `npm run typecheck` (engine, AI, server, client), `npm run build`, `tools/check-bundle.mjs` (first screen and lazy chunks, see [overview.md](overview.md#bundles-and-lazy-chunks)), `tools/check-models.mjs`, `tools/check-audio.mjs` ([asset-pipeline.md](asset-pipeline.md)) |
| `test` (shards 1 and 2) | `vitest run --coverage --shard=n/2` with blob reports. The unit tests include the engine and AI, the server (security, telemetry, relay, docs), the client's pure modules and the i18n message soak. `test/yieldBetweenTests.ts` yields a macrotask after every test, and a single test over a few seconds of synchronous work (such as `ai-strength.test.ts`) yields inside its loop: a worker blocked for over vitest's 60 s RPC timeout fails the shard with `Timeout calling "onTaskUpdate"` even though every test passed |
| `coverage` | merges the shard reports; fails under 90 % lines on engine, AI and server |
| `docker` | builds the image with `APP_VERSION`, runs it, checks `/api/health`, that `/api/version` reports the build's version for server and client, an asset and the SPA are served, `/data` is writable by `node`; validates `deploy/docker-compose.yml` |
| `e2e` | against one server (`AI_DELAY=100 PERSIST=0` and raised rate limits): `play.mjs` (a full game and its replay), `a11y.mjs` (axe WCAG 2.1 AA, desktop and tablet, 2D and 3D), `view.mjs`, `library.mjs`, `look.mjs`, `card-actions.mjs` (the selected card's actions at five sizes, on its own fixed-start server), `dir-cues.mjs` (direction choices as board cues in 2D and 3D, on its own `dir-scenario.json` server); `telemetry.mjs` starts its own server and fake OTLP collector ([observability.md](observability.md#browser-telemetry)) |
| `e2e-3d` (camera, game) | software WebGL is the slowest part, so each suite gets a runner. `camera`: `camera.mjs` (follow smoothness, framing at three sizes, pan bounds, per-player views, first person, replay) on a no-win server. `game`: `play.mjs` with `VIEW=3d TURNS=3`, then `perf3d.mjs BUDGET=1` on phone and desktop ([rendering-3d.md](rendering-3d.md#measurements-and-budgets-wiz-war-8ew47)) |

Lint (`npm run -s lint`) runs in the **typecheck, build, budgets** job, after typecheck: errors fail the build, warnings are reported only. Right after it, `npm run -s format:check` fails the job on any file Prettier would change (`.prettierignore` excludes `data/`, `assets/`, docs, specs and `tools/blender`).

## Local runs: `tools/e2e-all.mjs`

`npm run build && node tools/e2e-all.mjs [suite ...]` starts a server on a random port and runs the same scripts a
few at a time (`E2E_PARALLEL`, default 3). Suites: `play`, `play3d`, `a11y`, `view`, `library`, `look`, `rules`,
`camera`, `clicks`, `pseudo` (also `npm run soak:i18n`), `perf3d`, `cards`, `telemetry`. Suites that need special
servers get their own. Suites only run locally: `clicks.mjs` (plain click, jitter, touch tap, click after a pan and
after a first-person look all reach the 3D board), `rules.mjs`, `pseudo.mjs`, `cards.mjs` (cards fit with real fonts,
snapshots).

Review-only scripts (screenshots for the share, not pass/fail): `focus-shots.mjs`, `table-shots.mjs`,
`perf-shots.mjs`, `rollout-shots.mjs`, `topdown-timing.mjs`, `shot.mjs`. `tools/ci-timings.mjs` and
`tools/ci-watch.sh` summarise and follow CI runs.

## No-win servers and `E2E_SCENARIO`

Long 3D checks would break if the AI won or a wizard died halfway. `E2E_SCENARIO` (JSON: `seed`, `scenario`,
`victoryPoints`) makes `MatchManager.start` use a fixed seed and scenario for every match (the tutorial scenario
mechanism, see [tutorial.md](tutorial.md#scenario)). It is read only from the environment and never set in
production.

- **camera**: `victoryPoints: 99` and `minLife: 1` for all four seats, so nobody wins or dies.
- **clicks**, **perf-shots**, **cardActions**: `packages/client/e2e/camera-scenario.json`: seed `cam`, your move
  first, an opponent in sight and spells in hand, so every click has a known result.
- **counterPrompt** (local only, about 10 minutes): `packages/client/e2e/counter-scenario.json`: the opponent goes
  first with Zot! in hand and you hold counters, so its counter-spell prompts are checked at five sizes.

### Timeouts and browser cache

The e2e jobs time out after 45 minutes. Their install step has a 12-minute limit, retries the Playwright browser install up to three times (4 minutes each) and caches `~/.cache/ms-playwright`, so a hung npm, apt or browser download fails fast instead of holding a runner for hours.
