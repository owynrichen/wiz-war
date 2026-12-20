# Plan 021: Adversarial hardening

See `spec.md` for rules of engagement, finding classes, severity and exit criteria.

## How to run cheaply

The Mac runs hot. Defaults for every workstream:

- Long or heavy runs go to CI: add a `workflow_dispatch` job (or a matrix job in a new `adversarial.yml`, nightly plus
  manual) with `seed`, `runs` and `minutes` inputs, uploading a findings artifact. CI runners have 2 CPUs; shard
  across runners, not workers.
- Locally, run only short targeted work (a single seed repro, under 10 minutes, one local server).
- Every harness is seeded and prints the seed; a failing case is shrunk and saved as a fixture under the package's
  `test/` folder.
- One Sonnet agent per workstream, own worktree, own ports, lands through a PR. Fixes for P0/P1 findings may be done by
  the same agent or a new one; escalate to Opus when a fix fails twice or touches auth or secrets in a non-obvious way.

## Findings to beads

Each finding: `bd create "<WSn> <class>: <summary>" -t bug -p <0-3> --parent <workstream bead>` with the seed or
fixture, the command to reproduce, observed vs expected, and the class. Duplicates go as comments on the existing bead.
P0/P1 are fixed before the workstream closes; each fix adds the minimised repro as a regression test. A shared
`findings.jsonl` artifact per CI run (seed, class, severity guess, first stack line) makes triage cheap (Haiku tier).

## Workstreams

### WS1 Engine differential and oracle testing (`wiz-war-nhll.1`)

- **Scope**: `packages/engine` rules, `legal.ts`, `targeting.ts`, `engine.ts` frames and counters, base and expansion
  cards, replays.
- **Tools**: extend `tools/soak.ts`, `tools/expansion-soak.ts`, `tools/ai-tournament.ts`, fast-check.
- **Legality oracle**: at each sampled state, every action from the legal-action list must apply without error and
  keep invariants; a sample of unlisted actions (mutated targets, wrong player, wrong phase, stale ids, out-of-range
  counters) must be rejected with no state change.
- **Soaks**: AI-vs-AI and random-policy games across every expansion, option set, deck and player count, including
  long games (turn cap raised) to reach deep states. Detect: crash, stuck (no actor or no legal action), invariant
  breaks (card conservation, hp/counter ranges, frame stack empty at turn end), and replay mismatch (re-run the action
  log from seed and compare final state hash; also replay logs saved by the previous release).
- **Cross-card**: a scenario table of interacting cards (counters, reflects, transforms, traps, creatures, portals),
  each asserted against the rules or FAQ.
- **Budget**: 10,000 games per nightly run for 5 nights (50,000 total), oracle on 1 in 20 states; 60 cross-card
  scenarios.
- **Record**: games, seeds, findings, states per second, deepest state reached; `docs/perf/adversarial-engine-<date>.md`.

### WS2 Card creator fuzzing (`wiz-war-nhll.2`)

- **Scope**: `custom/*` pack format, validator, power estimator, engine execution of custom cards, AI on custom cards,
  `POST /api/packs`.
- **Tools**: a grammar-based generator built from the pack schema (every block type), plus mutators: deep nesting,
  huge and negative numbers, NaN-like strings, cycles and self-reference, empty and oversized arrays, unknown blocks,
  older and future versions, unicode and RTL text, size at and over the cap.
- **Checks**: the validator never throws (only rejects); accepted packs are estimated in bounded time; accepted packs
  play to the end in the engine without crash or stuck; the AI stays within its time and node budget; server rejects
  over-cap packs before parsing in full.
- **Budget**: 200,000 generated packs through the validator, 20,000 accepted packs through estimator and a 3-game
  engine/AI smoke, per night for 3 nights. Every block type hit at least 1,000 times.
- **Record**: packs per class, accept rate, worst-case validate/estimate/AI time; `docs/perf/adversarial-creator-<date>.md`.

### WS3 Server and protocol fuzzing, LOCAL only (`wiz-war-nhll.3`)

