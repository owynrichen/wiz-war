# Change safety: how a change is proven safe to ship

Last reviewed: 2026-12-16

How we show today that a change is safe, good to promote and won't cause significant regressions, from the commit to
production, and an adversarial review of where that chain can let a bad change through (bead `wiz-war-czh`, epic
"Change safety: close verification gaps"). The pieces are described in detail elsewhere: CI in [ci.md](ci.md),
deploy and promote in [deploy-selfhosted.md](deploy-selfhosted.md), signals in [observability.md](observability.md)
and [../runbooks/alerts.md](../runbooks/alerts.md), stored data in [replay-persistence.md](replay-persistence.md) and
[settings.md](settings.md). This page is the end-to-end view and the gap list.

## The pipeline

```mermaid
flowchart TD
  dev["Agent or Owyn<br/>in a git worktree"] --> local["Local gates<br/>typecheck, lint, format, npm test,<br/>build, check-bundle, e2e-all suites"]
  local --> push["git push origin HEAD:main<br/>no PR, no review, no branch protection"]
  push --> ci["CI main lane<br/>plan, build and budgets, unit shards,<br/>coverage, docker smoke, e2e shards"]
  ci -->|"newer push"| cancel["run cancelled<br/>commit never verified alone"]
  ci -->|"all green"| image["image job<br/>GHCR tags sha, version, main"]
  image --> staging["staging-bump: staging-deploy branch<br/>Argo CD wizwar-staging; staging-e2e job:<br/>smoke + 1-turn AI match, staging/e2e status"]
  ci -->|"red"| rerun["fix forward or<br/>re-run failed jobs"]
  rerun --> ci
  nightly["nightly or full-e2e<br/>slow shards, ai-slow, i18n soak"] -.->|"not a gate for image"| image
  staging --> promote["promote.yml by hand<br/>newest published main image,<br/>staging gate, GHCR check, tag bump commit"]
  tag["v-tag"] --> promote
  promote --> argo["Argo CD auto-sync<br/>Recreate, a few seconds down"]
  argo --> hook["PostSync smoke hook<br/>health and version in cluster"]
  hook --> owyn["Owyn by hand<br/>smoke-deploy.mjs, plays on iPhone"]
  owyn --> prod["Production signals<br/>alerts, SLO burn, synthetic probe,<br/>client errors, problem reports"]
  promote --> watch["watch job, 30 min<br/>public smoke + prod/alerts status<br/>(relay from Alertmanager)"]
  watch -->|"bad"| rollback
  prod -->|"bad"| rollback["rollback.yml<br/>previous release tag, gates skipped,<br/>rollback/&lt;tag&gt; marker"]
  rollback --> argo
```

Concurrency matters here: of the last 91 `ci` push runs on `main` (to 2026-12-07), 37 succeeded, 17 failed and 37
were cancelled by a newer push, and 13 needed a re-run attempt. Most commits are only ever verified together with the
commits that follow them.

## What each gate proves, and what it doesn't

### Local gates (by convention, not enforced)

