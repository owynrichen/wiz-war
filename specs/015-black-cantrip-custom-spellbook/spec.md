# Spec: Black Cantrip and the Custom Spellbook rule

**Bead**: `wiz-war-pjh.2` (planning: `wiz-war-1ms`, verification: `wiz-war-pjh.2.1`) · **Status**: built (2026-12-10) · **Plan**: [plan.md](plan.md) · **Tasks**: [tasks.md](tasks.md)
· **Depends on**: the expansion foundations in
[Malefic Curses](../013-malefic-curses/plan.md#foundations-shared-by-all-expansions).

## Summary

Both come from the **base game** (`rules/Wizwar-base-rules.v1.12.pdf`), not an expansion:

- **Black Cantrip** is the base box's second division of the cantrip school. The standard game uses only White Cantrip
  and returns Black Cantrip to the box during setup (Base p.3); Black Cantrip is used only with the **Custom
  Spellbook** optional rule (Base p.3, p.17).
- **Custom Spellbook** (Base p.17, optional rule): before building the Magic deck, the players split into **two
  groups**; each group takes one cantrip school, then the groups take turns drafting schools until each has three more;
  each group shuffles its own deck. During the game a player draws from, and discards to, only the deck his group built.
  (Example in the rulebook: White Cantrip + Alchemy + Mentalism + Thaumaturgy against Black Cantrip + Conjuring +
  Elemental + Mutation.) Giant Book of Spells excludes Black Cantrip (Base p.17).

## Sources and what is missing

- The `cards/Cantrip/` scan folder holds **12 cards** (Around the Corner, Create Wall, Destroy Wall, Dispel, Drop
  Object, Energy 6, Full Shield, Large Rock, Negate Neutral, Pick Lock, Rotate Sector, Zot!), the same list as
  `data/cards/schools/cantrip.json`: it is **White Cantrip**. There are **no Black Cantrip scans** on the share.
- So the Black Cantrip card list is still unverified. The working assumption (pending Owyn, who has the base box) is
  that Black Cantrip is a 12-card duplicate of White Cantrip with a different school mark, so that both draft groups
  get the core utility spells. **BC-0.1b**: scan the Black Cantrip cards from the box (or confirm they match White) and
  transcribe them.

## User stories

1. **As a host**, I turn on Custom Spellbook; the seats split into two groups, each group gets one cantrip school, and
   the groups draft three schools each in turns with a timer; the AI drafts for AI seats. (P1)
2. **As a player**, I draw from and discard to my group's deck; I can see which schools each group drafted. (P1)
3. **As a replay viewer or after a restart**, a Custom Spellbook match replays and restores. (P1)
4. **As a learner**, the Library and rules reference explain the rule and Black Cantrip. (P2)

## Card list (Black Cantrip; pending scans)

| Card | Copies | Maps to |
|---|---|---|
| *assumed*: the 12 White Cantrip cards | 12 | D (data only: each shares its White Cantrip implementation by name) |

If the scans show different cards, BC-0.2 maps them like the other expansions.

## Requirements

- **FR-001** `MatchConfig.options.customSpellbook` with the groups and drafted schools in `MatchConfig.spellbooks`
  (`{ groups: [{ seats, cantrip, schools }] }`), so replays need nothing else; absent = the standard game (unchanged).
- **FR-002** Drafting is validated by the server (each school once, three per group, enabled expansions only) and the
  engine (setup).
- **FR-003** Each group's deck and discard pile are separate; cards that draw, search, shuffle or look at "the Magic
  deck" use the acting player's group deck.
- **FR-004** The AI drafts from a seeded heuristic (deterministic from the match seed).
- **FR-005** Player-made packs: a pack added to the deck goes into both groups' decks; a pack replacing a school is
  draftable as one school (assumed, pending Owyn).
- **FR-006** Localization, original art, approvals as the other expansions.

## Working assumptions (assumed, pending Owyn)

1. Black Cantrip duplicates White Cantrip (confirmed by Owyn, 2026-12-10).
2. With two players each is one group; with three, the host chooses the split (default 2 + 1); with four, 2 + 2.
3. Groups are only for decks: victory stays individual (the rulebook says nothing about team play).

## Success criteria

- A Custom Spellbook match with 4 seats (2 AI) drafts, plays and restores; drafting takes under 2 minutes, on a phone
  too. Base golden hashes unchanged.

## As built (2026-12-10)

- Engine: `MatchConfig.spellbooks`, `GameState.groupDecks`, `PlayerState.group`, `CardInstance.group`; `drawCards`
  refills a group deck from that group's discards; `viewFor` shows only `groupDeckSizes`. A player-made pack added to
  the deck is split between the two decks.
- Server: `settings.spellbook` (groups per seat, alternating by default; picks), the `draft` message (protocol 3); AI
  groups pick at once (`draftSchool` in `packages/ai`); the AI finishes an unfinished draft at start (no timer: confirmed by Owyn 2026-12-10).
- Waiting room: a Custom Spellbook section (switch groups, pick on your group's turn); the normal school choice hides.
