# CI and test suites

Last reviewed: 2026-12-20

`.github/workflows/ci.yml` runs on pull requests, merge queue runs (`merge_group`), pushes to `main` and `v*` tags, nightly (`schedule`) and by hand
(`workflow_dispatch`). A `plan` job (`tools/ci-plan.mjs`) decides the lane and whether the change is docs-only; the
build runs once and every e2e shard serves its bundle. What CI does and doesn't prove, end to end with promote and
production signals, and the open gaps: [change-safety.md](change-safety.md).

```mermaid
flowchart LR
  ev["PR / push to main /<br/>nightly / manual"] --> plan["plan: lane and<br/>changed paths"]
  plan --> build["build: typecheck, lint, format,<br/>build, bundle/model/audio budgets"]
  plan --> test["test: vitest with coverage,<br/>2 shards"] --> cov["coverage: merge shards,<br/>≥ 90% lines on engine, AI, server"]
  build -- "client-dist artifact,<br/>version" --> e2e["e2e matrix: one runner per shard,<br/>tools/e2e-all.mjs"]
  build -- version --> docker["docker: image (GHA cache),<br/>smoke test, compose config"]
  plan -- "docs-only: skip" --> e2e
  plan -- "docs-only: skip" --> docker
  build & cov & docker & e2e --> image["image: push to GHCR<br/>(main and v* tags only)"]
  image -- "v* tags" --> bump["deploy-bump: promote.yml<br/>commits the prod tag [skip ci]"]
  plan -- "deploy/k8s changed" --> k8s["k8s: kustomize build,<br/>kubeconform"]
```

## Lanes

