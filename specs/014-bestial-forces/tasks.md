# Tasks: Bestial Forces expansion

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Bead**: `wiz-war-pjh.1`. Gates and sizes as in
[Malefic Curses' tasks](../013-malefic-curses/tasks.md). Needs MC-1.1 to MC-1.3 (foundations) and MC-2.3 (flash
energy) first.

## Phase 0: transcription and rulings (`wiz-war-pjh.1.7`)

- [ ] **BF-0.1** Transcribe the 47 cards into `data/cards/schools/{totem,mythology,necromancy}.json`
  (`expansion: 'bestial-forces'`), second read against the scans. (M, 2 d)
- [ ] **BF-0.2** Rulebook and FAQ: creatures, totems, artifacts into `rules.md`/`ambiguities.md`; re-check the mapping;
  Owyn's answers. (M, 1.5 d)

## Phase 1: creatures (also unblocks Summon Drake) (`wiz-war-pjh.1.8`)

- [ ] **BF-1.1** Design review PR: `docs/architecture/expansions.md` creature section (state, actions, targeting,
  view, protocol), Mermaid validated. (S, 1 d)
- [ ] **BF-1.2** Engine: `creatures.ts`, state field, `creatureMove`/`creatureAttack`, targeting, damage/stun/push,
  death and ownership, view, `PROTOCOL_VERSION` bump; property tests; restore fixture. (L, 3 d)
- [ ] **BF-1.3** Client: placeholder creature models and 2D tokens, direct-a-creature interaction (mouse, keyboard,
  phone), life pips, localized strings, e2e. (L, 3 d)
- [ ] **BF-1.4** AI: creature actions with a greedy pre-step, evaluation, `test:ai-slow` Bestial seeds, perf. (L, 3 d)

## Phase 2: MVP slice, Mythology (`wiz-war-pjh.1.9`)

- [ ] **BF-2.1** Summon Boggart, Genie, Grendel, Minotaur and Planar Call (creature table entries). (M, 1.5 d)
- [ ] **BF-2.2** Artifacts (item blocks) and block cards (Mercy/Wrath of Quetzalcoatl, Siren Song, Spirit Song,
  Zeus' Fury), Energy 4/5. (M, 1.5 d)
- [ ] **BF-2.3** Bespoke: Ilmarien's Astrolabe, Embrace of Jorogumo, Medusa's Gaze (`petrified`), Phoenix Flames. (L, 3 d)
- [ ] **BF-2.4** 4 creature models with clips, 4 artifact models, Mythology illustrations (16), icon, sounds; Owyn
  approvals. (≈ 8 d Blender/agent + ≈ 2 h GPU)

**MVP**: Mythology playable with summons and artifacts (≈ 27.5 days after the Malefic foundations, including art).

## Phase 3: Totem (`wiz-war-pjh.1.10`)

- [ ] **BF-3.1** Totem bond (`totems.ts`, `TOTEM_MODS`), 6 spirits, Spiritual Infusion, Summon Totem Spirit; reprints;
  Feral Strike, Primal Scream, Wrath of the Ancestors. (L, 3 d)
- [ ] **BF-3.2** AI totem values; 6 spirit auras, Totem Spirit creature model, 11 illustrations, icon, sounds; Owyn.
  (≈ 6 d agent + ≈ 1.5 h GPU)

## Phase 4: Necromancy (`wiz-war-pjh.1.11`)

- [ ] **BF-4.1** Skull Servant, Boneyard (creature + board object), Delay Death (`deathDelayed`), table cards (Bone
  Armor, Cloak of Shadows, Enervate), block cards, Flash Energy 4/5. (L, 3 d)
- [ ] **BF-4.2** Skull Servant model, Boneyard prop, FX, 11 illustrations, icon, sounds; Owyn. (≈ 3.5 d agent + ≈ 1.5 h GPU)

## Phase 5: learning and release (`wiz-war-pjh.1.12`)

- [ ] **BF-5.1** Library (creatures with 3D preview, totems, artifacts), rules reference, Creatures tutorial lesson
  with voice, `soak:i18n`. (M, 2.5 d)
- [ ] **BF-5.2** Expansion golden set, restore fixtures, 200-game soak, phone 3D perf, docs. (M, 1.5 d)

**Total ≈ 47 working days** (phase 0: 3.5, phase 1: 10, phase 2: 14, phase 3: 9, phase 4: 6.5, phase 5: 4), of which
≈ 21 days are Blender and art work that can run beside engine work (one GPU job at a time).
