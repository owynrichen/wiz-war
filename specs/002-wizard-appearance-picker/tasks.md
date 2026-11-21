# Tasks: Wizard Appearance Picker

**Input**: Design documents from `/specs/002-wizard-appearance-picker/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/messages.md
**Beads**: parent `wiz-war-8ew.21`; each phase below is one beads child (IDs added by the beads sync).
**Tests**: required by the constitution (test-first): each story's tests come before its implementation.

## Phase 1: Foundational (shared look model) — beads: `wiz-war-8ew.21.1`

- [x] T001 [P] Write tests for look helpers (valid/invalid looks, stable defaults, per-slot sanitize, random always valid) in packages/engine/test/look.test.ts
- [x] T002 Implement WizardLook, LOOK_SLOTS, LOOK_OPTIONS, isValidLook, sanitizeLook, defaultLook, randomLook from data/art/wizard-kit.json in packages/engine/src/look.ts and export from packages/engine/src/index.ts
- [x] T003 Add optional `look` to PlayerConfig and PlayerState and copy it at setup in packages/engine/src/types.ts and packages/engine/src/setup.ts (views include it; rules ignore it)
- [x] T004 Make packages/client/src/wizardLook.ts re-export the engine helpers (keep part-name helpers) and update packages/client/test/wizardLook.test.ts

**Checkpoint**: one shared option list and validation for engine, server and client.

## Phase 2: User Story 1 — choose my wizard's look (P1) 🎯 MVP — beads: `wiz-war-8ew.21.2`

- [x] T005 [P] [US1] Write manager tests: setLook saves and persists, rejects unknown options keeping the old look, welcome carries the look in packages/server/test/look.test.ts
- [x] T006 [US1] Add Guest.look, MatchManager.setLook (validate, persist, re-send welcome) in packages/server/src/match.ts
- [x] T007 [US1] Handle the `look` message (schema check, error reply) in packages/server/src/server.ts
- [x] T008 [US1] Add state.look from welcome and api.setLook in packages/client/src/net.ts
- [x] T009 [US1] Build the lazy LookPicker (labelled option groups, aria-pressed, live 3D preview in the player's colour, text fallback without WebGL, reduced motion) in packages/client/src/LookPicker.tsx
- [x] T010 [US1] Add an "Appearance" button beside the name that opens the picker in packages/client/src/Lobby.tsx
- [x] T011 [US1] Check the lobby bundle stays within budget (picker in its own chunk) with tools/check-bundle.mjs

**Checkpoint**: a player can choose and keep a look (spec US1).

## Phase 3: User Story 2 — everyone sees the looks in the match (P1) — beads: `wiz-war-8ew.21.3`

- [x] T012 [P] [US2] Write manager tests: seat copies the look on join; start freezes looks into the config; later changes don't affect a running match; AI seats get stable looks; replay config carries looks in packages/server/test/look.test.ts
- [x] T013 [US2] Add Seat.look (human copies guest look on join; sanitized) and pass looks into MatchConfig in configFor (AI: defaultLook(seed:index)) in packages/server/src/match.ts
- [x] T014 [US2] Render each wizard with view.players[i].look (fallback defaultLook) in packages/client/src/Board3D.tsx
- [x] T015 [US2] Write the e2e: choose a look, start a match, check the 3D wizard shows it, open the replay, in packages/client/e2e/look.mjs and add it to .github/workflows/ci.yml

**Checkpoint**: looks are visible to all and in replays (spec US2).

## Phase 4: User Story 3 — Randomise (P2) — beads: `wiz-war-8ew.21.4`

- [x] T016 [P] [US3] Write a picker test: 50 randomisations give valid looks; changing one slot after randomising changes only that slot in packages/client/test/lookPicker.test.ts
- [x] T017 [US3] Add the Randomise button to packages/client/src/LookPicker.tsx

## Phase 5: User Story 4 — change look in the waiting room (P3) — beads: `wiz-war-8ew.21.5`

- [x] T018 [P] [US4] Write a manager test: a look change in a lobby-status match updates the seat and re-broadcasts the match in packages/server/test/look.test.ts
- [x] T019 [US4] Update the seat and broadcast on setLook while in a lobby-status match in packages/server/src/match.ts
- [x] T020 [US4] Show each seat's look and a "Change look" button in packages/client/src/WaitingRoom.tsx

## Phase 6: Polish — beads: `wiz-war-8ew.21.6`

- [x] T021 [P] Document looks in docs/3d-style-guide.md and the wizwar skills (looks are player choices; the kit list drives the picker)
- [x] T022 Security review of the `look` message against message validation and rate limits (record in specs/002-wizard-appearance-picker/checklists/requirements.md)
- [x] T023 Run quickstart.md end to end and the full CI suite; fix regressions

## Dependencies

- Phase 1 blocks all stories. US1 (Phase 2) before US2 (needs Guest.look); US3 and US4 depend on US1 only and
  can run in parallel with US2. Polish last.
- Within a phase, test tasks [P] come first and must fail before implementation.

## MVP

Phases 1–3 (US1 + US2): players choose a look and everyone sees it in the match.
