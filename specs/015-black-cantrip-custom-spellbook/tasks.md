# Tasks: Black Cantrip and the Custom Spellbook rule

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Bead**: `wiz-war-pjh.2`. Gates and sizes as in
[Malefic Curses' tasks](../013-malefic-curses/tasks.md). Needs MC-1.1 and MC-1.2 (expansion config and lobby).

## Phase 0: sources (`wiz-war-pjh.2.1`)

- [x] **BC-0.1** Sources found: Black Cantrip and Custom Spellbook are in the base rulebook (p.3, p.17); the share's
  `cards/Cantrip/` is White Cantrip; the rule is two drafted group decks. (Done 2026-12-09.)
- [ ] **BC-0.1b** Scan or confirm the Black Cantrip cards (needs Owyn's base box); transcribe into
  `data/cards/expansions/black-cantrip.json`. (S, 0.5 d after the scans)
- [x] **BC-0.2** Option chosen by the rule: group decks (B-shaped, two decks). (Done 2026-12-09.)

## Phase 1: Custom Spellbook engine (`wiz-war-pjh.2.2`)

- [ ] **BC-1.1** `deckOf`/`discardOf`, `GameState.decks`, `PlayerState.group`, setup from `MatchConfig.spellbooks`;
  parity and golden; restore fixture. (L, 3 d)
- [ ] **BC-1.2** Black Cantrip data (shares White's implementations) once scanned. (S, 0.5 d)

## Phase 2: draft and release (`wiz-war-pjh.2.3`)

- [ ] **BC-2.1** Server `setGroups`/`draftSchool`, timer and random fill, protocol field. (M, 1.5 d)
- [ ] **BC-2.2** Waiting-room draft UI (desktop and phone), e2e. (M, 2 d)
- [ ] **BC-2.3** AI drafter and group-deck draw expectations. (S, 1 d)
- [ ] **BC-2.4** Library and rules reference, docs (`docs/engine.md`, `replay-persistence.md`), `soak:i18n`. (S, 1 d)

**Total ≈ 9.5 days** (phase 0: 0.5 left; phase 1: 3.5; phase 2: 5.5), down from 15 to 18: Black Cantrip is data only
under the working assumption, and the draft is simpler than free-form spellbook building.