| Lane | When | Runs |
|---|---|---|
| PR (fast) | every pull request | the PR shards below |
| main | every push to `main` and merge queue runs | the PR and main shards |
| slow | nightly (09:17 UTC), **Run workflow** on the Actions tab (`gh workflow run ci --ref <branch>`), or the `full-e2e` label on a PR | every shard, plus the `ai-slow` job (`npm run test:ai-slow`: the AI style classification, SC-003, a few minutes of CPU, see [ai.md](ai.md#tests)) and the `webkit-macos` job (when the `MACOS_SMOKE` variable is on) |

The e2e shards (`tools/ci-plan.mjs` `SHARDS`; `tools/docs-drift.mjs` checks this table against it):

| Shard | Lane | Browser | Suites | Notes |
|---|---|---|---|---|
| `2d-game` | PR | chromium | `play`, `view`, `viewHint`, `boardDebug`, `look`, `settings` |  |
| `2d-a11y` | PR | chromium | `a11y`, `library`, `credits`, `audio`, `loading`, `menuTour`, `workshop`, `packs`, `expansions`, `houseRules`, `spellbook`, `creatures`, `dice`, `diceMulti` |  |
| `2d-tutorial` | PR | chromium | `tutorial`, `tutorialExpansions`, `telemetry`, `report`, `packModeration`, `playOffline`, `offline`, `hotseat`, `offlineDrafts` | playOffline: a game vs AI against the in-browser host; offline: airplane mode with the service worker; hotseat: pass-and-play; offlineDrafts: Workshop drafts in an offline match ([offline.md](offline.md)) |
| `2d-phone` | PR | chromium | `tutorialPhone`, `dialogs`, `menuTourPhone`, `packsPhone`, `tutorialExpansionsPhone` | the action buttons never under the hand, every dialog inside the screen; the phone suites are three shards of about 8 minutes (one was 24, [Timings](#timings)) |
| `2d-phone-rtl` | PR | chromium | `tutorialPhoneRtl`, `tutorialPhoneWideRtl`, `layout` |  |
| `2d-phone-sizes` | PR | chromium | `tutorialPhoneWide`, `tutorialPhoneShort`, `playPhone`, `playPhoneShort`, `creaturesPhone`, `dicePhone`, `spellbookPhone`, `expansionsPhone` |  |
| `2d-cues` | PR | chromium | `cardActions`, `dirCues`, `destPicker`, `destPickerPhone`, `motion`, `workshopPhone`, `workshopBlocks`, `workshopBlocksPhone`, `workshopPseudo`, `workshopPseudoRtl`, `workshopPseudoPhone`, `workshopPseudoRtlPhone` |  |
| `visual` | PR | chromium | `visual` | the visual regression check, see [Visual regression](#visual-regression) |
| `3d-game` | PR | chromium | `play3d`, `rotateSector`, `turnClock`, `soloWait`, `catchUp`, `dice3d`, `dice3dNoGl`, `dice3dSlow`, `dice3dSlow`, `resize` |  |
| `3d-creatures` | PR | chromium | `creatures3d`, `creatures3dPhone`, `workshop3d`, `destPicker3d` |  |
| `webkit-phone` | PR | webkit | `tutorialPhone`, `playPhone`, `playPhoneShort`, `frameTiming` | WebKit as an iPhone, see [WebKit and iOS](#webkit-and-ios) |
| `webkit-phone-ui` | PR | webkit | `dialogs`, `playOfflineShort`, `offline`, `hotseat` | WebKit as an iPhone |
| `webkit-phone-layout` | PR | webkit | `layout`, `menuTourPhone`, `tutorialExpansionsPhone`, `report`, `audio` | WebKit as an iPhone |
| `3d-camera-follow` | main | chromium | `cameraFollow` | follow smoothness, draw calls, pan, per-player views; `camera.mjs` `PART=follow,framing,replay` split one 9 to 18 minute job |
| `3d-camera-framing` | main | chromium | `cameraFraming` | Top and Angled at four sizes |
| `3d-camera-replay` | main | chromium | `cameraReplay` | replays, Skip, first person |
| `3d-perf` | main | chromium | `perf3d` | perf3d `BUDGET=1` |
| `2d-tutorial-sync` | main | chromium | `tutorialOffScript`, `tutorialFocus` | tutorialOffScript: every lesson off script, about a minute; tutorialFocus: the lessons followed by their highlights in 2D |
| `3d-tutorial-focus` | main | chromium | `tutorialFocus3d` | the 2D focus checks in 3D, the camera letting go on a drag and cutting under reduced motion |
| `3d-tutorial-mc` | main | chromium | `tutorialMc3d` | the Malefic Curses lesson in 3D, every target it asks for lit and tappable |
| `3d-tutorial-mc-phone` | main | chromium | `tutorialMc3dPhone` | the same at phone size |
| `webkit-mc-desktop` | main | webkit | `tutorialExpansions`, `tutorialMc3d` | the Malefic Curses lesson's targets in WebKit at 1280x800, 2D and 3D (wiz-war-g1bi) |
| `webkit-mc-phone-3d` | main | webkit | `tutorialMc3dPhone` | the same in 3D on the iPhone; the 2D phone run is `webkit-phone-layout`'s `tutorialExpansionsPhone` |
| `counter-prompt` | slow | chromium | `counterPrompt` | about 10 minutes |
| `i18n-soak` | slow | chromium | `pseudo`, `tutorialPseudo`, `tutorialPseudoRtl` |  |

Typecheck, lint, format, the unit tests and coverage run in every lane. **Docs-only changes** (every changed file under
`docs/`, `specs/`, `.beads/`, `.specify/`, `review/` or a `*.md`) skip e2e and docker; the unit tests still run (they
lint the docs, `packages/server/test/docs.test.ts`). The slow lane always runs everything. `packages/server/test/ciPlan.test.ts` checks the plan.

To run the slow suites on a pull request, add the `full-e2e` label (`gh pr edit <n> --add-label full-e2e`): labelling
starts a run of its own, in its own concurrency group, so it does not cancel the PR's push run. Other labels start no
jobs.

**Concurrency**: a PR's newer push cancels its older PR run. Pushes to `main`, tags and merge queue runs are grouped
by commit, so they never cancel each other (37 of 91 main runs were cancelled this way, G9); the `image` job has its
own non-cancelling group per ref, so `:main` is moved by one run at a time. Every main commit therefore gets its own
`ci` run (its check is the per-commit status), and promote's readiness summary lists any commit since the live release
without a green run of its own (failed, cancelled by hand, or never started; `wiz-war-czh.9`).

## Landing changes

Agents land work through pull requests (wiz-war-czh.8, [change-safety.md](change-safety.md) G8), not pushes to `main`:

```sh
git push -u origin HEAD                       # the worktree's branch
gh pr create --fill --base main               # .github/pull_request_template.md
gh pr merge --auto --squash --delete-branch   # lands when ci-ok is green
```

- The PR lane runs on the PR (on GitHub's merge of it with `main`). **`ci-ok`** is the single required check: it
  needs every job and passes when each passed or was skipped by the plan (the e2e matrix's job names change, so they
  can't be required one by one).
- **Docs-only fast path**: the plan skips e2e and docker for docs-only changes, so `ci-ok` is green in a few minutes.
- After the squash merge the push to `main` runs the main lane on the landed commit, uncancelled, and publishes the
  image. A main-lane failure there is blamed on one PR, not on a burst of pushes.
- **Merge queue**: `merge_group` runs get the main lane, so a queue would test the merged result with the 3D shards
  before landing. GitHub only offers merge queues to organisation-owned repositories; this one is user-owned, so
  today auto-merge plus the required check is the flow, and the trigger is ready if the repo moves to an org.
- The ruleset `main: PR + ci-ok` is on (2026-12-07): `main` takes changes only through pull requests with a green
  `ci-ok`, no force pushes or deletion. The repo admin can bypass only when merging a PR (direct pushes are rejected,
  agents included); the promote deploy key bypasses always. A personal-account
  repo can't list the GitHub Actions app as a bypass, so `promote.yml` checks out with the write deploy key
  `PROMOTE_DEPLOY_KEY` (Actions secret; private copy in Owyn's Keychain `wizwar-PROMOTE_DEPLOY_KEY`) and pushes its
  `[skip ci]` tag-bump commit with it.

## Quarantine

`tools/quarantine.json` lists known-flaky e2e suites (`e2e[].suite`, `tools/e2e-all.mjs` names; with `browser: "webkit"` only in that engine) and vitest files
(`vitest[].file`). Each entry has a `bead`, an `expires` date and a `reason`.

- **e2e**: `tools/e2e-all.mjs` still runs a quarantined suite and prints it as `⚠`; its failure doesn't fail the
  shard. In CI every shard writes a table of its suites, times and quarantine notes to the job summary.
- **vitest**: `vitest.config.ts` excludes quarantined files from the normal run (and the coverage merge);
  `node tools/quarantine.mjs vitest` runs them separately in test shard 1, reports pass or fail in the summary, and
  never fails.
- **Expiry**: an entry stops protecting its test after `expires` and the test blocks again.
  `node tools/quarantine.mjs check` (test shard 1, and `ciPlan.test.ts`) fails on an entry without a bead, without an
  expiry, or expiring more than 14 days out.
- **Re-runs**: the `ci-ok` job notes a re-run (`run_attempt` > 1) in its summary. `npm run ci:reruns`
  (`tools/ci-reruns.mjs [--limit n] [--branch main] [--jobs]`) prints main's runs, re-runs, cancellations and failures
  per week, and with `--jobs` the jobs that failed on attempt 1 of each re-run run.

**Policy**: the target is zero re-runs. A suite that needs a re-run twice is quarantined with an open bead and an
owner, for at most 14 days. It leaves quarantine (is promoted) once it has passed with zero re-runs, for example
`node tools/e2e-all.mjs <suite>` 10 times in a row with `E2E_PARALLEL=1`, plus its CI shard on `main`. Close the bead
and remove the entry in the same change. An expired entry is extended only with a new reason in the bead.

## Jobs

| Job | What it checks |
|---|---|
| `plan` | `tools/repo-hygiene.mjs` fails on a tracked `node_modules` path or a tracked symlink pointing outside the repo ([repo hygiene](#repo-hygiene)); `tools/asset-guard.mjs` fails a change that drops an approved manifest entry or deletes an approved asset's file unless the PR has the `asset-delete` label or a commit an `Asset-Delete: <reason>` trailer ([asset-pipeline.md](asset-pipeline.md#import-safety)); `tools/docs-drift.mjs` fails when a doc's claim disagrees with the code ([docs drift](#docs-drift)); then `tools/ci-plan.mjs`: the lane from the event and labels, `git diff` against the PR base (or the push's `before`) for docs-only, and the e2e matrix as JSON. Unknown changes (a new branch) count as code |
| `build` | `npm run typecheck` (engine, AI, server, client), `npm run -s lint` (errors fail, warnings reported), `npm run -s format:check` (fails on any file Prettier would change; `.prettierignore` excludes `data/`, `assets/`, docs, specs and `tools/blender`), `npm run build`, the [load smoke](#load-smoke), `tools/check-bundle.mjs` (first screen and lazy chunks, see [overview.md](overview.md#bundles-and-lazy-chunks); a budget past 90% warns, see [bundle headroom](#bundle-headroom)), `tools/npm-audit.mjs` ([npm audit](#npm-audit)), `tools/check-models.mjs`, `tools/check-audio.mjs` ([asset-pipeline.md](asset-pipeline.md)). Uploads `packages/client/dist` (about 4 MB) as `client-dist` and outputs the version |
| `test` (shards 1 and 2) | `vitest run --coverage --shard=n/2` with blob reports (vitest 5 writes them to `.vitest/blob`, which the `coverage` job downloads and merges). The unit tests include the engine and AI, the server (security, telemetry, relay, docs), the client's pure modules and the i18n message soak. `test/yieldBetweenTests.ts` yields a macrotask after every test, and a single test over a few seconds of synchronous work (such as `ai-strength.test.ts`) yields inside its loop: a worker blocked for over vitest's 60 s RPC timeout fails the shard with `Timeout calling "onTaskUpdate"` even though every test passed |
| `ai-slow` (slow lane only) | `npm run test:ai-slow`: `packages/ai/test/ai-styles.test.ts` with `AI_SLOW=1` (skipped in the unit shards) |
| `coverage` | merges the shard reports; fails under 90 % lines on engine, AI and server |
| `docker` | builds the image with the build job's `APP_VERSION`, checks the production startup guard refuses `E2E_SCENARIO` (exit 1), runs it with a test `ANALYTICS_ID_SECRET`, checks `/api/health`, that `/api/version` reports that version for server and client, the SPA is served, `tools/check-image-assets.mjs` fetches one file from every `assets/` directory and every client `public/` file in `git ls-files` plus the page's `/static/` bundle (a directory the Dockerfile misses fails), `/data` is writable by `node`; validates `deploy/docker-compose.yml`; then the [image scan](#image-scan) |
| `k8s` (when `deploy/k8s/`, `tools/k8s-validate.mjs` or `ci.yml` change) | installs pinned `kustomize` and `kubeconform` and runs `node tools/k8s-validate.mjs` (`npm run k8s:validate` locally): renders every target under `deploy/k8s`, including `examples/generic` so the generic base keeps rendering (the KSOPS generator swapped for each target's placeholder `secret.example.yaml`) and validates it strictly, with CRD schemas from the datreeio catalog ([deploy-selfhosted.md](deploy-selfhosted.md#validation)) |
| `image` (pushes to `main` and `v*` tags, and manual runs on `main`) | after `build`, `test`, `coverage`, `docker` and every `e2e` shard pass, and not for docs-only pushes: rebuilds the Dockerfile for linux/amd64 (layers from the `docker` job's GHA cache), with provenance and SBOM attestations and OCI labels, and pushes `ghcr.io/owynrichen/wiz-war:<short sha>`, `:<version>` (`+` → `-`), plus `:main` on `main` (only while the commit is still main HEAD) or `:latest` on a tag. A green `workflow_dispatch` run on `main` publishes the same tags, and skips the push when `:<version>` is already in GHCR (the push run published it). Uses `GITHUB_TOKEN` with `packages: write` (job-scoped). Never runs on pull requests or nightly runs. Package visibility and cluster pull access: [deploy-selfhosted.md](deploy-selfhosted.md#image) |
| `staging-bump` (pushes to `main`) | after `image`, when the commit staging runs is an ancestor of this one (so a late older run never rolls staging back, and a newer commit with no image, docs only or a red e2e, never strands staging on an older one: wiz-war-b84b): force-pushes the `staging-deploy` branch (main's commit plus a `staging: wizwar <tag> [skip ci]` commit setting the image in `deploy/k8s/overlays/staging`), which Argo CD's `wizwar-staging` app deploys; `staging-e2e` (only when this run deployed) then posts `staging/e2e` on the commit, which promote requires ([deploy-selfhosted.md](deploy-selfhosted.md#staging)). `GITHUB_TOKEN` with `contents: write` |
| `staging-e2e` (after `staging-bump`) | waits for `https://wizwar-staging.owynrichen.com` to run the image, then the smoke test (with the `STAGING_METRICS_TOKEN` secret, staging's own metrics token, for the `/api/health?deep=1` dependency check), the robots/staging checks and a 1-turn 2D AI match (`play.mjs`) through the public path; records the `staging/e2e` commit status promote requires (`statuses: write`). Not part of `ci-ok` ([deploy-selfhosted.md](deploy-selfhosted.md#staging)) |
| `e2e` (matrix) | one runner per shard: downloads `client-dist`, then `node tools/e2e-all.mjs <suites>` with `E2E_PARALLEL=1` (software WebGL on 2 CPUs is timing-sensitive, so a shard's suites run one at a time), `APP_VERSION` from the build job (so the server and bundle agree without git history). The runner starts the servers each suite needs (no-win, fixed-start, fixed-seed). On failure it uploads `e2e-logs/` (every server's log and every suite's full output) as `e2e-logs-<shard>` |
| `golden-synth` (nightly and manual runs) | each new `release/*` image plays a seeded match; its save and replay become golden fixtures; it fails only if today's engine reaches a different outcome. Publishing (a `golden/<run>` branch pushed with `PROMOTE_DEPLOY_KEY`, then a PR, or a job-summary link when Actions may not open PRs) is a non-failing step (wiz-war-cnx5) ([change-safety.md](change-safety.md#golden-fixtures)). Not a `ci-ok` gate |
| `webkit-macos` (nightly and manual runs, when `MACOS_SMOKE` is `true`) | on `macos-latest`: Playwright's WebKit on macOS as an iPhone (frameTiming, menuTourPhone, playPhone, dialogs), [WebKit and iOS](#webkit-and-ios) |
| `deploy-bump` (`v*` tags only) | after `image`: calls `.github/workflows/promote.yml` with the version tag, which commits `deploy: wizwar <tag> [skip ci]` to `deploy/k8s/overlays/prod` (Argo CD deploys it) and tags the image's commit `release/<tag>` ([deploy-selfhosted.md](deploy-selfhosted.md#release-tags); not `v*`, so it triggers nothing). The same workflow runs by hand for `main` builds (empty tag: the newest image a successful main run published; `wait` waits for HEAD's run). Its push uses `GITHUB_TOKEN`, so it starts no CI run ([deploy-selfhosted.md](deploy-selfhosted.md#cicd)). Promote refuses a commit without a green `staging/e2e` status unless `skip_staging_gate` is set ([deploy-selfhosted.md](deploy-selfhosted.md#staging)) |

**Vitest on 2-vCPU runners**: vitest's default of one worker per shard runner (CPUs minus one) is kept. Two workers
fight the main process for the second CPU, which is what starved its RPC (`onTaskUpdate`, wiz-war-3cd); two shards
on separate runners give the parallelism instead.

## Adversarial workflow

`adversarial.yml` (nightly 03:17 UTC and `workflow_dispatch` with `seed`, `runs`, `minutes`) is spec 021's CI lane. The
engine job (WS1) runs `tools/adversarial-engine.ts` on 4 shards (by seed/8, so every shard plays every game family): seeded random and AI-vs-AI games over every expansion,
option set, deck and player count (`configFor(seed)` in `tools/adversarial/engine-harness.ts`), with invariant, stuck
and replay checks on every game and the legality oracle on 1 in 20 states (every listed action must apply; mutated,
unlisted ones must be rejected with no state change; shape-invalid ones are dropped first, as the server's
`validateAction` does). It also replays the logs in `packages/engine/test/replays/` (written by
`tools/adversarial/save-replays.ts` at a release) and compares final state hashes. Each shard uploads
`findings-<n>.jsonl` (seed, class, severity guess, detail); reproduce one with `--seed N --runs 1`. It fails on a P0 or
P1 finding. `packages/engine/test/adversarial.test.ts` keeps the harness working in the normal lane.

## Mutation workflow

`.github/workflows/mutation.yml` (nightly at 10:47 UTC, 02:47 Pacific, and manual runs; never on pull requests) is the
engine mutation score ([change-safety.md](change-safety.md#mutation-testing)). Four parallel jobs, one per set
(`core`, `board`, `creatures`, `schools`, `grimoire`: the modules are in the matrix), each a `npx stryker run --concurrency 2 --mutate <set>`
followed by `tools/mutation-floor.mjs`, which fails the job when a module of that set is under `tools/mutation-floors.json`
and prints the scores to the job summary (the `core` job first runs the property tests, `properties.test.ts` and the line-of-sight reference
check `losProperties.test.ts`, with a bigger budget, `PROP_RUNS=150 PROP_STEPS=500`, seed = run number). The longest is `board` (about 45 minutes); the job timeout is 240.
Each uploads `reports/mutation/` as `mutation-report-<set>`. To get a full report for a branch,
`gh workflow run mutation.yml --ref <branch>`. It is a workflow of its own, not a `ci.yml` job, so a long run never holds
the nightly `ci` run open and a score dip or timeout never turns that run red. Promote's "Nightly slow lane gate"
therefore never sees it; promote's summary only prints the last `mutation` run's result as a warning.

## Repo hygiene

wiz-war-u2lb. PR #108 committed a `node_modules` symlink into a worktree; Argo CD refuses a repo with an
out-of-bounds symlink and stopped rendering every app until #113 untracked it. `tools/repo-hygiene.mjs` (the `plan`
job, tested by `packages/server/test/ciHygiene.test.ts`) reads `git ls-files -s` and fails on any path with a
`node_modules` segment and on any symlink (mode `120000`) whose target is absolute or resolves above the repo root.

Before committing in a worktree, run `node tools/repo-hygiene.mjs` (or add it to `.git/hooks/pre-commit`), and
check `git status` for a `node_modules` entry: `.gitignore` ignores `node_modules` as a file or a directory, but
`git add -f` or an older `.gitignore` can still track it.

## Docs drift

wiz-war-czh.20 ([change-safety.md](change-safety.md) G20). The docs had claimed an image scan CI didn't run, an engine
version stored matches didn't carry, and lanes that had moved on. `tools/docs-drift.mjs` (`npm run docs:drift`; the
`plan` job, builtins only so it runs before `npm ci`; `packages/server/test/docsDrift.test.ts` runs it too) reads
every name and number from the file that implements it and prints `doc:line: claim, file says ...` for each mismatch:

| Doc claim | Checked against |
|---|---|
| this page's [Jobs](#jobs) table, both ways (`ci-ok` is under [Landing changes](#landing-changes)) | the jobs in `.github/workflows/ci.yml` |
| the [shard table](#lanes): lane, browser and suites of every shard, both ways | `tools/ci-plan.mjs` `SHARDS` |
| the [suite lists](#local-runs-toolse2e-allmjs): every suite, and the ones in no shard | `tools/e2e-all.mjs` `SUITES` |
| the budget table in [overview.md](overview.md#bundles-and-lazy-chunks), both ways | `tools/check-bundle.mjs` budgets |
| model and audio budgets in [asset-pipeline.md](asset-pipeline.md), [audio.md](audio.md) and `docs/3d-style-guide.md` (named phrases, listed in the script) | `BUDGET` and `TOTAL` in `tools/check-models.mjs`, `tools/check-audio.mjs` |
| alert names in [alerts.md](../runbooks/alerts.md) (`{A,B}` expands), both ways | `- alert:` rules under `deploy/k8s` |
| the key table and inventory in [secrets.md](secrets.md) | every `secret.example.yaml`, `deploy/secret-expiry.json`, `secrets.*` in the workflows |
| backticked snake_case options on doc lines about promote or rollback | the `inputs` of `promote.yml`, `rollback.yml`, `ios-sim.yml` |
| server environment variables | every `env.X` the server reads is mentioned in `docs/` or the README; every configmap key under `deploy/k8s` is read by the server (`OTEL_*` are the SDK's) |

When a check fails, fix the doc (or the code, if the doc was right). When rewording a budget sentence, update its
phrase in the script; it says when a phrase is gone.

## npm audit

wiz-war-f03y. The `build` job runs `tools/npm-audit.mjs`: `npm audit --omit=dev` (what ships) and the full audit,
with a severity table in the job summary. A **critical runtime** advisory fails the job unless
`tools/audit-exceptions.json` lists its id (`GHSA-...`) with a `reason` and an `expires` date at most 90 days out
(checked by `ciHygiene.test.ts`); high advisories, and critical ones only in dev dependencies, raise warning
annotations. It complements the [image scan](#image-scan): npm audit sees the lockfile, Trivy the built image
(OS packages and the runtime `node_modules`); a finding in both is fixed once, by a lockfile or base image update.

Accepted moderates (wiz-war-qipw): six remain, `glob` and `minimatch` under `workbox-build` (through
`vite-plugin-pwa`) and under `@stryker-mutator/core`. They are build and dev only: the precache list is globbed from
our own `dist`, the mutation run reads our own config, nothing ships, and the runtime audit is clean. They are
accepted, not overridden, because both overrides were tried and break the build: `glob` 14 doesn't load in
`workbox-build@7.4` (which needs `glob@^11`), and forcing `minimatch` to `^11` leaves the service worker with 3
precache entries instead of about 250 (its patterns stop matching), which breaks offline play (the `offline` e2e
suite catches it). Revisit when workbox-build and stryker update them.

## Bundle headroom

wiz-war-czh.17. `tools/check-bundle.mjs` warns (a `::warning` annotation and a job summary list) for every budget
over 90% of its limit, so a squeeze is seen before a feature fails the build. It also logs one
`bundle-sizes: {...}` JSON line; the promote readiness summary runs `tools/bundle-trend.mjs 5`, which reads that line
from the build job logs of the last 5 `main` push runs and shows a size-per-commit table. The logs are the record (no
artifact or data branch), so the trend reaches back as far as GitHub keeps logs. wiz-war-czh.29 bought headroom by
splitting the art manifest out of the first screen and the sandbox worker and lowered their budgets to 140 and 75 KB
([overview.md](overview.md#bundles-and-lazy-chunks)).

## Image scan

wiz-war-czh.14. The `docker` job scans the image it built with Trivy (pinned in `ci.yml`, vulnerability DB cached
by `aquasecurity/setup-trivy`, pulled from the ECR mirror):

- `trivy image` and `trivy sbom` on a CycloneDX SBOM of the same image: a **fixable CRITICAL** fails the job; fixable
  HIGH findings print and raise a warning annotation only.
- The runtime image has no npm, npx or corepack (the server runs with `node` and `tsx`), so their bundled packages
  are not scanned or shipped; the first scan's fixable criticals (`cross-spawn`, and `ws` HIGH) were fixed by a lockfile update.
- The base is `node:26-bookworm-slim` pinned by digest, and the runtime stage runs `apt-get upgrade` (wiz-war-4sz8):
  Debian security fixes land at build time, and Dependabot's weekly Docker update bumps the digest, so the upgrade
  layer is rebuilt at least weekly. `node:26-trixie-slim` was tried (2026-12-09) and scanned worse: 46 open findings,
  none fixable (newer util-linux and sqlite CVEs), against bookworm's unfixed handful after the upgrade.
- Exceptions go in `.trivyignore.yaml`, each with a `statement` (why) and an `expired_at` at most 90 days out, after
  which the finding fails again; `packages/server/test/trivyIgnore.test.ts` enforces both.
- CRITICAL and HIGH results upload as SARIF to GitHub code scanning (category `trivy-image`; free on a public repo);
  the SBOM, SARIF and HIGH table are kept as the `image-scan` artifact for 30 days.

Dependabot alerts and **security updates** are on (enabled 2026-12-07 with
`gh api -X PUT repos/owynrichen/wiz-war/vulnerability-alerts` and `.../automated-security-fixes`): an alert only opens
a PR, which lands through CI like any other. The routine version-update policy is below.

## Dependency updates

wiz-war-czh.15. `.github/dependabot.yml` opens **weekly** (Monday) version-update PRs for npm, GitHub Actions and
the `Dockerfile` base image, at most 5 npm, 3 Actions and 2 Docker PRs open at once (security updates are not capped).
npm updates are grouped so packages that must move together arrive as one PR: the vitest family (`vitest`,
`@vitest/*`, `tinypool`, `glob`; split bumps broke `npm ci` with ERESOLVE and the coverage gate, wiz-war-3gi),
Playwright, three/react-three-fiber, React, oxlint/prettier/TypeScript, OpenTelemetry, and every other dev-dependency
minor/patch bump. npm and Docker PRs carry the `full-e2e` label so they run the full lane.

Every action in `.github/workflows/*` is pinned to a full commit SHA with a `# vX.Y.Z` comment (wiz-war-9d7k), so a
moved tag can't change what a job with `contents: write`, `packages: write` or the deploy key runs. Dependabot's
`github-actions` ecosystem reads that comment and bumps the SHA and the comment together; `ciHygiene.test.ts` fails on
any unpinned action.

- A Dependabot PR goes through the normal [PR flow](#landing-changes): it lands only when `ci-ok` is green, with no
  direct pushes. The repo owner (or an agent acting for them) reviews and merges it with
  `gh pr merge --auto --squash --delete-branch`; a failing one is fixed on its branch or closed with a bead filed for a
  coordinated upgrade, never merged red.
- PRs that change `.github/workflows/` need a token with the `workflow` scope to push fixes or merge; the
  maintainer's `gh` token now has it.
- The `dev-minor-patch` group excludes every package a named group owns, so a package never arrives in two groups
  (#102 once pulled Playwright in there, splitting it from the staging gate's pinned Playwright image).
- **Held major:** the Docker `node`
  base image (#91 wanted 26 while CI tests on 22; it moves with `setup-node`, engines and docs, wiz-war-lzul) is
  ignored until their migration beads land.
- Playwright bumps must also bump the staging gate's image (`deploy/k8s/overlays/staging/gate-hook.yaml`,
  `mcr.microsoft.com/playwright:v<version>-noble`); `k8sValidate.test.ts` fails until they match.

## Secret expiry

`.github/workflows/secret-expiry.yml` (monthly, manual) runs `tools/secret-expiry.mjs` over
`deploy/secret-expiry.json` (dates only) and fails, opening or commenting on an issue, when a token or key is within
30 days of its expiry or planned rotation ([secrets.md](secrets.md#reminders)). Not a `ci-ok` gate.

## Caches and checkouts

- **npm**: `actions/setup-node` caches `~/.npm` on `package-lock.json`.
- **Playwright**: only Chromium's headless shell (`install --only-shell`; every suite runs headless), cached in
  `~/.cache/ms-playwright` under the installed Playwright version (not the whole lockfile, which changed the key on
  any dependency bump). On a hit the step only checks the cached browser starts; the download and `--with-deps` apt
  install run only on a miss or when the runner image lacks a library, three tries of 5 minutes each. The
  `webkit-phone*` shards cache WebKit plus the Chromium shell under their own key (`playwright-webkit-...`).
- **Build**: built once per run and shared as an artifact; the Vite 8 (Rolldown) build takes under 10 s, so no build cache. `vite-plugin-pwa` builds `sw.ts` with the Vite 7 that vitest brings (both resolve, only the app build uses 8). Dependabot groups `vite` and `@vitejs/*` into one PR.
- **Docker**: layers in the GHA cache (`type=gha,mode=max`).
- **Checkouts**: only `plan` and `build` fetch history (`fetch-depth: 0`, `filter: blob:none`: commits and trees for
  the diff and the version's commit count, not the gigabytes of art blobs). Tests, coverage, docker and e2e use a
  shallow checkout. No job fetches Git LFS files (`art-source/**`, the Blender sources, are only used on the art PC):
  `actions/checkout` leaves `lfs: false`.

## Timings

Wall time from the push to the last job, from `npm run ci:timings` (`tools/ci-timings.mjs`):

| | Before (run 47377585257, one 2D e2e job and two 3D jobs, each building) | After |
|---|---|---|
| Push to main | 16 to 23 minutes (run 47377585257: 19 m 40 s; critical path the 3D camera job, 9 to 18 minutes; the 2D e2e job 8 m 20 s) | 11 m (run 47411578433: longest shard `3d-camera-replay` 9 m 36 s, the others 3 to 5 minutes) |
| Pull request | same as main (no PR lane) | 5 m 35 s to 6 m (runs 47395339707, 47405660724, 47409690769: longest shard `2d-a11y`, 3 to 5 minutes) |
| Nightly, manual or `full-e2e` | — | about 12 minutes (run 47405659317: `counter-prompt` 10 m 40 s) |

### Review of 2026-12-13 (wiz-war-217u)

Measured over the last 50 pull request runs and 50 pushes to main (`gh run list` / `gh run view --json jobs`), time
from the run's creation to a green `ci-ok`, in minutes:

| | p50 | p90 | Longest shard (p50 / p90) | Last e2e shard started after (p50 / p90) |
|---|---|---|---|---|
| Pull request, before | 30.2 | 44.3 | `2d-phone` 23.8 / 27.7 (then `webkit-phone-ui` 15.1 / 18.2) | 6.7 / 28.7 |
| Push to main, before | 29.0 | 38.4 | `2d-phone` 24.4 / 28.1 (then `3d-tutorial-focus` 13.7 / 21.8) | 7.3 / 33.9 |
| Expected after (suite medians, `tools/ci-balance.mjs`) | about 15 | queue bound | `webkit-phone-ui` about 11, everything else 10 or under | unchanged |

What the numbers said, and what was done:

- **The critical path was one shard.** `2d-phone` ran its 16 suites in 24 minutes, close to its 30-minute timeout,
  while every other PR shard took 3 to 15. It is now three shards of about 8 minutes (`2d-phone`, `2d-phone-rtl`,
  `2d-phone-sizes`); the WebKit pair (15 and 8 minutes) is three shards of 8 to 10; the main lane's
  `3d-tutorial-focus` (14 to 22 minutes) is three single-suite shards. Every suite still runs in the same lane and
  browser, so each lane is as strong as before.
- **Shard balance from the timing data**: `npm run ci:balance` (`tools/ci-balance.mjs [runs]`) reads each suite's `✓ suite (123s)` line
  from the last successful main runs' e2e logs and prints each shard's expected minutes and a longest-first packing of
  every lane and browser into the same number of shards. Run it when a shard passes about 12 minutes and move suites
  by its suggestion (shard names are free to change: only `ci-ok` is required).
- **Setup is already cheap**: `npm ci` from the npm cache, the Playwright browser cache (install p50 under 5 s, p90
  about 35 s when the cached browser needs apt) and the shared `client-dist` artifact (no shard builds) add about a
  minute per shard. A prebuilt container image with the browsers would save under a minute and was not worth the
  upkeep.
- **Queue wait is the rest.** The free plan runs 20 jobs at once across the repository; with several agents pushing,
  the last shard of a run often waits 20 to 30 minutes for a runner (p90 above), and that, not run time, is the p90.
  More shards cost about a minute of setup each, so the split stays at shards of 8 to 10 minutes instead of many tiny
  ones; superseded PR runs are already cancelled.
- **Re-runs**: 6 of the 50 PR runs (none on main) were second attempts, each re-running the whole failed shard; with
  the shards a third the length, a re-run costs about 8 minutes instead of 24. Flaky suites still go to quarantine
  (see [Quarantine](#quarantine)).
- **Not done**: path-based suite selection on PRs (the client is one bundle, so almost every change can reach every
  suite, and a wrong guess is a red main); skipping docker and Trivy on PRs (2 minutes, in parallel, never on the
  critical path); larger runners (paid; the queue, not CPU, is the p90); more Playwright workers per shard (the 3D
  suites are timing-sensitive on 2 software-WebGL CPUs, and the phone suites now finish in 8 minutes anyway).

## WebKit and iOS

G1 in [change-safety.md](change-safety.md): iPhone-only bugs (`wiz-war-klv` animation speed, `wiz-war-dom` audio)
shipped after green Chromium-only CI.

- **`webkit-phone`, `webkit-phone-ui` and `webkit-phone-layout` shards (every PR and push, about 8 to 10 minutes each)**: Playwright WebKit on the ubuntu runners, `BROWSER=webkit`. The
  scripts open their browser through `packages/client/e2e/browser.mjs`: in WebKit a phone-sized context (under 900 px,
  unless the suite asks for `hasTouch: false`) is an iPhone: DPR 3, touch, `isMobile` (Linux only: Playwright's macOS
  WebKit can't emulate it) and Safari's user agent. `E2E_PHONE=440x796` (an iPhone 17 Pro Max with Safari's toolbars)
  sets every suite's `VIEWPORT` except the short-phone ones (under 700 px tall); `TOUCH=1` taps. `SAFE` insets and
  display sleep only matter on a Mac and are off. `report`'s filing flow stays in Chromium until WebKit's page capture
  is fixed (`wiz-war-05j`); its iPhone part (composition, the description's size) runs in WebKit. On a cache miss the
  WebKit libraries come from apt with a 30-second download timeout and 5 retries, and the downloaded packages are
  cached (`~/apt-archives`, keyed by the Playwright version), because the runner's apt mirror can crawl past the
  install step's 15-minute limit (`wiz-war-pttf`); a WebKit shard's install step may take 30 minutes (its job 45) so a
  slow first download can fill that cache.
  Quarantined in WebKit only (they still run and report): `tutorialPhone` (taps in the advanced tutorial miss about one
  run in three, `wiz-war-3cm`) and `audio` (the music stays at 0 after looping on Linux, `wiz-war-wb9`).
- **`frameTiming`** (`e2e/frame-timing.mjs`, wiz-war-klv): drives the page's `requestAnimationFrame` at 30, 60 and
  120 Hz and checks the 3D scene clock (`window.__wizwarPace.scene`, which every clip, walk and effect reads) keeps
  wall time within 15 %, and runs 2× at the `faster` speed. It caught the klv fix's
  stopped clock (`frameloop="never"` stops r3f's clock and clears its `autoStart`, so every step was 0; fixed in
  `wiz-war-1a8`). `__wizwarPace.sceneAt` is stamped when the clock is read, at the frame's start: stamped after the
  draw, a multi-second first-use shader compile under software GL put the frame's wall time in one sample and its
  scene time in the next, reading 0.6x on about one CI run in three (`wiz-war-dt57`).
- **`webkit-macos` (nightly, manual; off)**: the same engine on `macos-latest` (macOS minutes are free on a public repo).
  Two trial runs (2026-12-07) waited over 15 minutes without a macOS runner and were cancelled, so the job only runs
  when the repo variable `MACOS_SMOKE` is `true`, and `ci-ok` doesn't wait for it.
  This is WebKit, not Safari itself: Playwright's build, not Apple's.
- **Locally on a Mac, keep the screen unlocked and awake** (wiz-war-ib1h): Playwright WebKit on a locked Mac can't
  click anything (the `html` element intercepts every pointer event) and fails audio ("Failed to start the audio
  device"), so every test fails at its first tap. `tools/mac-display.mjs` reads the lock (`CGSSessionScreenIsLocked` in
  `ioreg -n Root -d1`) and display power (`IODisplayWrangler`); with `BROWSER=webkit`, `tools/e2e-all.mjs` refuses to
  start on a locked or sleeping display, holds `caffeinate -d -i` for the run, polls every 10 s and warns that later
  failures aren't real if the screen locks mid-run. `launch()` in `packages/client/e2e/browser.mjs` throws the same
  for a script run on its own. `E2E_IGNORE_DISPLAY=1` skips the check. For long runs, `caffeinate -u -d -i` and
  turn off "Require password after screen saver".
- **`load-test` (staging load and soak test, wiz-war-czh.18)**: `.github/workflows/load-test.yml`, by hand only
  (`gh workflow run load-test.yml`, optional `tag`, `minutes`, `players`, `pvp`); promote runs the same
  `npm run load-test:staging` step itself before a risky promote. Server-side metrics, errors and an actions floor
  gate it; the runner's round trip to staging is informational (wiz-war-zeqe). See
  [deploy-selfhosted.md](deploy-selfhosted.md#load-testing).
- **`protocol-fuzz` (server and protocol fuzzing, wiz-war-nhll.3)**: `.github/workflows/protocol-fuzz.yml`, by hand only
  (`gh workflow run protocol-fuzz.yml`, optional `seed`, `minutes` (30), `only`): four runners fuzz a server on their own
  localhost, never prod or staging; findings are uploaded as `fuzz-findings.jsonl` and the job fails on any. See
  [protocol-fuzz.md](protocol-fuzz.md).
- **`client-chaos` (client chaos and monkey testing, wiz-war-nhll.4)**: `.github/workflows/client-chaos.yml`, by hand only
  (`gh workflow run client-chaos.yml`, optional `seed`, `minutes` (15), `runs` (10), `sizes`): Chromium and WebKit x
  phone, tablet, desktop against a server on the runner's own localhost; findings are in the `chaos-*` artifacts and the
  job fails on any. See [client-chaos.md](client-chaos.md).

### Load smoke

The `build` job runs `npm run load-test:smoke`: two bots play against an in-process server for a minute
(`--think 500 --stall 60 --min-actions 10`). It fails when the bot stops playing, as it did when protocol 5's state
patches (`patch`, `actionsPatch`) left the bot without legal actions after its first move: the staging load test of
promote run 49226397368 then sat for 15 minutes at one action per bot. Any run stops early once connections are open
and no action was sent for `--stall` seconds (default 90).
- **`ios-sim` (Mobile Safari in the iOS Simulator, wiz-war-czh.23)**: `.github/workflows/ios-sim.yml`, its own
  workflow (so `ci-ok` never waits for a macOS runner), with a 30-minute timeout. It runs nightly (09:41 UTC) when
  the repo variable `IOS_SIM_SMOKE` is `true`, by hand (`gh workflow run ios-sim.yml`, optional `base`), and from
  promote's **Run workflow** with `ios_smoke` ticked (a separate job: informational, the promote doesn't wait for it).
  On `macos-26` it boots the newest runtime's iPhone Pro Max (iPhone 17 Pro Max, iOS 26.5: 440×796 CSS px with
  Safari's toolbars, DPR 3), opens Safari once (`xcrun simctl openurl`, a cold first launch outlasts safaridriver's
  session timeout), runs `sudo safaridriver --enable` and `safaridriver -p 4444`, and drives Mobile Safari with
  `safari:useSimulator` from `tools/ios-sim-smoke.mjs` (webdriverio, installed outside the workspace) against
  staging: the page loads, Create match opens the lobby, Start match starts a 3D match vs AI, the board's WebGL canvas
  renders (or the 2D fallback), End Move & Cast. Then the same smoke offline (specs/017-offline-play, `OFFLINE=1`):
  the service worker installs, `tools/ios-sim-net.sh on <host>` drops traffic to the site with the macOS packet
  filter (safaridriver on localhost keeps working), and the match runs against the in-browser host in 3D with the
  settings from GH #315 (Casual AI fill, no turn limit, a blank reconnect window); it runs even when the online smoke
  fails, and a failed Start records the error toast's text. The
  network is always restored after. Screenshots per step, `result.json` and `safaridriver.log` are the
  `ios-sim-shots` artifact (`offline/` for the second run); the job summary has a table for each.

  | Measured (2026-12-11, 7 runs) | |
  |---|---|
  | queue for `macos-26` | 4 s to 1 min 20 s (the 15-minute waits of 2026-12-07 were `macos-latest`) |
  | simulator boot | 100 to 160 s |
  | WebDriver session | 15 to 60 s, sometimes "host application never became ready": the script retries 3 times |
  | whole job | 10 to 15 min |
  | cost | free (public repo); on a private repo macOS minutes bill at 10× Linux |

  Findings: safaridriver's element click, a W3C touch pointer and a mouse pointer all reach the simulator's Safari as
  a long press (the button's text is selected, no click), so the script taps through each and keeps the first that
  works: today the JS `click()`. That isn't a user gesture, so **audio unlock is a warning, not a failure**: the
  lobby music loads and stays at 0 s. The menu, match start, WebGL and End Move are real Mobile Safari results;
  touch handling and audio still need a real device (Owyn's iPhone, promote checklist step 7, or a device cloud).

  Other options, if the simulator stops being enough:

| Option | What it gives | Effort | Cost |
|---|---|---|---|
| BrowserStack open-source plan (Automate, real iPhones) | real devices, real taps and audio, ProMotion, real GPU | about a day plus the application | free if accepted; secrets don't reach fork PRs |
| Sauce Labs Open Sauce | simulators and some real devices | about a day plus the application | free if accepted; same secret limits |
| Appium XCUITest on the same runner | native taps in the simulator (a real gesture, so audio unlock) | a day; slower boot (WebDriverAgent build) | free |
| Owyn's iPhone (promote checklist step 7) | the real device | none | his time on every promote |

  Setting up a device cloud: apply at browserstack.com/open-source (or saucelabs.com/open-source), add the user name
  and key as repo secrets (`BROWSERSTACK_USERNAME`, `BROWSERSTACK_ACCESS_KEY`), and point `tools/ios-sim-smoke.mjs`'s
  `remote()` at the hub (`hub.browserstack.com`, `bstack:options` with `deviceName: 'iPhone 17 Pro Max'`, `realMobile`).

## Flakes fixed (wiz-war-5lk)

| Symptom | Cause | Fix |
|---|---|---|
| report: no "Screenshot of the game" in WebKit; dialogs (webkit-phone-ui) timing out at 807 s on the report form's attach step; report (Chromium) "the screenshot does not look like the page" (wiz-war-05j, wiz-war-aynb, wiz-war-fhja) | a real product bug, on iPhone Safari too: modern-screenshot's Safari/Firefox fix redraws the page SVG once per embedded image with a growing pause (100 ms + i), over 30 s on a game page, so the 8 s capture deadline fell back to the board's canvases (none in 2D) and the busy page starved the form | `report/capture.ts` serialises the page SVG itself and redraws it until three draws agree (about 1 to 3 s); SVG `<image>`s inside the page (the 2D board), which WebKit often left out, are drawn as HTML `<img>`s; the clone drops WebKit's body margin; `report.mjs` files its report in the shard's engine (WebKit on webkit-phone) and fails on a fallback capture |
| audio (Linux WebKit): "the music isn't playing after looping" (wiz-war-wb9) | GStreamer on the runner sometimes freezes the playhead after a script seek (readyState 4, not paused); the watchdog restarted the track but sought back to the same frozen spot, restart after restart (a real watchdog gap) | a restart lands on the top of the track when the stuck spot is in the last 2 s or after two restarts; the e2e waits for the music to go round and play, watchdog included |
| tutorialPseudo: the wizard "stays covered by guide-skip" at 1280×800 (wiz-war-6yyo) | real: the faded guide (`data-over`) let clicks through its bubble but not its buttons, and a long label sat over the wizard you must click | a button of the faded guide over a lit click lets it through as well (`data-through`) |
| tutorialPhone (WebKit): a tap on Leave released on the board (wiz-war-mbbd) | real: after returning from the rules the guide showed once its slot settled, then jumped to the top when the highlights arrived, from under the finger | the guide stays hidden and untappable until its corner has also held still (at most 3 s) |
| tutorialPhone (WebKit): a tap on Leave released on the board again after the guide had settled (wiz-war-nv6f) | real: the guide could still move after it first showed (its place or corner changing as the board frames the highlights), and a move between press and release took the release with it | a press on the guide holds its place, corner and fade until the release (at most 2 s); the press log also records the guide's moves |
| tutorialPhoneRtl: Malefic Curses `random: boost` never offered (wiz-war-d7zq) | test: `pick()` force-clicked a card-relative point measured once, so after the hand or the bar over it moved the taps (and both retries) pressed End move & cast instead, ending the turn | `pick()` rests the pointer on the card, taps a point with room round it where the card is on top once card and point have held still, and fails at once if the tap lands on anything else |
| a11y `color-contrast` on the tutorial Leave dialog (wiz-war-4g3) | the audit ran while the dialog's `ui-pop-in` animation still had it partly transparent | `a11y.mjs` `audit()` waits for every finite animation and transition to finish before axe runs |
| camera: "Skip did not end the replay" | a fixed 300 ms after the click: under software GL the re-render that ends the replay can wait behind a slow frame | wait (up to 3.5 s, inside the replay's own 5.2 s) for `replaying` to clear |
| cameraReplay (wiz-war-tx7): "first person not at the wizard's eyes" (CI 47793077234), "Skip did not end the replay" / a Skip or Angled click timing out, "replay did not return" under load | the camera was exactly at eye height over the *drawn* figure, which was still walking steps the AI's pushes queued, but the check compared it with the wizard's square (no frozen camera: a lost pointer release would have stopped it mid-ease, off eye height); on a loaded machine frames take seconds, so the replay's own 5.2 s ran out before the Skip click landed (detaching the button mid-click), clicks, screenshots and the slow-motion and banner waits ran past their fixed bounds, and the per-frame-capped camera ease took over a minute | first person checks the camera against the drawn figure (`cam.firstPerson().drawn`) and the figure against the square; the Skip check runs a 10-minute replay (`cam.testReplay(secs)`) so only Skip can end it; every Playwright wait (`setDefaultTimeout`), the slow-motion, banner and glide-home waits scale with `E2E_SLOW`; proven by 10 consecutive local passes under `CI=1 E2E_SLOW=3` on a loaded machine, then taken out of quarantine |
| perf3d: phone texture memory 114 to 168 MB against 140 | measured after the AIs played, on a random layout: the board's contents (board objects, effects, items) change it | measured on the settled board (unchanged for 3 s) on a fixed-seed server; 128.7 MB every run |
| dir-cues 3D: `locator.dispatchEvent: Timeout 30000ms`, then "clicking a cue did not cast" | the card and its fold-into-targeting button re-render or go while a click waits, and the fallback DOM click then waited 30 s for an element that had gone; the cue click was projected while the camera was still gliding to frame the cues | retry each click (real, then DOM, short timeouts) until its effect shows; project the cue once the camera is still, and re-project and retry a missed click |
| counterPrompt: Pass off screen at 844×390 (wiz-war-1u5) | a real layout bug: the respond dialog grew taller than a phone on its side, centred in a fixed overlay that can't scroll | `.overlay > .prompt` is at most the screen's height and scrolls |
| look: menu tab click timeout, docker build failure | one-offs from commits that broke and were fixed on main | — |
| counterPrompt: `net::ERR_UNSAFE_PORT` | `tools/e2e-all.mjs` picked a random port that Chromium refuses (4045) | ports 3659, 4045 and 4190 are skipped |
| Playwright browser install hanging | apt and the full browser download on every cache miss (the key changed with any lockfile change) | headless shell only, keyed on the Playwright version, apt only when needed |
| unit shard `Timeout calling "onTaskUpdate"` | a worker starved by long synchronous tests | already fixed by wiz-war-3cd (yields); kept |
| tutorial "choosing your guide": the hello's caption gone, or "mouth did not move" (wiz-war-9pz, wiz-war-52h) | the read-time fallback ended a voiced hello while its lip sync was still loading on a starved runner (two portraits on software GL), and the test sampled the mouth over round trips | a voiced line ends on its own clock; the picker prefetches the lip sync; the e2e records the hello from before the click |
| a11y `color-contrast` on a Settings tab at phone-rtl | read while the tab's content crossfade was still under way | `audit()` settles again and re-checks contrast once; a real fault fails both times |
| tutorialOffScript / motion: `.card-action` or `.card-inspect` never shows | a hand-card click landing as the hand re-renders drops the selection | click again until the actions or inspect view open |
| tutorial "skip and reduced motion", tutorialPseudoRtl first announcement: 5 s waits | fixed 5 s deadlines on a slow runner | scaled by `E2E_SLOW` |
| counterPrompt: the prompt never opens at any size | the stronger Competitive AI (fe9d800) walks to a treasure instead of moving into line of sight to Zot | `counter-scenario.json` starts the opponent in line of sight (0,2) |

## Local runs: `tools/e2e-all.mjs`

`npm run build && node tools/e2e-all.mjs [suite ...]` starts a server on a random port and runs the same scripts CI
runs, a few at a time (`E2E_PARALLEL`, default 3; `E2E_LOGS=dir` keeps the logs, `E2E_VERBOSE=1` prints every
suite's output). With `npm run soak:i18n` the pseudo suites run as the i18n soak.

Suites (`tools/e2e-all.mjs` `SUITES`): `play`, `offlineDrafts`, `hotseat`, `offline`, `playOffline`, `playOfflineShort`, `play3d`, `a11y`, `view`, `viewHint`, `boardDebug`, `menuTour`, `menuTourPhone`, `library`, `look`, `settings`, `motion`, `rules`, `credits`, `loading`, `workshop`, `workshopPhone`, `workshopBlocks`, `workshopBlocksPhone`, `workshopPseudo`, `workshopPseudoRtl`, `workshopPseudoPhone`, `workshopPseudoRtlPhone`, `workshop3d`, `packs`, `packsPhone`, `expansions`, `expansionsPhone`, `houseRules`, `creatures`, `creatures3d`, `creatures3dPhone`, `dice`, `dicePhone`, `diceMulti`, `dice3d`, `dice3dNoGl`, `dice3dSlow`, `creaturesPhone`, `spellbook`, `spellbookPhone`, `audio`, `tutorial`, `tutorialPhone`, `tutorialExpansions`, `tutorialExpansionsPhone`, `tutorialPhoneRtl`, `tutorialPhoneWide`, `tutorialPhoneWideRtl`, `tutorialPhoneShort`, `dialogs`, `layout`, `visual`, `playPhone`, `playPhoneShort`, `tutorialPseudo`, `tutorialPseudoRtl`, `tutorialOffScript`, `tutorialFocus`, `tutorialFocus3d`, `tutorialMc3d`, `tutorialMc3dPhone`, `camera`, `cameraFollow`, `cameraFraming`, `cameraReplay`, `clicks`, `cardActions`, `dirCues`, `destPicker`, `destPicker3d`, `destPickerPhone`, `rotateSector`, `turnClock`, `soloWait`, `catchUp`, `resize`, `counterPrompt`, `pseudo`, `paintAlive`, `perf3d`, `perf3dCreatures`, `cards`, `actionLatency`, `frameTiming`, `telemetry`, `report`, `packModeration`.

Suites that need special servers get their own. To reproduce a CI shard, pass its suites with `E2E_PARALLEL=1`.

Suites in no shard (run locally only): `camera` (the three camera parts in one run), `clicks` (plain click, jitter,
touch tap, click after a pan and after a first-person look all reach the 3D board), `rules`, `cards` (cards fit with
real fonts, snapshots), `paintAlive`, `perf3dCreatures`, `actionLatency`.

Review-only scripts (screenshots for the share, not pass/fail): `focus-shots.mjs`, `table-shots.mjs`,
`perf-shots.mjs`, `rollout-shots.mjs`, `topdown-timing.mjs`, `shot.mjs`. `tools/ci-timings.mjs` and
`tools/ci-watch.sh` summarise and follow CI runs.

## Visual regression

`packages/client/e2e/visual.mjs` (shard `visual`, wiz-war-830.7.5.7) compares the key screens with baselines in
`packages/client/e2e/snapshots/visual/`: the main menu and its sections, two Settings tabs, the rules, credits, a
Library card and board, a 2D match (the board, the Menu, Chronicle and Wizards panels, the report dialog), the 3D match
(desktop only: software GL at phone and tablet sizes takes minutes), the tutorial's first lesson and its Leave dialog,
each at phone (390x844), tablet (820x1180) and desktop (1440x900).

- **Deterministic**: a fixed-seed server (`camera-scenario.json`), reduced motion, `deviceTier=low` (still portraits,
  no particles) except for 3D, CSS animations off, the menu at every size before any match (the join list shows the
  matches in progress), and waits for fonts, images, network idle, the 2D board's top-down renders
  (`window.wizwarTopDownBusy()`, from `topDown.ts`; in the match and the rules' example boards) and the tutor's bubble to stop moving. Masked: the turn clock,
  the version, guest names, the 3D tutor, the 3D board's canvas (its UI is still compared) and the Chronicle's list;
  the report dialog's board screenshot is hidden.
- **Threshold**: images are compared at half size in the browser itself (no image tools); a pixel differs when a
  channel moves by more than 48/255, and a screen fails when more than 2 % of its pixels differ (`MAX_DIFF`).
  Run-to-run noise on one machine is 0 to 0.7 %; a moved panel or a new row is 3 % or more.
- **Storage**: half-size WebP at quality 0.7 in the repo (about 30 KB each, about 1.3 MB in all), so a change and its
  new baselines land in one commit. Fonts render differently on macOS, so the baselines come from CI's Linux runner.
- **Updating**: when a screen changes on purpose (or a new one is added), the shard fails and uploads the new images in
  `e2e-logs-visual` (`visual/*.webp`); `npm run visual:update [-- <run-id>]` (`tools/visual-update.mjs`, default the
  branch's latest failed `ci` run) copies them in. Look at them, then commit. `UPDATE=1 node e2e/visual.mjs` writes
  local baselines for before/after comparisons on one machine (don't commit those).

## No-win servers and `E2E_SCENARIO`

Long 3D checks would break if the AI won or a wizard died halfway. `E2E_SCENARIO` (JSON: `seed`, `scenario`,
`victoryPoints`) makes `MatchManager.start` use a fixed seed and scenario for every match (the tutorial scenario
mechanism, see [tutorial.md](tutorial.md#scenario)). It is read only from the environment and never set in
production.

- **camera**: `victoryPoints: 99` and `minLife: 1` for all four seats, so nobody wins or dies.
- **clicks**, **perf-shots**, **cardActions**: `packages/client/e2e/camera-scenario.json`: seed `cam`, your move
  first, an opponent in sight and spells in hand, so every click has a known result.
- **perf3d**: seed `perf`, so texture memory is measured on the same board every run.
- **counterPrompt** (slow lane, about 10 minutes): `packages/client/e2e/counter-scenario.json`: the opponent goes
  first with Zot! in hand and you hold counters, so its counter-spell prompts are checked at five sizes.

### Timeouts

Each e2e shard times out after 30 minutes and its browser install after 10, so a hung npm, apt or browser download
fails fast instead of holding a runner for hours.
