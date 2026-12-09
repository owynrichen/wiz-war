# Plan: Black Cantrip and the Custom Spellbook rule

**Spec**: [spec.md](spec.md) · **Tasks**: [tasks.md](tasks.md) · **Bead**: `wiz-war-pjh.2`

## Black Cantrip

- **Data**: `data/cards/expansions/black-cantrip.json`, `school: 'Black Cantrip'`, once scanned (BC-0.1b). Under the
  working assumption each card shares its White Cantrip implementation by name, so it is data only.
- **Versioning**: only used with Custom Spellbook, so no `RULES_VERSION` bump.
- **Art and audio**: if the cards duplicate White Cantrip, the illustrations are shared (a dark tint and school mark);
  else 12 illustrations (≈ 1 h GPU) and a school icon; Owyn approves as one batch.

## Custom Spellbook (verified: group decks)

The rule (Base p.17) is two **group decks**, which is the draft's option B with two decks instead of one per player:

- **State**: `GameState.decks?: { cards, discard }[]` and `PlayerState.group?: 0 | 1`, absent in standard matches
  (stored matches restore unchanged). Every path that reads `s.deck`/`s.discard` goes through `deckOf(s, pid)` /
  `discardOf(s, pid)`, which return the shared deck when there are no groups: draw, shuffle-when-empty, discard,
  Planar Call's search, and the cards that look at or shuffle the deck. A parity test checks that standard matches
  are identical (golden hashes).
- **Setup**: `setup.ts` builds each group's deck from its cantrip and three drafted schools.
- **View**: deck counts per group; nothing new is revealed.

### Building UI

A **Draft** step in the waiting room after the host locks settings: seats split into two groups (host can adjust),
then the groups pick schools in turns (school cards from the Library, enabled expansions only), with a countdown (`Countdown.tsx`); an unfinished pick is made at random. Phone layout (tabs like the
Workshop). Strings in `en.ui.json`; e2e in `2d-a11y` and `2d-phone`.

### Server and protocol

New lobby messages `setGroups` and `draftSchool` (validated, rate-limited, ≤ 16 KiB payload), public to the table, embedded in
the config at start; `PROTOCOL_VERSION` bump. Stored matches keep the draft in their config.

### AI

A deterministic drafter (`packages/ai`): pick the school that best complements its group (attacks plus counters),
seeded from the match seed; in play, draw expectations use the group deck.

### Mixing with custom packs

With `addToDeck` the pack's cards go into both decks; with `replaceSchool` the pack is a draftable school.

## Testing

Scenario tests for group draws and discards (including Planar Call and deck-shuffling cards); draft property tests (each
school once, three per group; same seed → same AI picks); parity (standard match identical); restore fixture with
groups; e2e draft on phone and desktop.

## Risks

- **Missing scans**: Black Cantrip's list is assumed until Owyn scans or confirms it.
- **Deck paths**: every draw path must go through `deckOf`; parity and golden hashes guard it.
- **Lobby time**: drafting delays starts; a timer and random picks keep matches moving.

## Open questions for Owyn

1. Scan Black Cantrip from the base box, or confirm it duplicates White Cantrip?
2. Group split with three players (assumed 2 + 1, host-adjustable)?
3. Should custom packs be draftable?
