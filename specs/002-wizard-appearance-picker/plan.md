# Implementation Plan: Wizard Appearance Picker

**Branch**: `002-wizard-appearance-picker` | **Date**: 2026-11-21 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/002-wizard-appearance-picker/spec.md` · **Beads**: `wiz-war-8ew.21`

## Summary

Players choose their wizard's look (body, hat, robe, prop) in the lobby with a live 3D preview and a Randomise
button. The look is saved on the player's guest profile next to their name, validated by the server against
the wizard kit's option list, copied onto their seat when they join a match, and written into the match's
engine config when the match starts. Because the engine config already drives game state, views and replays,
every client and every replay sees the looks with no extra plumbing. AI seats get a stable random look from
the match seed.

## Technical Context

**Language/Version**: TypeScript 5 (Node 22 server, browser client), npm workspaces
**Primary Dependencies**: engine (`@wizwar/engine`), server (Node `ws`), client (React 18, react-three-fiber, drei)
**Storage**: existing JSON file store for guests and matches (`packages/server/src/store.ts`)
**Testing**: Vitest (engine, server, client units), Playwright scripts in `packages/client/e2e` (CI)
**Target Platform**: modern browsers; Node server in Docker
**Project Type**: web application (engine + server + client packages)
**Performance Goals**: preview updates < 200 ms p95 after a click; lobby load unchanged (picker lazy-loaded)
**Constraints**: CSP `script-src 'self' 'wasm-unsafe-eval'` (no CDN); lobby JS budget in `tools/check-bundle.mjs`;
<100 bytes per seat added to match state
**Scale/Scope**: up to 6 seats per match; 4 slots × ≤4 options today, more options later without code changes

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **Tests (II)**: unit tests for look validation/defaults (engine), manager tests for set/persist/seat/start/AI/
  replay (server), client unit tests for the picker state, and a Playwright e2e (`e2e/look.mjs`) for choose →
  start → see looks. Coverage: new modules ≥ 90% lines; overall project target unchanged. ✅
- **Pre-commit/CI**: existing CI runs typecheck, Vitest with coverage, bundle budgets, model checks and e2e
  jobs; the new e2e script is added to the "2D, accessibility, view toggle" job. Local quick check:
  `npx vitest run && npx tsc -b`. ✅
- **Security (V)**: new WebSocket message `look` from an authenticated guest. Threat model: tampered or oversized
  payloads, unknown options, spam. Controls: strict schema (4 known slots, string values from a fixed list),
  reject anything else with an error and keep the previous look; existing message size limit and per-
  connection rate limit apply; no free text, so no injection or moderation concerns. Data: cosmetic, low
  sensitivity, stored with the guest profile. Review step: check `look` handling in `server.ts` against the
  message validation before merge. ✅
- **Performance (IV)**: picker and preview are a lazy chunk loaded only when opened (SC-005); the look adds ~60
  bytes per seat to config/state (< 100 bytes); the 3D game view already renders looks (no new draw calls). ✅
- **UX (III)**: picker reuses the Library's chip-button groups and colour tokens; WCAG 2.1 AA: labelled radio-
  style groups, `aria-pressed`, keyboard operable, preview has a text alternative. ✅
- **Traceability**: every task in `tasks.md` references a beads child of `wiz-war-8ew.21`. ✅

## Project Structure

### Documentation (this feature)

```text
specs/002-wizard-appearance-picker/
├── plan.md              # This file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/messages.md# Phase 1: WebSocket messages
└── tasks.md             # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
data/art/wizard-kit.json            # option list (already exists): single source for engine, server, client
packages/engine/src/look.ts         # NEW: WizardLook type, options, isValidLook, defaultLook, randomLook
packages/engine/src/types.ts        # PlayerConfig.look?, PlayerState.look? (copied by setup; visible in views)
packages/engine/src/setup.ts        # copy config look into player state
packages/engine/test/look.test.ts   # NEW
packages/server/src/match.ts        # Guest.look, Seat.look, setLook(), seats copy look on join, configFor()
packages/server/src/server.ts       # 'look' message
packages/server/test/look.test.ts   # NEW
packages/client/src/net.ts          # state.look from welcome, api.setLook
packages/client/src/LookPicker.tsx  # NEW (lazy): chip groups, Randomise, 3D preview
packages/client/src/Lobby.tsx       # "Appearance" button beside the name
packages/client/src/WaitingRoom.tsx # look summary per seat + "Change look"
packages/client/src/Board3D.tsx     # use p.look (fallback defaultLook)
packages/client/src/wizardLook.ts   # re-export engine look helpers; keep part-name helpers
packages/client/e2e/look.mjs        # NEW e2e
```

**Structure Decision**: existing three-package web app; the shared option list and validation live in the
engine so server and client use the same code.

## Complexity Tracking

No constitution violations.
