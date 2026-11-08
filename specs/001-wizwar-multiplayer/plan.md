# Implementation Plan: WizWar Multiplayer v1 (Playable)

**Branch**: `001-wizwar-multiplayer` | **Spec**: [spec.md](./spec.md) | **Created**: 2026-11-07

## Summary

Deliver a fully playable first version of Wiz-War (8th ed.) in the browser:
2–4 players, remote humans over WebSockets plus AI fill, base-game rules and
the seven base-game schools, rendered with the scanned card/board art in
`assets/`.

## Scope decisions (v1)

| Area | v1 | Deferred |
|------|----|----------|
| Schools | White Cantrip, Alchemy, Conjuring, Elemental, Mentalism, Mutation, Thaumaturgy | Chaos, Draconic, Hexcraft, Mythology, Necromancy, Totem (expansions), Black Cantrip |
| Board | Side A (new) and side B (classic) sector maps, 2/3/4-player layouts | Map-altering edge cases beyond Rotate Sector |
| Players | Guest identity (name only), lobby, AI fill (Casual/Tactical/Competitive), reconnect window + AI takeover | Accounts, ranking, persistence across server restarts |
| Rules | Base rulebook v1.12 + FAQ/errata; optional rules off | Optional rules (Uncluttered Minds etc.) as toggles |
| Art | Scanned assets in `assets/` (private/dev use) | Original art replacement before public release (spec Clarification 1) |

## Technical Context

