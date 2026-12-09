# Tasks: Malefic Curses expansion

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Bead**: `wiz-war-pjh.1` (one bead per phase, id in each heading;
children of `wiz-war-pjh.1`). Sizes: S ≤ 1 day, M 1.5 to 2 days, L 3 days. Every PR runs
the phase-4 gates (engine tests, parity, golden hashes, `test:ai-slow`, restore fixtures, scenario suite, LOS
equivalence, `tools/engine-bench.ts` ≤ 3 %), `npm run format`, and updates `docs/architecture/` where it changes a
system.

## Phase 0: transcription and rulings (no engine change) (`wiz-war-pjh.1.1`)

- [ ] **MC-0.1** Transcribe the 43 cards (name, type, range, traits, duration, energy, rules text as printed,
  copies) from the scans into `data/cards/schools/{hexcraft,chaos,draconic}.json` with `expansion: 'malefic-curses'`;
  a second read compares each against its scan. Not loaded by the engine yet. (M, 2 d)
- [ ] **MC-0.2** Rulebook and FAQ: canonical interpretations and citations in `specs/001-wizwar-multiplayer/rules.md`,
  ambiguities in `ambiguities.md`; re-check this spec's mapping table; Owyn answers open questions. (M, 1.5 d)

## Phase 1: foundations (shared with Bestial Forces and Black Cantrip) (`wiz-war-pjh.1.2`)

- [ ] **MC-1.1** `MatchConfig.expansions`, expansion school loading, deck building, random school pool; no change for
  configs without it (golden hashes, restore fixtures). (M, 1.5 d)
- [ ] **MC-1.2** Server `settings.expansions` validation, protocol field and version gate, lobby Expansions toggles and
  school grid, lobby badge, localized strings, e2e. `docs/engine.md`, `replay-persistence.md`. (M, 2 d)
- [ ] **MC-1.3** Block steps `pull`, `move`, `discard` and the `roll` term (`INTERPRETER` 3): schema, validation,
  text, power, editor UI; v2 packs unchanged. `card-creator.md`. (L, 3 d)

## Phase 2: MVP slice, Hexcraft (curses) (`wiz-war-pjh.1.4`)

- [ ] **MC-2.1** `curses.ts`: `CurseDef` table, hooks (start/end turn, move, cast, pick-up, damaged), "any curse"
  guard, `curse` target kind, view; property tests; `docs/engine.md` + new section in `card-creator.md` or a new
  `docs/architecture/expansions.md`. (L, 3 d)
- [ ] **MC-2.2** Hexcraft cards: 6 curses + Counter Curse as table entries, Scourge, Stunning Gaze, Terrify, Flux
  Shield as blocks, scenario test per card. (M, 2 d)
- [ ] **MC-2.3** Flash energy rule (`energy.ts`) and Flash Energy 6; Beguile (bespoke). (M, 1.5 d)
- [ ] **MC-2.4** AI: curse evaluation, flash energy in counter windows; expansion seed set for `test:ai-slow`. (M, 2 d)
- [ ] **MC-2.5** Curse visuals (2D badge, 3D aura, tints), curse sounds, Hexcraft card illustrations (13) and icon;
  Owyn approval batch 1. (M, 2 d agent + ~1.5 h GPU)

**MVP**: Hexcraft playable with the base schools, curses visible and understood by the AI (≈ 20.5 days with phases 0
and 1).

## Phase 3: Chaos (`wiz-war-pjh.1.3`)

- [ ] **MC-3.1** Random energy (rolled from `s.rng`, shown, replay-stable) and the two cards. (S, 1 d)
- [ ] **MC-3.2** Chaos block cards (Claws, Shards, Prismatic Bolt/Storm with `roll`, Nevermind, Second Sight, Yank!)
  and Prismatic Mist (global rule or bespoke). (M, 2 d)
- [ ] **MC-3.3** Bespoke: Dematerialize, Dispelport, Mind Meld. (M, 2 d)
- [ ] **MC-3.4** AI (random energy expectation), FX variants, sounds, 12 illustrations, icon; Owyn batch 2. (M, 2 d)

## Phase 4: Draconic (`wiz-war-pjh.1.5`)

- [ ] **MC-4.1** Table cards (Dragon Scales, Magic Resistance, Regeneration) and block attacks (Bite, Breath, Talons,
  Tail Slap, Winged Strike); Flash Energy 4/5/6; Adrenaline reprint; Treasure Lust. (L, 3 d)
- [ ] **MC-4.2** Summon Drake and Planar Call on the creature system (after BF-1.x in Bestial Forces' tasks), Drake
  model and clips; Owyn: blockout, textured, animated. (L, 3 d + Blender time)
- [ ] **MC-4.3** 12 illustrations, icon, breath/roar sounds; Owyn batch 3. (M, 1.5 d agent + ~1.5 h GPU)

## Phase 5: learning and release (`wiz-war-pjh.1.6`)

- [ ] **MC-5.1** Library expansion filter and school pages, rules-reference sections, Curses tutorial lesson with
  voice lines, `soak:i18n`. (M, 2 d)
- [ ] **MC-5.2** Expansion golden set, restore fixture, 200-game soak, perf report, docs. (M, 1.5 d)

**Total ≈ 39 working days** (phase 0: 3.5, phase 1: 6.5, phase 2: 10.5, phase 3: 7, phase 4: 7.5, phase 5: 3.5), of
which ≈ 6.5 days of foundations are shared with Bestial Forces and Black Cantrip.
