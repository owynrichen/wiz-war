# Tasks: Card Creator

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/api.md](contracts/api.md)
**Beads**: parent `wiz-war-830.7.11`; each phase is one child bead (below). Decisions: `wiz-war-830.7.11.7`
(closed; see spec).
**Tests**: test-first per the constitution; each phase's tests come before its implementation.
Dependencies: 0 → 1 → 2 → 3; phase 4 needs 2; phase 5 needs 3.

## Phase 0: Foundations — beads: `wiz-war-830.7.11.1`

- [x] T001 [P] Tests: schema validate/migrate, limits, id format, `script` rejected in packages/engine/test/custom/schema.test.ts
- [x] T002 `packages/engine/src/custom/{schema,validate,limits,migrate}.ts`, exported from `index.ts`
- [x] T003 Per-match definition resolver in `state.ts` (`cardDef` checks `s.config.customCards`), `MatchConfig.customCards` in `types.ts`, deck building in `setup.ts` (replace school / add to deck); perf check on the AI benchmark
- [x] T004 `implFor`/`keyOfCard` key `u-` ids by id (`registry.ts`, `rules.ts`); generic cue fallback in `cues.ts`
- [x] T005 `renderCard(def)` in `packages/client/src/cardRender.ts` and `CardFace` accepting a def; custom seal on the frame; variant tint and badge for sealed clones
- [x] T006 Docs: engine.md (custom cards), components.md, card-creator.md

## Phase 1: MVP clone, tweak, preview, sandbox (US1, US3) 🎯 — beads: `wiz-war-830.7.11.2`

- [x] T007 [P] Tests: drafts store, clone never mutates base data, sealed-builtin params, preview updates in packages/client/test/workshop.test.ts
- [x] T008 `behavior.kind = 'builtin'`: a `num(f, key, default)` helper and exposed params for ~15 cards (fireball, powerthrust, zot, ka-bong, lightning-bolt, waterbolt, create-wall, destroy-wall, teleport, meditate, shield, rosebush, stone-block, large-rock, handful-of-tacks); parity: default params replay identically
- [x] T009 Lazy `Workshop.tsx` (menu entry, route), browser of base cards reusing Library list/filters, drafts in IndexedDB
- [x] T010 Editor form: name, type, range, duration, traits, energy value, copies, text, exposed numbers; field validation; "Write it for me" (localized text from the original with the new numbers)
- [x] T011 Art picker (illustrations + school badge), disabled "Generate" slot
- [x] T012 Live preview (`CardFace` from def), phone/tablet/desktop layouts in the painted kit
- [x] T013 Sandbox worker: engine + AI in a lazy worker chunk, test board scenario with the card in hand, back-to-editor, error handling
- [x] T014 Localization (`workshop.*`), a11y pass, bundle budget in `tools/check-bundle.mjs`
- [x] T015 E2E `packages/client/e2e/workshop.mjs` (desktop + phone): clone, edit, preview, sandbox cast; add to CI 2D lanes

## Phase 2: Building blocks (US2) — beads: `wiz-war-830.7.11.3`

- [x] T016 [P] Tests: interpreter per step and target spec, budgets, determinism in packages/engine/test/custom/interpret.test.ts
- [x] T017 `custom/interpret.ts` (`CardImpl` from `blocks`), `custom.*` engine messages
- [x] T018 Parity suite: base cards re-expressed as blocks replay identically to their bespoke code (golden replays)
- [x] T019 Generated rules text from blocks through `m()` (localized), "Write it for me"
- [x] T020 `custom/power.ts` power score and warnings; AI `cardValue` for custom cards
- [x] T021 Block editor UI (steps, conditions, reorder by keyboard and buttons), from-blank flow

## Phase 3: Share and host (US4-US7) — beads: `wiz-war-830.7.11.4`

- [x] T022 [P] Server tests: publish/fetch/delete, dedupe, limits, text filter, rate limits in packages/server/test/packs.test.ts
- [x] T023 `packages/server/src/packs.ts` store (JSON files, quotas, retention) and the `/api/packs` routes in `server.ts`
- [x] T024 `custom/textFilter.ts` (word list, URLs/handles/emails), shared client/server
- [x] T025 Pseudonymous author id (HMAC of guest id with a server secret)
- [x] T026 Client: pack editor, Share (code + link), import by link/code, file export/import
- [x] T027 Host option in match settings (`customCards: { code, mode }`), server embeds pack at configure
- [x] T028 Lobby badge, `GET /api/matches/:id/cards`, pre-join preview and confirm
- [x] T029 `view.customCards` once per match; in-match card inspect for custom cards
- [x] T030 Replays and stored-match restore with packs; analytics tags custom matches (`customCards`, pack hash)
- [x] T031 E2E: publish, import by link, host, join with preview, report (`e2e/packs.mjs`); stored-match restore fixture with a pack (`match-custom.json`); docs (auth.md limits, replay-persistence.md, engine.md protocol, threat-model.md)

## Phase 4: Composable refactors — beads: `wiz-war-830.7.11.5` (children .1 to .11)

Detailed plan and inventory: [phase-4-plan.md](phase-4-plan.md). Each task is one PR; every PR runs the gates there
(golden AI equality, parity, `test:ai-slow`, restore fixtures, LOS equivalence, perf ≤ 3 %).

- [ ] T032 4.1 Golden harness (seeded AI state hashes in the repo) and `tools/engine-bench.mjs` perf baseline
- [ ] T033 4.2 Modifier table `statOf` + `ITEM_MODS` (speedstone, brainstone, bloodshard, powerstone, spellstone, mightstone)
- [ ] T034 4.3 `FORM_MODS` (form speed, punch damage, damage reduction)
- [ ] T035 4.4 Status table `hasStatus` + `EFFECT_STATUS` (adrenaline, featherweight, homunculus, pain-link, strength, shatter, invisible)
- [ ] T036 4.5 Visionstone → `seeThroughWalls` on the LOS path
- [ ] T037 4.6 Block schema v2 (`INTERPRETER` 2): item modifiers and uses, area targets, wider statuses, `dot`
- [ ] T038 4.7 Interpreter: items, area loop, statuses
- [ ] T039 4.8 Parity for the newly re-expressed base cards
- [ ] T040 4.9 Editor UI: items, area, statuses
- [ ] T047 4.6g Global rule table (pure refactor): base Fog, Gravity, Flood as data
- [ ] T048 4.7g Global effect block: schema, interpreter, limits, text, power, generic visuals, parity, editor
- [ ] T041 4.10 Docs, property tests (with czh.19), perf report
- [x] T042 Owyn answers the phase 4 open questions (phase-4-plan.md; bead `wiz-war-830.7.11.5.11`, blocks 4.1)

## Phase 5: Reporting and moderation (US8) — beads: `wiz-war-830.7.11.6`

- [x] T043 Report endpoint into the report store (category `pack`), UI from import, lobby preview and card inspect
- [x] T044 Moderator hide/restore/promote (viewer listing), author soft delete and restore with a log
- [x] T045 Retention job (180 days, replay references, promoted kept; soft delete, purge after 30 days), pack metrics and alerts; security events for publish/hide/report rejections
- [x] T046 Docs: problem-reports.md, observability.md, card-creator.md final
