# Tasks: Malefic Curses expansion

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Bead**: `wiz-war-pjh.1` (one bead per phase, id in each
heading; children of `wiz-war-pjh.1`). Sizes: S ≤ 1 day, M 1.5 to 2 days, L 3 days. Every PR runs the phase-4 gates
(engine tests, parity, golden hashes, `test:ai-slow`, restore fixtures, scenario suite, LOS equivalence,
`tools/engine-bench.ts` ≤ 3 %), `npm run format`, and updates `docs/architecture/` where it changes a system.

## Phase 0: transcription and rulings (no engine change) (`wiz-war-pjh.1.1`)

- [x] **MC-0.1** Transcribe the 41 entries (72 copies) from the scans into
  `data/cards/expansions/{hexcraft,chaos,necromancy}.json` with `expansion: 'malefic-curses'`. (Done 2026-12-09.)
- [x] **MC-0.2** Rulebook and FAQ rulings in [rulings.md](rulings.md); mapping re-checked in spec.md; working
  assumptions recorded as "assumed, pending Owyn". (Done 2026-12-09.)

## Phase 1: foundations (shared with Bestial Forces and Black Cantrip) (`wiz-war-pjh.1.2`)

- [x] **MC-1.1** `MatchConfig.expansions` (off by default), card schema for expansion fields (`expansion`,
  `energyKind`, `randomEnergy`, range `sector`, new traits), expansion school loading, deck building, random school
  pool; no change for configs without it (golden hashes, restore fixtures). (M, 1.5 d)
- [x] **MC-1.2** Server `settings.expansions` validation, protocol field and `PROTOCOL_VERSION` 2, lobby Expansions
  toggle and school grid, lobby badge, localized strings, e2e. `docs/engine.md`, `replay-persistence.md`. (M, 2 d)
  Done; the lobby badge and the `expansions`/`expansionsPhone` e2e suites followed (wiz-war-pjh.1.14).
- [x] **MC-1.3** Block steps `discard`, `moveTarget`, `drop`, `endPhase`, `rollTable`, the `roll` term and the
  `cardsInTargetHand` count (`INTERPRETER` 3): schema, validation, text, power, editor UI; v2 packs unchanged.
  `card-creator.md`. (L, 3 d)

## Phase 2: MVP slice, Hexcraft (`wiz-war-pjh.1.4`)

- [x] **MC-2.1** `hexes.ts`: `HexDef` table, enter hook (move, push, teleport) behind an "any hex" flag, `sector` range
  and empty-not-home placement, Dispel/Negate Neutral, view; teleportation rule (`teleportStep`); property tests;
  `docs/engine.md` + new `docs/architecture/expansions.md`. (L, 3 d)
- [x] **MC-2.2** Hexcraft cards: 4 hexes, Curse of Fire/Ice (element ending as Acid Bath, `speedSet`), Counter Curse
  (`noCounters`), Scourge, Stunning Gaze, Terrify, Flux Shield; scenario test per card. (M, 2 d)
- [x] **MC-2.3** Flash energy rule (`energy.ts`) and Flash Energy 6; Beguile (cast from another square). (M, 1.5 d)
- [x] **MC-2.4** AI: hex path costs and placement value; expansion seed set for `test:ai-slow`. (M, 2 d) Partly done:
  the AI casts every Hexcraft card and values hexes through its search; `tools/soak.ts` takes `SOAK_EXPANSIONS`
  (30 games, no failure or stall). Hex path costs, hex placement value and the `ai-expansions.test.ts` seed set
  followed (wiz-war-pjh.1.15).
- [x] **MC-2.5** Client: hex markers in 2D and 3D (placeholder decals until art is approved), Hexcraft card display,
  sounds; Hexcraft illustrations (12) and icon for Owyn's approval batch 1. (M, 2 d agent + ~1.5 h GPU) Partly done:
  placeholder hex markers in 2D and 3D and the same-sector icon; sounds, illustrations and icon remain. Art, icons and sounds approved (manifest).

**MVP**: Hexcraft playable with the base schools, hexes visible and understood by the AI (≈ 21 days with phase 1).

## Phase 3: Chaos (`wiz-war-pjh.1.3`)

- [x] **MC-3.1** Random energy (rolled from `s.rng`, shown, replay-stable): Random Energy +2/+3 and every card with
  the die icon used as energy. (S, 1 d)
- [x] **MC-3.2** Chaos block cards (Chaos Shards, Prismatic Bolt/Storm, Second Sight) and Prismatic Mist (multi-square
  hex). (M, 2 d)
- [x] **MC-3.3** Bespoke: Chaos Claws, Dematerialize, Dispelport, Mind Meld, Nevermind, Yank! (post-damage counter
  window). (L, 3 d)
- [x] **MC-3.4** AI (random energy expectation, roll tables), FX variants, sounds, 11 illustrations, icon; Owyn
  batch 2. (M, 2 d) Partly done: the AI plays every Chaos card (random energy valued at bonus + 2), placeholder mist
  markers; illustrations, icon, FX and sounds remain for the art batch. Art, icons and sounds approved (manifest).

## Phase 4: Necromancy (`wiz-war-pjh.1.5`)

- [x] **MC-4.1** Table and block cards (Drain Life, Enervate, Spectral Grasp, Wraith Strike, Screaming Skull, Cloak of
  Shadows), Flash Energy 4/5. (M, 2 d)
- [x] **MC-4.2** Bespoke: Bone Armor, Boneyard (object with triggers), Skull Servant (cast from its square), Delay
  Death, Ghost Shield (reflect). (L, 3 d)
- [x] **MC-4.3** Boneyard and Skull Servant props, 12 illustrations, icon, sounds; Owyn batch 3. (M, 1.5 d agent +
  ~1.5 h GPU) Placeholders until the art lands: objects use the generic stand-ins. Art, icons and sounds approved (manifest).

## Phase 5: learning and release (`wiz-war-pjh.1.6`)

- [x] **MC-5.1** Library expansion filter and school pages, rules-reference sections (hexes, teleportation, energy),
  Hexes tutorial lesson with voice lines, `soak:i18n`. (M, 2 d) Done in #130 and wiz-war-pjh.3: the Game filter, a
  Library section of its own (schools, cards, markers, rules notes), the full rules section with figures, and the
  Expansions: Malefic Curses lesson. Its voice lines (both tutors) are staged in `review/audio/tutorial-expansions/`
  and stay captions only until Owyn approves them (then `voice-gen.mjs import --set tutorial-expansions`).
- [x] **MC-5.2** Expansion golden set, restore fixture, 200-game soak, perf report, docs. (M, 1.5 d)

**Total ≈ 39.5 working days** (phase 0: done, 3.5 spent; phase 1: 6.5; phase 2: 10.5; phase 3: 8; phase 4: 6.5;
phase 5: 3.5), of which ≈ 6.5 days of foundations are shared with Bestial Forces and Black Cantrip.