| Gate | Proves | Doesn't prove |
|---|---|---|
| `npm run typecheck` | the four packages type-check against each other (engine, AI, server, client) | anything about runtime behaviour, JSON data files, or the wire protocol between two different versions |
| `npm run -s lint`, `npm run format:check` | no lint errors, Prettier-clean | warnings are reported, not failed |
| `npm test` (vitest) | engine rules and card tests, fuzz (`packages/engine/test/fuzz.test.ts`), AI, server (persistence, replay, security, telemetry, `docs.test.ts`, `ciPlan.test.ts`, `k8sValidate.test.ts`), client pure modules, `rawStrings.test.ts`, the i18n message soak; coverage ≥ 90 % lines on engine, AI, server | the client's coverage (no gate), the browser, real timing, old stored data (tests build their own fixtures), restore across versions |
| `packages/engine/test/properties.test.ts` (in `npm test`) | random matches (2 to 4 players; base, each expansion, all three, the 9th edition deck; random optional rules) stay valid after every legal action: no throw, cards neither lost nor duplicated, treasures consistent, life in bounds, wizards and objects on the board; the same seed and actions give the same digest and replay equals live play; every view patch rebuilds the next view | rules that are wrong but consistent; only about 60 steps per case in the unit lane, deeper nightly |
| `npm run test:ai-slow` | the AI styles still classify (SC-003); the AI finishes expansion games and avoids its own hexes | only run in the slow lane: a regression lands first and shows up nightly |
| `npm run build`, `tools/check-bundle.mjs` | the client builds and each chunk is under its gzipped budget | the 2D first screen is at 149.5 of 152 KB (the expansion schools load on demand), the Workshop 11.5 of 12, the sandbox worker 82.8 of 85: a feature can be forced into trimming at the worst time. Budgets over 90% warn, and promote shows the size trend ([ci.md](ci.md#bundle-headroom)) |
| `tools/check-models.mjs`, `tools/check-audio.mjs`, `npm run art:check` | model, audio budgets and the art manifest are consistent | that the files a manifest lists were not deleted by an import that also rewrote the manifest |
| `tools/e2e-all.mjs`, `npm run soak:i18n` | the Playwright suites (Chromium, headless, software WebGL) | WebKit, real GPUs, 120 Hz displays, touch on a real phone, network latency |
| `npm run k8s:validate` | every Kustomize target renders and passes kubeconform | the policy actually allows the traffic the app needs, Cloudflare and Traefik behaviour |

Nothing checks that an agent ran the local gates before pushing; CI is the only enforced gate, and it runs after the
push has already landed on `main`.

### CI (`.github/workflows/ci.yml`)

| Job / lane | Proves | Doesn't prove |
|---|---|---|
| `plan` (`tools/ci-plan.mjs`, `tools/repo-hygiene.mjs`) | picks the lane; docs-only pushes skip e2e and docker; no tracked `node_modules` or out-of-repo symlinks (Argo CD refuses them) | a misclassified path (a `.md` file read at runtime, such as a rules text) skips e2e |
| `build`, `test`, `coverage` | as the local gates, on a clean checkout; `npm audit` summary (critical runtime advisories fail, [ci.md](ci.md#npm-audit)) | client coverage, migration of old data |
| `docker` | the image builds, refuses `E2E_SCENARIO` in production, serves `/api/health`, `/api/version` for server and client, an asset, the SPA, `/data` writable | that every runtime directory is in the image (only one asset path is probed: `assets/rules` was missed, `19d9dcd`), or how the image behaves under the k8s security context and NetworkPolicy |
| `e2e` PR shards (`2d-game`, `2d-a11y`, `2d-tutorial`, `2d-phone`, `2d-phone-rtl`, `2d-phone-sizes`, `2d-cues`, `3d-game`, `3d-creatures`, `visual`, `webkit-phone`, `webkit-phone-ui`, `webkit-phone-layout`) | the main flows in Chromium at desktop and phone sizes, catch-up, turn clock; the phone suites in WebKit as an iPhone, and the scene clock at 30/60/120 Hz | real iOS Safari and devices (ProMotion, GPU), Safari's own audio and keyboard behaviour |
| `e2e` main shards (camera, `perf3d`, tutorial sync and focus) | camera framing, follow, replay, 3D perf budgets on software GL | real-GPU performance, ProMotion 120 Hz |
| `mutation.yml` (own workflow, nightly and manual runs only) | Stryker mutates the engine's key modules (rules, rng, hooks, board, hexes, creatures, the Grimoire) and fails when a module's score drops under `tools/mutation-floors.json` ([mutation testing](#mutation-testing)) | the rest of the engine (cards, engine.ts) and the AI; **never blocks a promote**: promote only prints its last result as a warning |
| slow lane (nightly, `full-e2e`): `counter-prompt`, `i18n-soak`, `ai-slow` | counter prompts at five sizes, pseudo and RTL soak, AI styles | **not a gate for the image**: a nightly failure doesn't block a promote |
| `k8s` (only when `deploy/k8s` changes) | manifests valid | runtime effect of a policy change |
| `image` (main push, all jobs green) | only images from a green main push are published, with SBOM and provenance attestations | Trivy scans the image and SBOM in the `docker` job (fixable CRITICAL fails, wiz-war-czh.14) |
| Local only | `clicks`, `rules`, `cards`, `paintAlive`, real-GPU `perf3d`, `tools/load-test.ts` | they run when someone remembers |

### Promote (`.github/workflows/promote.yml`, Argo CD)

| Step | Proves | Doesn't prove |
|---|---|---|
| Resolve tag | the newest image a successful main push run published (or the explicit tag, or main HEAD with `wait`) | that it is the commit Owyn meant: a newer HEAD whose run was cancelled, red or a `workflow_dispatch` (which never publishes, `wiz-war-mx7`) is silently skipped for an older image |
| Nightly gate (`wiz-war-czh.11`) | the newest completed nightly at or before the chosen commit is green; red refuses (`ignore_nightly` overrides) unless only `Publish ...` steps failed, none only warns | that the nightly ran on exactly this commit |
| GHCR existence check | the tag exists | that the nightly slow lane passed for that commit |
| Tag bump commit | the deploy is a git commit (audit, revert) | anything about the running system |
| Argo CD sync (auto, prune, self-heal) | the manifests apply; probes pass on `/api/health` | that matches restore identically (covered by the restore fixtures in CI and the `WizwarMatchRestoreFailed` alert after the restart) |
| PostSync `wizwar-smoke` hook (and staging's gate init container) | in-cluster: health and version match the image, cache and security headers, a 1v1 turn against the AI over a deflated WebSocket, and the pod's dependencies (`/api/health?deep=1`: data dir writable, OTel collector and GitHub reachable) (`wiz-war-czh.3`) | the public path (Cloudflare, cloudflared, Traefik), WebKit, more than one turn |
| `scripts/smoke-deploy.mjs` (CI `staging-e2e`, by hand) | the same checks through the public hostname (the dependency check needs `SMOKE_METRICS_TOKEN`); X-Robots-Tag only on staging | WebKit, more than one turn |

### Post-deploy smoke test

`scripts/smoke-deploy.mjs <base> [tag] [--staging] [--shallow]` (`wiz-war-czh.3`) is run by the prod PostSync hook
(`deploy/k8s/overlays/prod/smoke-hook.yaml`), staging's gate init container (`--staging`) and CI's `staging-e2e`
job (`promote.yml`'s watch and `rollback.yml` only wait for the version, with `--shallow`, so the per-minute watch
plays no matches). Any failure exits 1: the hook Job fails, so Argo CD marks the sync failed. It checks:

- `/api/health`, and `/api/version` (server and client) equal to the image tag (`SMOKE_TRIES` × 5 s to go live);
- `/` is `no-cache` and has a CSP; a hashed `/static/` file and `/assets/models/die.glb?v=` are `immutable`;
  `X-Robots-Tag: noindex` on staging (`--staging`, or "staging" in the hostname) and absent on prod;
- over `/ws`: `permessage-deflate` negotiated, a new guest creates a 2-seat match with a casual AI, starts it, plays
  until the AI has the turn (end move, draw, pass), sees the AI act, and leaves (a concede);
- with `SMOKE_METRICS_TOKEN` (the hooks read `PROMETHEUS_METRICS_TOKEN` from `wizwar-secrets`):
  `GET /api/health?deep=1` reports the data dir writable, the OTel collector accepting an empty OTLP export, and
  GitHub's `/rate_limit` answering (with the issues token when issues are on: no quota used). Only booleans and
  statuses come back, never URLs or tokens; without the token (or through the proxy without it) it is the plain
  health answer, and results are cached 30 s so it can't be used to make the pod hammer GitHub.

**No real data:** the match is created with `settings.smoke: true`. The server never writes it to the store, lists
it in the lobby or `/api/matches`, or records it in gameplay analytics; its events carry `wizwar.match.smoke`; when
it ends (leave, or the 5 s forfeit if the socket drops) the match and its guest are purged from memory and
`guests.json`. A server older than this (no `smokeMatches` in `/api/version`) is not played against, so a rollback
or an old staging stays clean. One guest, one match and about ten messages per run stay far inside the abuse limits.
The hooks fall back to the old health and version check on an image without the deep script (a rollback).

### Production signals

| Signal | Catches | Misses |
|---|---|---|
| PrometheusRules (`deploy/k8s/observability/alerting/prometheusrules.yaml`): down, not ready, 5xx, server errors, event-loop lag and stall, AI slow or saturated, disconnect spike, PVC filling, restarts, certs, Argo out of sync or degraded, Longhorn, client error spike, problem report, match restore failed or quarantined, backup stale or failed | server-side breakage within minutes, pushed to Owyn's phone via ntfy | client-only regressions that throw no error (the iPhone animation speed, `wiz-war-klv`); a backup that is not running while the CronJob is suspended |
| SLOs and multi-window burn rates (availability 99.5 %, action latency, AI latency) | sustained degradation | low traffic means the minimum event counts often aren't met right after a deploy, when risk is highest; nothing ties a burn to the promote that caused it |
| Synthetic probe (every 5 minutes, `synthetic-probe.mjs`) | DNS, Cloudflare, tunnel, Traefik, health, version, cache and security headers, WebSocket upgrade with deflate, deep health (data dir, collector, GitHub); hourly, a turn against the AI in a purged smoke match (wiz-war-pvrf) | gameplay beyond one turn |
| Client error telemetry, freeze detection, problem reports into GitHub issues | thrown errors, long frames, freezes, anything a player bothers to report | silent wrong behaviour; arrives after players have it |

### Data safety

| Data | Protection | Gap |
|---|---|---|
| Player settings (`packages/client/src/settings.ts`, versioned, v0 keys migrated) | `settings.test.ts` migrates old keys; unknown values fall back to defaults | no test loads a settings blob saved by each released version |
| Guests and matches (`packages/server/src/store.ts`, `StoredMatch.version: 2` with `appVersion` and `rulesVersion`, v1 migrated on read, atomic writes) | `persistence.test.ts` (restart restores identical state, skips unrestorable records, corrupt guests file); `restoreCompat.test.ts` (fixtures from today's formats restore to the same state digest); `goldenFixtures.test.ts` ([golden fixtures](#golden-fixtures): anonymised production and staging matches and guests files from released versions); records from a newer version are quarantined on rollback; failed restores alert | matches are still rebuilt through the **current** engine: a rule change that alters old logs is caught by the fixtures only if it touches what they exercise |
| Replays (`replay.test.ts`, `restoreCompat.test.ts`) | a finished match rebuilds its final state, divergence is reported; fixture replays (one with a custom card pack, two with Malefic Curses) replay to a pinned digest | [golden fixtures](#golden-fixtures) keep anonymised replays from released versions since 0.1.0-514; older ones were not kept |
| Backups (restic CronJob to the NAS) | designed and tested once before cutover | **suspended** in the prod overlay until the NAS share exists (`wiz-war-s4v.22`); there is no backup today. `WizwarBackupStale` (no successful backup in 36 h) fires only while the CronJob is not suspended, `WizwarBackupFailed` on any failed backup Job newer than the last success |
| Longhorn (2 replicas) | node loss | deletion, corruption, a bad migration |

#### Golden fixtures

`packages/server/test/fixtures/golden/` holds stored matches, replays and guests files produced by released versions,
grouped by release (`<version>/`, or `build-<version>/` for a staging build that was never promoted), listed in
`index.json` with the release tag that produced each one (`inferred` from the date for records older than
`appVersion`) and the state digest, action count and winner today's engine restores and replays them to.
`goldenFixtures.test.ts` checks every one on every PR.

- **Sampled** by `npx tsx tools/golden-sample.ts --env production|staging [--max 4]`: read-only (`kubectl exec
  deploy/wizwar -- cat`) from the pod's `DATA_DIR`, one match per build, newest first, plus the last few guests.
  Guest ids become `g-golden-<n>`, typed names `Wizard <n>`, tokens placeholders, the match name `golden match`;
  replays go through the problem-report anonymiser (`anonymiseReplay`). Analytics, reports and packs are never read,
  and stored matches hold no chat or addresses. With no match in flight, one finished sample is also saved cut in
  half as a `playing` record (`truncated`).
- **Synthesised** nightly by the `golden-synth` CI job (`tools/golden-synth.ts`): for each new `release/*` tag it runs
  `ghcr.io/owynrichen/wiz-war:<version>` with `tools/golden/synth-in-image.mjs`, which plays a seeded match (and a
  custom-pack match on releases with packs, and a Malefic Curses match with the teleport option on releases with
  playable expansions) with that release's own engine. The job fails if today's engine reaches a
  different outcome (actions, winner) than the release did. Publishing the fixtures is a separate, non-failing step: it pushes a `golden/<run>` branch with the deploy key and opens a PR, or leaves a link in the job summary (wiz-war-cnx5)
  (`releaseResult` keeps what the release reported).
- **Expansions** (MC-5.2): `packages/engine/test/golden.test.ts` also pins seeded Malefic Curses games (each school,
  all three, a mix with the teleport option on and off, Custom Spellbook with Black Cantrip). `restoreCompat.test.ts`
  restores `match-mc-midgame.json` (stopped with a live hex, Prismatic Mist, a Boneyard, a Skull Servant and random
  and flash energy in hand, checked on restore) and `match-mc-spellbook.json` (a drafted Custom Spellbook match), and
  replays `replay-mc-midgame.json` and `replay-mc-teleport.json`, with the expansion code loaded eagerly as on the
  server. `packages/client/test/expansionRestore.test.ts` replays the same records from the engine core with the
  expansion code loaded on demand, as the client does. Regenerate with
  `npx tsx packages/server/test/fixtures/stored/generate-expansions.ts` (only on purpose).
- **Drift**: a failing golden test means a change alters games saved by that release. Fix it, or make it on purpose:
  bump `RULES_VERSION`, re-run the tool to re-baseline, and say why in the PR.
- **Client settings** (wiz-war-czh.28): `packages/client/test/fixtures/settings/` holds the `localStorage` a released
  client saved (v0 legacy keys, v1, and v2/v3 from release tags), made by `npx tsx tools/settings-samples.ts <ref>
  <name>` from that ref's own `settings.ts`. `settingsGolden.test.ts` loads each with today's client (values kept,
  migrations applied, saved back at the current version) and fails if any `SETTINGS_VERSION` lacks a sample, so a
  version bump must add one. They are not in the nightly `golden-synth` job: settings are pure client code, read
  from git, so no release image is needed.

## Property tests and mutation testing

### Property tests

`packages/engine/test/properties.test.ts` uses [fast-check](https://fast-check.dev). A case is a match config (seed, 2 to
4 players, a school set from the base game, Malefic Curses, Bestial Forces, the Classic Grimoire, all three, or the 9th
edition deck with the Grimoire, and any mix of the optional rules) and a list of picks; each pick chooses one of
`listActions` for whoever must act. After every step the test checks the invariants (`checkInvariants`): the action did
not throw, no card is in two piles and none is unknown (and none is lost when nothing is on the stack), treasures are
either on a square or carried by exactly their carrier, life is at most 20 and positive for the living, wizards and
objects stand on real squares, and two stone blocks never share a square. Other properties: the same seed and actions
give the same digest and `replayMatch` equals live play; `applyViewPatch(prev, diffView(prev, next))` equals the next
view for every viewer and never modifies `prev`; `copyState` is independent of its source; a base match holds no
expansion card.

The seed is fixed (`PROP_SEED`, default 20261215) and the budget small (12 runs of up to 60 steps, about 5 seconds), so
the unit lane stays quick and reproducible; a failure prints the shrunk case. A bigger search is
`PROP_RUNS=150 PROP_STEPS=500 PROP_SEED=<n> npx vitest run packages/engine/test/properties.test.ts` (about 40 seconds).
The `mutation` workflow runs it first with that budget and the run number as the seed, so each night searches new cases.
First runs found no engine bug. Add a regression test and follow the [`RULES_VERSION` policy](#process) when one does.

### Mutation testing

StrykerJS (`stryker.config.json`, vitest runner, `vitest.stryker.config.ts` runs the engine's example tests only, not the
fuzz, golden or property files) changes the code (flips a condition, drops a statement, blanks a string) and checks that
some test fails. A mutant no test catches shows an assertion that would not notice that rule going wrong.

Scope, in five sets that `mutation.yml` runs as parallel jobs ([ci.md](ci.md#mutation-workflow)):

| Set | Modules | Mutants | About |
|---|---|---|---|
| `core` | `rules.ts` by line range (`checkStep` and `moveOne`, `damageWizard`, `healWizard` to `killWizard`), `rng.ts`, `hooks.ts`, `moves.ts`, `modifiers.ts`, `statuses.ts`, `viewPatch.ts` | about 1,000 | 91.1 % | 91.1 % | 30 minutes |
| `board` | `board.ts` by line range (edge keys, `onBoard`, portals and seams, `step`, `neighbors`), `hexes.ts` | about 400 | 95.3 % | 95.3 % | 45 minutes |
| `creatures` | `creatures.ts` | about 1,500 | **84.9 %** | **85.6 %** | 81 % |
| `schools` | `cards/mythology.ts`, `cards/draconic.ts`, `cards/totem.ts` (the Bestial Forces creatures' printed attacks and the school spells) | about 2,200 | **79.0 %** | 75 % |
| `grimoire` | `cards/grimoire.ts` (Swap Sectors, Trade Lairs, Abolish and Renew Portals, Drag, Wall of Water, Shrink, ...) | about 1,800 | **81.4 %** | **83.0 %** | 79 % |

Line ranges keep `rules.ts` and `board.ts` to a size CI can run (the line-of-sight code is hit by nearly every test, so
mutating it would take hours): move the ranges in `mutation.yml` and `stryker.config.json` when those functions move.
Locally a run on the Mac is hot (the first, 770 mutants, took 90 minutes): dispatch the workflow instead
(`gh workflow run mutation.yml --ref <branch>`, then `gh run download <id> -n mutation-report-<set>`) or run one small
module, `npx stryker run --mutate packages/engine/src/rng.ts --concurrency 2`.

Score is killed or timed out over valid mutants (no-coverage mutants count against it). The first run (wiz-war-czh.19,
2026-12-16) and the runs after each later round of tests (wiz-war-czh.19.1 to .3; a blank is a module not yet in scope or not re-run):

| Module | First run | After czh.19 | After czh.19.1 | After czh.19.2 | After czh.19.3 | After czh.19.4 | Floor (`tools/mutation-floors.json`) |
|---|---|---|---|---|---|---|---|
| `rules.ts` (ranges above) | 44.2 % | 57.0 % | 91.1 % | 91.1 % | 91.1 % | 87 % |
| `rng.ts` | 78.8 % | 90.0 % | 98.6 % | 98.6 % | 98.6 % | 98.6 % | 94 % |
| `moves.ts` | 60.9 % | 84.8 % | 84.8 % | 84.8 % | 84.8 % | 84.8 % | 80 % |
| `hooks.ts` | 0 % | 73.7 % | 73.7 % | 73.7 % | 73.7 % | 73.7 % | 68 % |
| `modifiers.ts` | | | 66.7 % | 66.7 % | 66.7 % | 66.7 % | 62 % |
| `statuses.ts` | | | 94.4 % | 94.4 % | 94.4 % | 94.4 % | 90 % |
| `viewPatch.ts` | 0 % (no engine test reached it) | | 94.7 % | 94.7 % | 94.7 % | 94.7 % | 90 % |
| `board.ts` (ranges) | | | 87.2 % | 95.3 % | 95.3 % | 91 % |
| `hexes.ts` | | | 83.6 % | 91.5 % | 91.5 % | 91.5 % | 87 % |
| `creatures.ts` | 42.5 % | | 69.7 % | 82.1 % | **84.9 %** | 80 % |
| `cards/grimoire.ts` | 49.8 % | | 63.6 % | 73.5 % | **81.4 %** | 77 % |
| `cards/mythology.ts` | 44.5 % | | | | **68.6 %** | 64 % |
| `cards/draconic.ts` | 44.8 % | | | | **54.8 %** | **65.6 %** | 61 % |
| `cards/totem.ts` | 52.1 % | | | | **77.6 %** | 77.6 % | 73 % |

Tests added: `mutants-rng-moves`, `mutants-rules`, `mutants-damage` (modifiers, Featherweight, Pain Link, stones, Fire
Cloak, lifesteal, killing), `mutants-movement` (forms, doors, big-man pushes, expansion hooks), `mutants-board-patch`
(edge keys, `step` and seams, the exact patch ops), `mutants-grimoire-board` and `mutants-grimoire-cards` (the seam,
sector and lair cards, Power Run, Drag, Wall of Water, Remove Lock, Shrink), `mutants-creatures` (damage, summoning,
steps, activation, errors, labels, `act` and `legal` by message object) and `mutants-hexes`; `mutants-grimoire-cards2` and
`-cards3` (Reflection, Heal, Dagger, Teleport Foe, Wall of Shadow, Ugly, Swap Sectors bookkeeping, Trade Lairs, Renew
Portals, Drag, Shadowstone, Power Run) and `mutants-schools` to `-schools4` and `mutants-edges` (Winged Strike, Magic Resistance, Phoenix Flames, Siren Song,
Wrath of Quetzalcoatl, Zeus' Fury, `creatureEnter`, Wall of Shadow as a counter, the Dagger; the Grendel, Genie, Boggart,
Minotaur and Drake attacks, the Draconic, Totem and Mythology spells and items). Log events are asserted by their message key and params, never
their English. Equivalent mutants are ignored in the source with `// Stryker disable next-line ...: why`
(three in `rules.ts`, two in `rng.ts`); the others stay in the count, so each floor sits about four points under its
score. What still survives (`wiz-war-czh.19.5` tracks it): Draconic's Raking Talons, Tail Slap and the Drake counter, Magic
Resistance's less common branches, Mythology's `hook@457` area (Mercy of Quetzalcoatl) and Thor's Hammer, the Totem
serpent and Feral Strike owner rules, and a few `creatureEnter` and Teleport Foe guards. Interning-cache
mutants in `board.ts` are ignored in the source as equivalent.

### Sectors: Rotate Sector and Swap Sectors stay consistent

`packages/engine/test/sectorProperties.test.ts` applies random sequences of Rotate Sector and Swap Sectors (2 to 4
players, with items on the board) and checks after every step that: every edge is filed under its own key and has at
least one side on the board; every square's `sector` matches the sector placements; wizards, objects, treasures and
homes still stand on squares, homes are distinct; each player's doors still touch the sector their home is in; closed
seams name seams that exist; and at the end the walls, doors and edge keys are neither lost nor gained. It also
checks that four quarter turns, a turn and its complement, and two identical swaps return the board exactly. It found no
bug (and the `mutants-grimoire-cards3` marker test checks that each interior edge of both swapped sectors lands on the
matching key with its cracks).

### Coverage by engine area (end of the czh.19 series)

| Area | Mutated by | State |
|---|---|---|
| Damage, healing, killing, movement (`rules.ts` ranges) | `core` | 91 %: strong. Unmutated rest of `rules.ts` (LOS helpers, effects, create/end, objects) leans on the example tests |
| RNG, dice, shuffle, hooks, view patches | `core` | 74 to 99 %; `hooks.ts` is mostly registries |
| Board geometry (`board.ts` ranges), hexes | `board` | 95 %, 92 %; line of sight is held by the brute-force property tests, not mutants |
| Creature core (`creatures.ts`) | `creatures` | 86 %: strong |
| Grimoire cards | `grimoire` | 83 % |
| Bestial Forces and Mythology, Totem, Draconic schools | `schools` | 79 %, 78 %, 66 %: Draconic is the weakest |
| Not mutated | | `engine.ts` (1,300 lines: the action loop, frames, counters, casting, hand and turn handling), `cards/attacks.ts`, `neutral.ts`, `counters.ts`, `items.ts`, `movement.ts`, `hexcraft.ts`, `chaos.ts`, `necromancy.ts`, `legal.ts`, `targeting.ts`, `state.ts`, `setup.ts`, the card creator (`custom/*`), `tutorial.ts`, and the AI, server and host packages |

### Line of sight is checked, not mutated

`hasLos` and its helpers are hit by nearly every test, so a mutation run over them would take hours. They are pinned by
properties instead: `packages/engine/test/losProperties.test.ts` compares `hasLos` with an independent brute-force
reference (exact doubled-integer geometry: a wall, closed door or Wall of Fire crossed in its interior blocks, a vertex
with a wall on it is a column) on random boards of walls, doors (held and not) and fire; and checks that sight is
symmetric (with the wrap and portals open too), that closing an edge never gains sight and opening one never loses it,
and that neighbours see each other exactly when the edge between them does not block. Breaking the column or crossing
test in `board.ts` fails it. The `mutation` workflow's `core` job runs it first with a bigger budget (`PROP_RUNS=150`).
The nightly's bigger property budget has already paid for itself twice: it found that the LOS properties had left the
3-player portals open and that the invariant "a carried treasure is on a wizard" forgets the Boggart. Both were test
gaps, not engine bugs.

The `mutation` workflow fails when a module drops under its floor, and that is only a warning in promote's summary (the
workflow is separate from `ci.yml`, so promote's nightly gate never sees it, and its runs never delay the nightly).
Raise a floor in the same change that adds tests. No engine bug was found by the properties or by either mutation round
(no `RULES_VERSION` change); a mutant that survives because the code is wrong is a P1 bug, fixed with a regression
test.

## Process

- Agents work in parallel git worktrees and push straight to `main` (`git push origin HEAD:main`); `main` has no
  branch protection, required checks or reviews. The local gates are a convention; CI judges a commit after it is on
  `main`, and a red `main` blocks every other agent's image until someone fixes it.
- Work is tracked in beads; closing a bead requires no evidence (a CI run, a screenshot).
- Owyn approves art and audio by hand (the art manifest's review states, `npm run art:check`); the voice and model
  imports are copied in by scripts from the art share.
- Secret scanning and push protection are on (GitHub, public repo); Dependabot security updates are off and there is
  no dependency update policy.

## Promote checklist (today)

Before running promote:

1. The `ci` push run for the commit you want is green and its `publish image (GHCR)` job succeeded (not a
   `workflow_dispatch` run: those never publish). If it was cancelled by a newer push, promote the newer one.
2. The latest nightly (slow lane) is green, or you know why not (promote refuses a red one unless `ignore_nightly`).
3. If the change touches the store format, engine rules for in-flight matches, or settings: take a backup first
   (once backups are enabled) and decide whether a rollback is safe.
4. Run promote (Actions → promote; empty tag, or `wait: true` for HEAD) and read the job summary: it names the tag,
   only when the failure is staging's own, said in the run).

After Argo CD syncs:

6. `argocd app get wizwar-prod` shows Synced, Healthy, and the `wizwar-smoke` hook succeeded.
7. `node scripts/smoke-deploy.mjs https://wizwar.owynrichen.com` passes through the public path.
8. Owyn by hand: open the game on his iPhone (the main real device) and on desktop; start a match against the AI;
   play a turn in 3D; check animation speed, audio after a tap, the tutorial's first lesson; check the Grafana
   *Wiz-War SLOs* dashboard and that no ntfy alert fired in the next 30 minutes.
9. Check the server log line `N match(es) restored` matches the number of matches in progress before the deploy.

## Rollback (today)

From [../runbooks/rollback.md](../runbooks/rollback.md):

1. **Manual:** Actions → rollback (`rollback.yml`) with a reason. It targets the previous release by default (the
   newest earlier prod tag with a `release/*` tag), or a given tag that has one, and skips the staging and nightly
   gates. It pushes a `rollback/<bad tag>` marker, commits the bump with the deploy key and waits for the public site
   to serve the target; the job summary records the time to healthy.
2. **Automatic (wiz-war-czh.4):** promote's watch job checks prod for 30 minutes after the bump: a public smoke test
   every minute (3 failures in a row), plus a `prod/alerts` failure status. The in-cluster rollback relay posts that
   status when a fast SLO burn, 5xx, client error spike, down or synthetic alert fires. A bad result calls
   `rollback.yml` with the tag that was live before. At most one automatic rollback per release, and none when the previous
   release is unknown. The relay's token can only write commit statuses.
3. **Drill:** `rollback.yml` with `drill: true` deploys a known image to staging and rolls back, timing both, each
   quarter.
4. Emergency without git or CI: disable auto-sync, `argocd app rollback wizwar-prod <id>`, revert in git afterwards.

Limits: the automatic path only watches the first 30 minutes and only for the listed alerts (until the relay's token is set, only the smoke test); matches saved by a newer version (store format or
`RULES_VERSION`) are quarantined, not replayed by the old engine (`WizwarMatchQuarantined`); with backups suspended there is nothing to restore if
the new version damaged `/data`.

## Adversarial review: how a bad change gets through

Likelihood and impact are rated High, Medium or Low for this project as it runs today (one maintainer, many agents,
a small player base, Owyn mostly on an iPhone).

| # | Gap | How it slips through (history) | Likelihood | Impact | Bead |
|---|---|---|---|---|---|
| G1 | No WebKit/iOS in CI | all e2e runs in Chromium; the iPhone animation-speed bug (`wiz-war-klv`, GitHub #50) and the iPhone audio/watchdog bug (`wiz-war-dom`) shipped after green CI; `report` e2e assumed WebKit locally (`wiz-war-4ma`). **Mitigated** (czh.1): the `webkit-phone` shards run the phone suites in WebKit as an iPhone on every PR, with a 30/60/120 Hz frame-timing check that caught the klv fix's stopped clock; `webkit-macos` nightly, off until macOS runners queue reliably ([ci.md](ci.md#webkit-and-ios)). Mobile Safari itself runs in the iOS Simulator (`ios-sim`, nightly behind `IOS_SIM_SMOKE`, optional before promote): load, menu, match start, WebGL, End Move. Left: real taps and audio unlock (WebDriver input isn't a user gesture in the simulator; a real device or Appium) and WebKit's report capture (`wiz-war-05j`) | High | Medium | `wiz-war-czh.1` (done), `wiz-war-czh.23` (done) |
| G2 | No staging or canary; prod is the first real k8s run (**built**: `wizwar-staging` and the promote gate, [deploy-selfhosted.md](deploy-selfhosted.md#staging); still no canary) | the NetworkPolicy blocked GitHub egress for problem reports (`42301c8`), found only in prod; the Cloudflare `no-store` override (`wiz-war-on7`) was invisible to every test | High | Medium | `wiz-war-czh.2` |
| G3 | Post-deploy checks are shallow (health and version only) | the smoke hook passes on a server that can't start a match, play a turn, reach GitHub, or serve cacheable assets | High | Medium | `wiz-war-czh.3`: done, [smoke test](#post-deploy-smoke-test) |
| G4 | No automatic rollback; rollback never drilled | rollback is a manual git revert, decided by Owyn from ntfy; never timed or rehearsed | Medium | High | `wiz-war-czh.4`: done: `rollback.yml`, the post-promote watch with automatic rollback, the alert relay and a quarterly staging drill ([rollback runbook](../runbooks/rollback.md#automatic-rollback)) |
| G5 | Backups suspended (stale and failed alerts added, wiz-war-czh.5) | `wiz-war-s4v.22` open; a deploy that corrupts `/data` is unrecoverable | Medium | High | `wiz-war-s4v.22` (existing), `wiz-war-czh.5` |
| G6 | Stored matches replay through the current engine (versions recorded, restore failures alert, fixtures tested: wiz-war-czh.6) | a rule change silently drops or alters in-flight matches on restart; a rollback replays new-version matches with the old engine | Medium | High | `wiz-war-czh.6` |
| G7 | Golden replays and saved data from released versions ([golden fixtures](#golden-fixtures)) | a rule change alters games saved by a release; caught only for what the samples exercise | Low | Medium | `wiz-war-czh.7`, `wiz-war-czh.28` (client settings samples): done |
| G8 | Direct pushes to `main`, no required checks | local gates are optional; a red `main` blocks every agent's image; parallel agents' commits are verified together, so a failure is blamed on the wrong commit | High | Medium | `wiz-war-czh.8`: done: PR flow, `ci-ok` required, ruleset on since 2026-12-07 (admin and the promote deploy key bypass; [ci.md](ci.md#landing-changes)) |
| G9 | Concurrent pushes cancel CI | 37 of 91 main push runs cancelled; the dispatch re-runs published nothing (`wiz-war-mx7`); promote can pick an older image than you think | High | Low | `wiz-war-mx7` (existing), `wiz-war-czh.9`; main runs no longer cancel each other (`wiz-war-czh.8`, [ci.md](ci.md#landing-changes)); promote lists commits since live without their own green run (`wiz-war-czh.9`, done) |
| G10 | Flaky tests normalise re-runs | 13 of 91 main push runs needed a re-run; the flake table in [ci.md](ci.md#flakes-fixed-wiz-war-5lk) keeps growing; a real failure looks like a flake | High | Medium | `wiz-war-czh.10`: done, [quarantine](ci.md#quarantine) with a bead and expiry per entry, `npm run ci:reruns` |
| G11 | Slow lane isn't a gate | `counter-prompt`, i18n soak and `ai-slow` only run nightly; promote doesn't look at the nightly result | Medium | Medium | `wiz-war-czh.11`: done, promote refuses a red nightly at or before the commit |
| G12 | Image completeness is probed by one asset path | the Dockerfile missed `assets/rules` (`19d9dcd`); CI's docker smoke only fetched one card illustration | Medium | Medium | `wiz-war-czh.12`: done, `tools/check-image-assets.mjs` fetches one file per asset directory from the container |
| G13 | Asset imports can delete files with their manifest | the TTS import deleted 140 voice files; manifest-based checks agree with a manifest rewritten by the same import | Medium | Medium | `wiz-war-czh.13`: done, `--allow-delete` guard and CI asset guard ([asset-pipeline.md](asset-pipeline.md#import-safety)) |
| G14 | No image vulnerability scan, no dependency update policy | SBOMs are attached but unread; Dependabot security updates are off; the docs claimed scanning | Medium | Medium | `wiz-war-czh.14`: done, Trivy scan, SARIF, security updates on ([ci.md](ci.md#image-scan)); `wiz-war-czh.15`: done, grouped weekly Dependabot updates ([ci.md](ci.md#dependency-updates)) |
| G15 | WebSocket protocol has no contract or version check | a client cached before a deploy talks to a new server (the reload banner only prompts); message shape changes are only caught if both sides are typechecked together | Medium | Medium | `wiz-war-czh.16`: done, one schema in `engine/src/protocol.ts`, golden fixtures and contract tests, `protocol` in `auth` with a reload dialog ([components.md](components.md#websocket-protocol)) |
| G16 | Bundle budgets near their limits | 2D first screen 149.5/152 KB, Workshop 13.5/14 (raised for spec 016), sandbox worker 82.8/85 KB (expansions load on demand: wiz-war-pjh.5): the next feature fails the build, and the fix is rushed | High | Low | `wiz-war-czh.17`: 90% warning and trend done; headroom itself is open |
| G17 | No visual regression | the redesign changes every screen; screenshots are review-only | Medium | Medium | `wiz-war-830.7.5.7` (in progress) |
| G18 | No load or soak before promote | `npm run load-test:staging` (15 min hold, AI matches across the base game and both expansions plus human pairs) runs from promote on risky changes (`load_test`, [deploy-selfhosted.md](deploy-selfhosted.md#load-testing)) and fails on errors, restarts, an actions count under 80% of the baseline, or a server-side regression (action/message p95, event loop, AI decision, RSS, CPU) against `docs/perf/load-baseline.json`; the runner's round trip is informational (wiz-war-zeqe) | Low | Medium | `wiz-war-czh.18`: done |
| G19 | Engine correctness rests on example tests and fuzz, no mutation or property checks. **Mitigated** (czh.19): fast-check [properties](#property-tests) in the unit lane and a nightly [mutation score](#mutation-testing) with floors | coverage ≥ 90 % proves lines ran, not that assertions would catch a wrong rule; the mutation run covers only the key modules and the scores are 63 to 99 % per module and only the listed modules are mutated | Medium | Medium | `wiz-war-czh.19` (done) |
| G20 | Docs drift | deploy-selfhosted.md said "Image scanned in CI" and that stored matches carry the engine version: both false (corrected in this review); `tools/docs-drift.mjs` (the `plan` job) now checks CI jobs, shards, suites, bundle, model and audio budgets, alerts, secrets, promote inputs and server env vars against the code ([ci.md](ci.md#docs-drift)); its first run found stale shard, suite, bundle budget, alert and secrets claims (fixed) | Low | Low | `wiz-war-czh.20` (closed) |
| G21 | Secrets | push protection and secret scanning on; SOPS for cluster secrets; the ntfy topic URL is the only access control for alerts; inventory, rotation steps and a monthly expiry check in [secrets.md](secrets.md) | Low | High | `wiz-war-czh.21` (closed) |
| G22 | No promote readiness summary | Owyn reconstructs readiness by hand from several runs (main, nightly, migrations, open P0/P1 bugs) | High | Low | `wiz-war-czh.22`: done, promote's readiness summary (migration risk and open bugs still by hand) |
| G23 | Server state across restarts | catch-up for missed moves had to be added after the fact (`wiz-war-19o`); each deploy restarts the only replica, so any restore bug hits every live match | Medium | Medium | `wiz-war-czh.6` |

### Evaluated and not filed

- **Coverage gate on the client:** the client's risk is in rendering and timing, which unit coverage measures badly;
  WebKit e2e (G1) and visual regression (G17) cover it better.
- **A full staging cluster:** one namespace on the same cluster (G2) gives most of the value for this size of project.

## Related

- [ci.md](ci.md): lanes, shards, flakes.
- [deploy-selfhosted.md](deploy-selfhosted.md#cicd): promote, Argo CD, smoke hook, backups.
- [../runbooks/rollback.md](../runbooks/rollback.md), [../runbooks/backup-restore.md](../runbooks/backup-restore.md),
  [../runbooks/alerts.md](../runbooks/alerts.md).
