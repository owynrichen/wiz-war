# Tasks: Card Workshop improvements

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Bead**: `wiz-war-1ve4`. Approved 2026-12-12; phase beads:
WS-1 `wiz-war-1ve4.2`, WS-2 `.3`, WS-3 `.4`, WS-4 `.5`, WS-5 `.6`; art `wiz-war-1ve4.1`.

## Phase 0: the stalled AI (`wiz-war-6hqg`)

- [x] **WS-0.1** The AI takes its turn in "Try it" (the effect cleared its own timeout); refused or missing AI moves
  fall back to the last legal action; worker load errors and a 20 s silence stop the sandbox visibly. Unit test with
  a cloned, a block and an expansion card; e2e cast, AI turn, cast again for 3 cycles (2D, 3D, phone). (PR #181)

## Phase 1: "Try it" as a test bench (`wiz-war-1ve4.2`, done)

Built: set-ups in a lazy dialog (where you start, energy, the Speedstone for speed; "choose the target" is the game's
own targeting, with the wizard placed in range); the result panel freezes when the caster's turn ends; errors show
with Reset and Copy details. The e2e forced-worker-failure check is left to WS-5.1.

- [x] **WS-1.1** Result panel: diff before and after a cast (damage, healing, statuses, objects, edges, cards, energy,
  counters), localized lines, Chronicle highlight, live region, phone bottom sheet. (M, 2 d)
- [x] **WS-1.2** Reset and Cast again controls. (S, 0.5 d)
- [x] **WS-1.3** Set-ups: adjacent, in line of sight, far, behind a wall; choose the target; give energy and speed.
  (M, 1 d)
- [x] **WS-1.4** Quick AI (400 ms budget, 150 ms pacing) and "Skip their turn". (S, 0.5 d)
- [x] **WS-1.5** One error surface with "Copy details"; e2e forces a worker failure. (S, 0.5 d)

## Phase 2: the `fx` data (`wiz-war-1ve4.3`, done)

Built: `custom/fx.ts` (12 effects, 16-colour palette or `#rrggbb`, 16 cast and 23 impact sounds plus silent, 10
markers), interpreter 5, `cardFx.ts` (`playsAs`: a bolt flies as fire, water or lightning by its colour). A projectile's
impact keeps its painted family's sound in 3D; the chosen impact sound plays for the other effects.

- [x] **WS-2.1** `packages/engine/src/custom/fx.ts` closed lists; `CustomCard.fx`; validation and issue texts. (S, 1 d)
- [x] **WS-2.2** Interpreter 5 (`needsV5`), old-server refusal test, old-client fallback test. (S, 0.5 d)
- [x] **WS-2.3** `spellCues` and `soundsFor` read `def.fx`, then the clone's base, then defaults; unit tests. (S, 1 d)

## Phase 3: pickers and preview (`wiz-war-1ve4.4`)

Built: the "In play" section and the grouped art picker in one lazy chunk; "Play effect" plays the card on a small 2D
board beside the card preview (WS-3.2: 2D; a 3D vignette is left for later, the sandbox plays it in 3D).

- [x] **WS-3.1** "In play" section (lazy `FxPicker`): effect, colour palette plus free picker with contrast and
  colour-blind warnings, cast and impact (or silent) sounds with play. (M, 2 d)
- [x] **WS-3.2** "Play effect" preview on the card preview (2D and 3D), reduced motion still. (M, 1.5 d) 2D and 3D done (wiz-war-1ve4.8).
- [x] **WS-3.3** Phone layout, axe, RTL, `soak:i18n`. (S, 0.5 d)
- [x] **WS-3.4** Art picker grouped by effect; picking an effect suggests its illustrations (stand-ins until
  `wiz-war-1ve4.1`). (S, 1 d)

## Phase 4: board markers (`wiz-war-1ve4.5`, done)

Built: `cardMarkers` (cardFx.ts) finds each object and hex a player-made card left and its global effect; the 2D
board draws the chosen painted rune in the card's colour (`CardMarkers2D`) and the 3D table lays it on the square
(`CardMarkers` in Board3D.tsx); a global effect's chosen tint replaces the default wash. Markers stay still (no
motion to reduce).

- [x] **WS-4.1** Marker choice for created objects and hexes (2D `Board.tsx`, 3D). (M, 1.5 d)
- [x] **WS-4.2** Global effect: the author picks its marker and wash tint. (S, 1 d)

## Phase 5: verification (`wiz-war-1ve4.6`, done)

Built: `packs.test.ts` (an interpreter-5 pack through a match, every player's card definitions and the replay),
`cardFx.test.ts` (a match's or replay's pack brings the look), the workshop e2e forces the opponent's worker to fail
(its own message, Reset starts a new worker). An older client ignores `fx` (it never validated unknown fields) and an
older server refuses interpreter 5. Budgets: Workshop 13.4 of 13.5 KB, the new chunks in their own lines.

- [x] **WS-5.1** e2e: a pack with every choice, played by two players and in a replay; old-client fallback. (M, 1 d)
- [x] **WS-5.2** Budgets (`wiz-war-czh.30`), `card-creator.md` and `audio.md` updated, Library check. (S, 0.5 d)