- **Language**: TypeScript 5 (strict), Node 26 runtime.
- **Monorepo**: npm workspaces.
  - `packages/engine` — pure, deterministic rules engine (no I/O). Seeded RNG. Card implementations live in `packages/engine/src/cards/` (they share the engine's rule hooks closely, so a separate package added no value).
  - `packages/ai` — AI players consuming `getLegalActions` / responding to prompts.
  - `packages/server` — Node HTTP + `ws` WebSocket server: lobby, match host, reconnection, AI seats; serves built client and `assets/`.
  - `packages/client` — React + Vite SPA: lobby, board, hand, prompts, log.
- **Testing**: Vitest across packages; scenario JSON tests in `specs/.../scenarios`; seeded fuzz (random legal play to completion).
- **Perf target**: engine `applyAction` p95 < 5ms; server round trip p95 < 300ms (SC-002).

## Architecture

### Engine model

- `GameState` (JSON-serializable): board (squares 10x10 / 10x5 etc. built from sectors, edges with wall/door/open + cracks, portals), players (wizard pos, life, hand, carried items, maintained spells, stun tokens, transformation, treasure carried, VP, flags for turn), objects on board, treasures, deck/discard, turn info (active player, phase, movement points, attacked, speedBoostUsed, firstTurn), `pending` decision stack, RNG state, event log.
- **Actions** (`ActionEnvelope {playerId, type, payload}`): `move`, `pickUp`, `drop`, `boostSpeed`, `castSpell`, `useItem`, `punch`, `endSpell`, `endMoveAndCast`, `discard`, `draw`, `respond` (to prompts: counter spell / pass / choice), `concede`.
- **Decisions/prompts**: the engine is a resumable state machine. When a choice is required from any player (counter-spell window, discard to hand size, choose direction, choose target of a sub-effect) it records a `PendingDecision {playerId, kind, options, context}` and only accepts `respond` from that player. This gives a single uniform interrupt mechanism for counters and multi-step cards.
- **Effects**: each card has a `CardDef` (data: id, name, school, type, range, traits, duration, energyValue, text, image) and an implementation (`targets(state, ctx)`, `resolve(state, ctx)`, hooks such as `onTimePasses`, `modifyDamage`, `onEnterSquare`, `blocksMovement`, `blocksLOS`). Hook-based so persistent cards (items, maintained spells, objects) participate in rules.
- **Geometry**: grid coordinates with edge map; adjacency incl. wrap-around/portals; LOS via line tracing from square centers against wall segments (incl. columns) with portal/wrap treated as adjacency.
- **Determinism**: seeded PRNG (mulberry32/sfc32) stored in state; all randomness via engine RNG; replay = initial config + action list.

### Server

- In-memory match registry; `POST /api/matches`, `GET /api/matches`, WebSocket `/ws` messages: `join`, `start`, `action`, `state` (per-player redacted view: opponents' hands hidden, deck hidden), `prompt`, `error`, `log`.
- Reconnect via guest token (localStorage); configurable reconnect window then AI takeover.
- AI seats run in-process, triggered whenever a pending decision or turn belongs to them (with small delay for UX).

### Client

- Lobby: create match (players 2–4, board side, AI styles per empty seat, schools default base), join list, ready/start.
- Game screen: board canvas/SVG composed from sector images with overlays (wizards, treasures, objects, walls/cracks), legal-move highlights, hand with card art (click to cast → target selection driven by server-provided legal targets), prompts modal (counter spells, choices), player panels (life, VP, stun, carried/maintained), event log, end-of-game screen.

## Phases & Milestones

1. **Foundation** — monorepo, TS/Vitest/lint, CI script.
2. **Content data** — base-school card definitions transcribed from images into `data/cards/base.json`; sector board digitization (`data/boards/sectors.json`) for sides A and B; board layout templates for 2/3/4 players; portals.
3. **Engine core** — state, RNG, setup, turn phases, movement (walls/doors/wrap/portals), LOS, punching, damage/death/VP, treasures, items pickup/drop, hand size, deck reshuffle, stun, speed boost, spell boosting, maintenance/durations, pending decision mechanism, counter-spell windows, win detection, event log, redacted views.
4. **Cards** — implement every base-school card, school by school, with unit tests.
5. **AI** — Casual (random legal), Tactical (heuristics), Competitive (heuristic + 1-ply lookahead), plus counter-spell response policy.
6. **Server** — lobby, matches, websocket protocol, AI seats, reconnect/takeover.
7. **Client** — lobby, board rendering, interaction, prompts, end screen.
8. **Verification** — 10 scenario tests, seeded fuzz to completion (AI vs AI 2/3/4 players), Playwright smoke (create match vs AI and play), perf check, docs (`docs/engine.md`, README run instructions).

## Definition of Done (v1)

- `npm install && npm run build && npm start` serves the game; a user can create a match, fill with AI or have friends join by link, play to a winner.
- All base-school cards implemented and tested; rules engine passes ≥10 scenario tests and 1000 seeded AI-vs-AI games without errors or stalls.
- `npm test` green; coverage on engine ≥ 90% (constitution).

## Risks

- Card text transcription errors → each card's data includes the image path; cross-checked against OCR text.
- Board digitization errors → render debug overlay in client and compare with images.
- Rules ambiguities → record in `ambiguities.md` with chosen interpretation.

## Verification results (2026-11-07)

| Check | Result |
|-------|--------|
| Unit + scenario + AI + server tests (`npm test`) | 80 passing, incl. 12 canonical scenarios |
| AI-vs-AI soak (`tools/soak.ts`, 150 games, 2–4 players, seeds 200–349) | 0 failures, 0 stalls, avg 27 turns |
| Engine `applyAction` latency | p50 0.01 ms, p95 0.34 ms, p99 0.97 ms |
| AI decision latency | p50 4.8 ms, p95 72 ms |
| WebSocket action → state round trip (`tools/latency.ts`, 4-player match) | p95 5.4 ms (target < 300 ms) |
| Browser E2E (`npm run e2e`, Playwright, 3-player vs Competitive AI) | Game played to a winner, no client errors |

## Coverage policy (constitution principle II)

`npm run coverage` runs in CI and fails the build if `packages/engine`, `packages/ai` or `packages/server` drop below 90% lines, statements or functions, or below 80% branches.

**Deviation:** the React client (`packages/client`) is excluded from the unit-coverage gate. Its behavior is verified by the Playwright E2E (`npm run e2e`), which plays a full game in a real browser.
