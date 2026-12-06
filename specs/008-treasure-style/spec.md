# Feature Specification: Treasure Chest Style

**Feature Branch**: `008-treasure-style`
**Created**: 2026-12-05
**Status**: Implemented
**Tracking**: beads `wiz-war-8ew.5.2` (parent `wiz-war-8ew.5`)
**Precedent**: [002-wizard-appearance-picker](../002-wizard-appearance-picker/spec.md)

## Context

The treasure model is a kit of five chest styles (`data/art/treasure-kit.json`: banded, gilded, runic, strongbox,
hoard; the hoard is carried as a sack). Until now each player's style was a hash of their player id. This feature
lets each player choose their style next to their wizard look.

## User Scenarios

### US1 - Choose my chest (P1)

In the appearance picker (lobby "My wizard" and the waiting room's "Change look"), a "Treasure chest" group offers
the five styles as toggle buttons, and the 3D preview shows the chosen chest beside the miniature. The choice is
saved on the guest profile with the look and survives a reload. Randomise also picks a chest.

**Acceptance**: choosing "hoard" shows the hoard in the preview and the description "…; hoard treasure chest";
after a reload it is still selected.

### US2 - See everyone's chest in the match (P1)

At match start each seat's style is copied into the match config with the look, and stays fixed for the match
even if the player changes it later. AI seats get a stable style from `<matchId>:<seat>`. The 3D board, the 2D
board (top-down renders) and carried treasures (on the carrier's back, the hoard as a sack) show each owner's style.

**Acceptance**: two players choosing hoard and gilded see a hoard and a gilded chest on the 2D board.

### US3 - Old data keeps working (P2)

Profiles, matches and replays from before this feature have no chest: they get the identity's default (the same
hash used before, so old replays look as they did).

## Requirements

- **FR-001** The look gains an optional `chest` field; valid values are exactly `treasure-kit.json` `styles`.
- **FR-002** The server rejects a look with an unknown chest (`server.unknown-appearance-option`) and keeps the
  previous look.
- **FR-003** The chest travels with the look: profile, seat, match config, `GameView.players[].look`.
- **FR-004** Purely cosmetic: rules, legal actions and hidden information never read it.
- **FR-005** Localized (`look.slot.chest`, `chest.<style>`, `look.describeWithChest`), keyboard operable toggle
  buttons with `aria-pressed`, inside a labelled group.
- **FR-006** The Library keeps its own chest-style chips to preview every style.

## Success Criteria

- Engine and server tests cover validation, defaults, persistence, match fixing and AI stability; a client test
  covers replays without a chest; `e2e/look.mjs` picks styles and finds them on the 2D board.
