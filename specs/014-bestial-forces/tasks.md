# Tasks: Bestial Forces expansion

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Bead**: `wiz-war-pjh.1`. Gates and sizes as in
[Malefic Curses' tasks](../013-malefic-curses/tasks.md). Needs MC-1.1 to MC-1.3 (foundations) and MC-2.3 (flash
energy) first; MC-3.3's post-damage counter window and MC-4.2's reflect are reused.

## Phase 0: transcription and rulings (`wiz-war-pjh.1.7`)

- [x] **BF-0.1** Transcribe the 47 entries into `data/cards/expansions/{draconic,totem,mythology}.json`
  (`expansion: 'bestial-forces'`). (Done 2026-12-09.)
- [x] **BF-0.2** Rulebook and FAQ rulings in [rulings.md](rulings.md); mapping re-checked. (Done 2026-12-09.)

## Phase 1: creatures (`wiz-war-pjh.1.8`)

- [x] **BF-1.1** Design review PR ([creatures-design.md](creatures-design.md), approved by Owyn 2026-12-11): `docs/architecture/expansions.md` creature section (state, activation, attacks,
  targeting, view, protocol), Mermaid validated. (S, 1 d)
- [x] **BF-1.2** Engine: `creatures.ts`, summoning (BF-R4), activation for 2 movement points, `creatureMove`/
  `creatureAttack`, creature attack spells, targeting, damage/stun/punch, death and ownership, view, protocol;
  property tests; restore fixture. (L, 3 d)
- [x] **BF-1.3** Client: placeholder creature models and 2D tokens, click-creature-then-square interaction (mouse,
  keyboard, phone), life dial, localized strings, e2e. (L, 3 d)
- [x] **BF-1.4** AI: creature actions with a greedy pre-step, evaluation, `test:ai-slow` Bestial seeds, perf. (L, 3 d)

Phase 1 landed 2026-12-11 with a test creature (no Bestial school is ready yet). The parts that need a playable
school move to BF-2.5: the restore fixture with creatures, the e2e (mouse, keyboard, phone), the Bestial AI seed set
and the creature perf baseline. The rest of the cards that name creatures: `wiz-war-pjh.1.19`.

## Phase 2: MVP slice, Mythology (`wiz-war-pjh.1.9`)

- [x] **BF-2.1** Summon Boggart, Genie, Grendel, Minotaur and Planar Call (creature table entries + bespoke rules). (L, 3 d)
- [x] **BF-2.2** Relic rule and the 4 relics; block cards (Embrace of Jorogumo, Medusa's Gaze, Zeus' Fury); Energy 4/5. (M, 2 d)
- [x] **BF-2.3** Bespoke: Mercy of Quetzalcoatl, Phoenix Flames, Siren Song, Wrath of Quetzalcoatl. (L, 3 d)
- [x] **BF-2.4** 4 creature models with clips, 4 relic models, Mythology illustrations (13), icon, sounds; Owyn
  approvals. (≈ 8 d Blender/agent + ≈ 2 h GPU) Approved by Owyn 2026-12-16 (manifest; wiz-war-pjh.1.23, pjh.1.24).

- [x] **BF-2.5** With Mythology ready: restore fixture with creatures mid-activation, e2e directing a creature
  (mouse, keyboard, phone), the Bestial seed set in `test:ai-slow`, expansion soak and AI perf with creatures. (M, 1.5 d)

Mythology playable 2026-12-11 with stand-in models (BF-2.4 art follows from the art workflow; implementation
choices R-M1..R-M6 in rulings.md).

**MVP**: Mythology playable with summons and relics (≈ 29 days after the Malefic foundations, including art).

## Phase 3: Totem (`wiz-war-pjh.1.10`)

- [x] **BF-3.1** `totems.ts`: 6 spirit objects and auras, Totem counts, Spiritual Infusion, Summon Totem Spirit,
  Feral Strike, Primal Scream, Wrath of the Ancestors; reprints. (L, 3 d)
- [x] **BF-3.2** AI Totem values; 6 spirit models, Totem Spirit creature model, 9 illustrations, icon, sounds; Owyn.
  (≈ 6 d agent + ≈ 1.5 h GPU) Approved by Owyn 2026-12-16 (manifest; wiz-war-pjh.1.23, pjh.1.24).

## Phase 4: Draconic (`wiz-war-pjh.1.11`)

- [x] **BF-4.1** Block and table cards (Dragon Scales, Fearsome Bite, Flame Breath, Raking Talons, Regeneration, Tail
  Slap, Winged Strike), Flash Energy 4/5/6, Adrenaline reprint; bespoke Magic Resistance, Treasure Lust. (L, 3 d)
- [x] **BF-4.2** Summon Drake (guard and pick-up counter summon), Drake model and clips, 11 illustrations, icon,
  sounds; Owyn. (≈ 4 d agent + ≈ 1.5 h GPU) Approved by Owyn 2026-12-16 (manifest; wiz-war-pjh.1.23, pjh.1.24).

## Phase 5: learning and release (`wiz-war-pjh.1.12`)

- [x] **BF-5.1** Library (creatures with 3D preview, totems, artifacts), rules reference, Creatures tutorial lesson
  with voice, `soak:i18n`. (M, 2.5 d)
- [x] **BF-5.2** Expansion golden set, restore fixtures, 200-game soak, phone 3D perf, docs. (M, 1.5 d)

**Total ≈ 48.5 working days** (phase 0: done; phase 1: 10; phase 2: 16; phase 3: 9; phase 4: 7; phase 5: 4), of which
≈ 21 days are Blender and art work that can run beside engine work (one GPU job at a time).
