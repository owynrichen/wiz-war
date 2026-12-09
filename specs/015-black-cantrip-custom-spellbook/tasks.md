# Tasks: Black Cantrip and the Custom Spellbook rule

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Bead**: `wiz-war-pjh.2`. Gates and sizes as in
[Malefic Curses' tasks](../013-malefic-curses/tasks.md). Needs MC-1.1 and MC-1.2 (expansion config and lobby).

## Phase 0: sources (`wiz-war-pjh.2.1`)

- [ ] **BC-0.1** Find the source of Black Cantrip and the Custom Spellbook rule in `reference/`; transcribe the cards
  into `data/cards/schools/black-cantrip.json`; rule summary in `rules.md`; fill the spec's tables. (M, 1.5 d)
- [ ] **BC-0.2** Mapping per card; choose Custom Spellbook option A or B with Owyn. (S, 0.5 d)

## Phase 1: Black Cantrip (MVP slice) (`wiz-war-pjh.2.2`)

- [ ] **BC-1.1** `MatchConfig.cantrip`, deck setup, lobby choice, protocol field. (S, 1 d)
- [ ] **BC-1.2** The 12 cards (blocks, small steps, bespoke), scenario tests. (M, 2 d)
- [ ] **BC-1.3** 12 illustrations, icon, sounds, Library page, rules note, localization; Owyn batch. (M, 1.5 d + ≈ 1 h GPU)

## Phase 2: Custom Spellbook (`wiz-war-pjh.2.3`)

- [ ] **BC-2.1** Engine: `options.customSpellbook`, `MatchConfig.spellbooks`, validation; option B personal decks
  if chosen (parity, golden, restore). (S 1 d for A, L 4 d for B)
- [ ] **BC-2.2** Server `setSpellbook`, privacy, timer and auto-fill, `PROTOCOL_VERSION` bump. (M, 1.5 d)
- [ ] **BC-2.3** Waiting-room Spellbook builder (desktop and phone), presets, import/export, e2e. (L, 3 d)
- [ ] **BC-2.4** AI book-builder and, for B, deck awareness. (M, 1.5 d)
- [ ] **BC-2.5** Library and rules reference, docs (`docs/engine.md`, `replay-persistence.md`), `soak:i18n`. (S, 1 d)

**Total ≈ 15 days with option A, ≈ 18 days with option B** (phase 0: 2, phase 1: 4.5, phase 2: 8 to 11).
