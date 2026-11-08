# Tasks: 001-wizwar-multiplayer (v1 playable)

> Asset import & review tooling tasks (the `backend/` + `frontend/` apps) are tracked in
> [tasks-asset-review.md](./tasks-asset-review.md). Post-v1 work is in [roadmap.md](./roadmap.md).

**Input**: spec.md, plan.md. Each task is mirrored in beads (`bd list`); the
bead id is shown in brackets. Keep checkbox state and bead status in sync.

## Phase 1: Foundation

- [x] T001 [wiz-war-1ad.1] Monorepo scaffold: npm workspaces, TypeScript strict, Vitest, root scripts (build/test/start)

## Phase 2: Content data

- [x] T010 [wiz-war-1ad.2] [P] Transcribe base-school cards (White Cantrip, Alchemy, Conjuring, Elemental, Mentalism, Mutation, Thaumaturgy) into `data/cards/base.json`
- [x] T011 [wiz-war-1ad.3] [P] Digitize sector boards sides A and B into `data/boards/sectors.json` (walls, doors, home, treasure starts)
- [x] T012 [wiz-war-1ad.4] Board layouts for 2/3/4 players with portals (`data/boards/layouts.json`)

## Phase 3: Engine core

- [x] T020 [wiz-war-1ad.5] State model, seeded RNG, setup (deck build, deal, placement)
- [x] T021 [wiz-war-1ad.6] Geometry: board assembly, adjacency, wrap/portals, doors, LOS
- [x] T022 [wiz-war-1ad.7] Turn structure: time passes, move & cast, discard & draw, stun, speed boost, hand size
- [x] T023 [wiz-war-1ad.8] Combat & objects: punch, damage, death, VP, treasures, items pickup/drop, cracks/destroy walls
- [x] T024 [wiz-war-1ad.9] Spell casting framework: targeting/range, boosting, durations/maintenance, pending decisions, counter-spell windows
- [x] T025 [wiz-war-1ad.10] Win detection, event log, replay, redacted player views

## Phase 4: Cards

- [x] T030 [wiz-war-1ad.11] Implement White Cantrip cards
- [x] T031 [wiz-war-1ad.12] Implement Elemental cards
- [x] T032 [wiz-war-1ad.13] Implement Alchemy cards
- [x] T033 [wiz-war-1ad.14] Implement Mentalism cards
- [x] T034 [wiz-war-1ad.15] Implement Conjuring cards
- [x] T035 [wiz-war-1ad.16] Implement Mutation cards
- [x] T036 [wiz-war-1ad.17] Implement Thaumaturgy cards

## Phase 5: AI

- [x] T040 [wiz-war-1ad.18] AI players: Casual, Tactical, Competitive (+ counter-spell policy)

## Phase 6: Server

- [x] T050 [wiz-war-1ad.19] Server: lobby API, WebSocket protocol, match hosting, AI seats, reconnect/AI takeover

## Phase 7: Client

- [x] T060 [wiz-war-1ad.20] Client: lobby UI
- [x] T061 [wiz-war-1ad.21] Client: board rendering & player panels
- [x] T062 [wiz-war-1ad.22] Client: interactions (move, cast/target, prompts, discard/draw), log, end screen

## Phase 8: Verification & docs

- [x] T070 [wiz-war-1ad.23] 10 scenario integration tests + seeded AI-vs-AI fuzz to completion
- [x] T071 [wiz-war-1ad.24] End-to-end smoke test (browser vs AI), perf check
- [x] T072 [wiz-war-1ad.25] Docs: README run instructions, `docs/engine.md`
