# Tasks 021: Adversarial hardening

Epic `wiz-war-nhll`. Each task group is one bead and one Sonnet agent in its own worktree. Findings are child beads
of the workstream bead (see `plan.md`, "Findings to beads").

## T1 WS1 Engine differential and oracle testing (`wiz-war-nhll.1`)

- [ ] T1.1 Legality oracle harness (listed actions apply, sampled unlisted rejected, no state change on reject)
- [ ] T1.2 Invariant checker and stuck detector, shared by soaks
- [ ] T1.3 Random and AI soak over all expansions, options, decks and player counts, deep-state mode
- [ ] T1.4 Replay check: re-run from seed and from previous-release logs, compare state hash
- [ ] T1.5 60 cross-card scenarios with rules or FAQ references
- [ ] T1.6 Nightly CI job with `seed`, `runs` inputs; 5 nights, 50,000 games
- [ ] T1.7 Fix P0/P1, write `docs/perf/adversarial-engine-<date>.md`

## T2 WS2 Card creator fuzzing (`wiz-war-nhll.2`)

- [x] T2.1 Grammar generator from the pack schema, every block type
- [x] T2.2 Hostile mutators (nesting, numbers, cycles, versions, size, text)
- [x] T2.3 Pipeline: validator, power estimator, engine smoke, AI budget check, `POST /api/packs`
- [ ] T2.4 Nightly CI job (`card-fuzz.yml`, landed); 3 nights at the plan's budget (to run)
- [ ] T2.5 Fix P0/P1 (one P1 and one P2 fixed so far), write `docs/perf/adversarial-creator-<date>.md`

## T3 WS3 Server and protocol fuzzing, local only (`wiz-war-nhll.3`)

- [x] T3.1 Protocol message generator and `ws` harness against `localhost`
- [x] T3.2 Token replay, reconnect storm, spectator abuse, lobby and match floods, 200 concurrent matches
- [x] T3.3 Slowloris on WebSocket and HTTP
- [x] T3.4 Event-loop and heap monitors with thresholds
- [x] T3.5 `workflow_dispatch` job; 4 x 30 min runs
- [ ] T3.6 Fix P0/P1, write `docs/security/protocol-fuzz-<date>.md`

## T4 WS4 Client chaos testing (`wiz-war-nhll.4`)

- [x] T4.1 Playwright monkey with seeded action mix (taps, keys, resizes, 2D/3D, rotation, background)
- [x] T4.2 Detectors: errors, stuck screen, axe, heap growth
- [x] T4.3 CI matrix: Chromium and WebKit x phone, tablet, desktop
- [x] T4.4 Run the plan's budget, including 60 min sessions
- [x] T4.5 Fix P0/P1, write `docs/perf/adversarial-client-<date>.md`

## T5 WS5 Offline and PWA adversity (`wiz-war-nhll.5`)

- [x] T5.1 Network flap and deploy-mid-session tests
- [x] T5.2 Quota pressure and eviction tests
- [x] T5.3 Old-build save fixtures (previous 3 releases) and resume tests
- [x] T5.4 Two-tab and offline-result flood tests
- [x] T5.5 Fix P0/P1, write `docs/perf/adversarial-offline-<date>.md`

## T6 WS6 Security round 2, local only (`wiz-war-nhll.6`)

- [ ] T6.1 Map every threat-model entry to an active test
- [ ] T6.2 Auth, session and cookie tests; IDOR on all ids
- [ ] T6.3 Reports viewer, Workshop share and import, replays, problem reports
- [ ] T6.4 CSP and header checks; ZAP baseline on `localhost`
- [ ] T6.5 Re-test H1–H3 and open M/L items
- [ ] T6.6 Fix P0/P1, write `docs/security/review-<date>.md`

## T7 WS7 Load and stress on staging (`wiz-war-nhll.7`)

- [x] T7.1 Add spike, soak and AI-heavy profiles as `tools/load-test.ts` options within existing caps
- [x] T7.2 3 runs per profile via `load-test.yml`, one at a time
- [x] T7.3 Compare with `docs/perf/load-baseline.json`; fix P0/P1
- [x] T7.4 Write `docs/perf/adversarial-load-2026-12-21.md`

## T8 Close-out

- [ ] T8.1 Final 24 h nightly cycle of WS1, WS2 and WS4 with no new P0/P1
- [ ] T8.2 Close the epic
