---


---

# Tasks: 001-wizwar-multiplayer

**Input**: spec.md, public assets from https://wizwar.net/public/wizwar/

## Phase 1: Asset Import & Canonicalization

- [ ] T001 [P] Import public card images into `assets/cards/` and boards into
  `assets/boards/` (preserve source structure). Add checksums and provenance
  metadata.
- [ ] T002 Create `data/cards/*.json` by extracting card names, school, cost,
  and canonical effect descriptions from images/manuals. Each JSON MUST include
  `id`, `name`, `school`, `cost`, `effect`, `targets`, `range`, `duration`,
  `imagePath`.
- [ ] T003 Create `data/boards/*.json` capturing sector layout, spawn points,
  and special tile behavior.
- [ ] T004 Implement a small CLI `tools/validate_assets.js` that validates the
  generated JSON against JSON schemas.

## Phase 2: Rule Engine Core

- [ ] T010 Design `engine/` module API: `createMatch(definition)`, `applyAction(match, action)`,
  `getLegalActions(match, playerId)`, `tickTimers(match)`.
- [ ] T011 Implement core state model (`MatchState`) and serialization to JSON.
- [ ] T012 Implement turn sequencing and timing (turn order, phases, timers,
  interrupts).
- [ ] T013 Implement movement rules and collision resolution primitives.
- [ ] T014 Implement spell resolution primitives: target selection, effect
  application, counters, duration handling.
- [ ] T015 Implement event logging and replay export (`MatchState.eventLog`).

## Phase 3: AI & Matchmaking Hooks

- [ ] T020 Implement AI adapters that consume `getLegalActions` and emit
  `ActionEnvelope` (Casual, Tactical, Competitive heuristics).
- [ ] T021 Implement lobby/matchmaker stubs to create matches with AI fill.

## Phase 4: Testing & Scenarios

- [ ] T030 Author unit tests for primitives (movement, damage, shielding,
  counters).
- [ ] T031 Create 10 canonical scenario integration tests derived from the
  official rules (scripted play sessions) that the engine must reproduce.
- [ ] T032 Add deterministic seed-based fuzz tests and CI integration.

## Phase 5: Developer Tooling

- [ ] T040 Add `speckit` commands to generate a new match from JSON and run
  a scripted scenario (useful for QA and debugging).
- [ ] T041 Document the data contract and engine API in `docs/engine.md`.

## Cross-cutting

- [ ] T050 Add CI jobs to run unit + integration tests and enforce coverage
  (per constitution).
- [ ] T051 Security review for asset licensing and rules text use before public
  release.