- **Scope**: WebSocket protocol, HTTP API, lobby, matches, spectators, reconnect.
- **Tools**: a Node harness with `ws` against `localhost`, a message generator from the protocol types.
- **Cases**: malformed JSON, wrong types, oversized frames, out-of-order and duplicate messages, replayed and stale
  session tokens, actions for other players, reconnect storms (hundreds of reconnects per second), spectator join
  floods and spectator sending actions, match-creation and lobby join/leave floods (regression for H2), 200
  concurrent matches, slowloris on WebSocket upgrade and HTTP bodies.
- **Health**: event-loop lag (p99 under 50 ms, no stall over 250 ms), heap after a run returns to within 10 % of
  start, no process exit, rate limits trigger.
- **Budget**: 2 h of CI fuzzing over 4 runs (30 min each), plus up to 6 short local repro runs.
- **Record**: `docs/security/protocol-fuzz-<date>.md`.

### WS4 Client chaos/monkey testing (`wiz-war-nhll.4`)

- **Scope**: the client against a local test server in CI.
- **Tools**: Playwright (Chromium and WebKit), axe, the existing e2e harness (`packages/client/e2e/`).
- **Actions**: random taps, drags and keys, resizes, 2D/3D switches, rotation, background/foreground
  (`visibilitychange`), menu and dialog spam, during real games against the AI.
- **Sizes**: phone 390x844, tablet 820x1180, desktop 1440x900.
- **Checks**: console errors, page errors, error boundary, stuck screen (no state change and no enabled control for
  30 s), axe serious/critical, JS heap growth over a 60 min session (flag over 50 %).
- **Budget**: 6 combinations (2 browsers x 3 sizes) x 10 runs of 15 min, plus 2 runs of 60 min per browser.
- **Record**: traces and video for failures; `docs/perf/adversarial-client-<date>.md`.

### WS5 Offline and PWA adversity (`wiz-war-nhll.5`)

- **Scope**: service worker, offline games, saves, sync of offline results (M1 in the security review).
- **Tools**: Playwright with network emulation, `context.setOffline`, storage APIs, two pages on one context.
- **Cases**: network flaps every few seconds mid-game; a new build deployed mid-session (swap the served build in the
  test server); storage quota pressure and eviction; resuming saves made by the previous 3 release builds; two tabs
  playing and saving at once; offline result upload replayed and flooded.
- **Budget**: each case 20 runs in CI, Chromium and WebKit.
- **Record**: `docs/perf/adversarial-offline-<date>.md`.

### WS6 Security round 2, local copy only (`wiz-war-nhll.6`)

- **Scope**: auth, sessions and cookies, the reports viewer, Workshop sharing and import, replays, CSP headers, the
  problem-report pipeline. Re-test fixed H1–H3 and the open M/L items from the 2026-12-17 review.
- **Tools**: local server plus scripts; OWASP ZAP baseline against `localhost` only; manual review.
- **Cases**: session fixation, cookie flags, token reuse after logout, IDOR on match, replay, pack and report ids,
  XSS through pack text, names and report text, CSP bypass, path traversal and zip-style abuse on import, oversized
  and malicious problem reports, moderator token handling.
- **Budget**: about 8 agent hours; every threat-model entry has at least one active test.
- **Record**: `docs/security/review-<date>.md` round 2, with the same table format.

### WS7 Load and stress on staging (`wiz-war-nhll.7`)

- **Scope**: staging only, through `tools/load-test.ts` and `load-test.yml`.
- **Runs**: spike (ramp to 2x the baseline player count in 1 min), 4 h soak at baseline, AI-heavy (most seats AI).
  Any new parameters are added as load-test options with the existing caps, not separate scripts.
- **Gates**: the existing server-side gates and `docs/perf/load-baseline.json`; no regression over 10 % on p95 action
  latency; memory flat over the soak.
- **Budget**: 3 runs per profile, never two at once, outside other staging use.
- **Record**: `docs/perf/load-test-staging-<date>.md`.

## Order and parallelism

At most 3 workstreams run at once.

1. Wave 1: WS1, WS2, WS3 (engine, creator and server: the most likely P0/P1, all mainly CI or local).
2. Wave 2: WS4, WS5, WS6 (client and security, after wave 1 fixes reduce noise).
3. Wave 3: WS7 alone, on a build that has the wave 1 and 2 fixes, then the final 24 h nightly cycle.
