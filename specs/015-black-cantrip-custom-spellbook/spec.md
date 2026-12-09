# Spec: Black Cantrip and the Custom Spellbook rule

**Bead**: `wiz-war-pjh.2` (planning: `wiz-war-1ms`) · **Status**: draft plan, not built · **Plan**: [plan.md](plan.md)
· **Tasks**: [tasks.md](tasks.md) · **Depends on**: the expansion foundations in
[Malefic Curses](../013-malefic-curses/plan.md#foundations-shared-by-all-expansions).

## Summary

- **Black Cantrip**: an alternative to the base game's **White Cantrip** deck (12 cards, `data/cards/schools/cantrip.json`,
  always in the draw deck). A host chooses White, Black or (if the rules allow) both.
- **Custom Spellbook**: an optional rule (listed as deferred in `specs/001-wizwar-multiplayer/ambiguities.md`) in
  which players build their own spell selection instead of the three random or chosen schools.

## Sources and planning caveat

Which product and rulebook hold Black Cantrip and the Custom Spellbook rule, and the Black Cantrip card list, could
not be confirmed: the share was not mounted, no Black Cantrip scans were ever in the repo, and the asset names in git
history only cover the six expansion schools. **BC-0.1** finds the source in `reference/` (cards, rulebooks, FAQ) and
fills the card table; until then the counts below are assumptions (a 12-card deck like White Cantrip).

## User stories

1. **As a host**, I pick the cantrip deck (White, Black, or both if allowed). (P1)
2. **As a host**, I turn on Custom Spellbook; each player then builds their spellbook in the waiting room within the
   rule's limits, with a timer, and the AI builds its own. (P1)
3. **As a player**, I see which cards my opponents could have only as the rule allows (hidden lists stay hidden). (P2)
4. **As a replay viewer or after a restart**, a match with Black Cantrip or custom spellbooks replays and restores. (P1)
5. **As a learner**, the Library and rules reference explain both. (P2)

## Card list (Black Cantrip; to be filled by BC-0.1)

| Card | Copies | What it does | Maps to |
|---|---|---|---|
| *12 cards expected* | 12 | Neutral utility spells, the darker counterparts of White Cantrip | expected mostly B (blocks), some N |

Expected mapping, by analogy with White Cantrip (Around the Corner, Create Wall, Destroy Wall, Dispel, Teleport…,
mostly neutral utility spells, which the blocks already re-express for Create Wall and Destroy Wall): about **8 of
12** on building blocks or tables, **2** needing small new steps, **2** bespoke. Confirmed in BC-0.2.

## Custom Spellbook (to be confirmed by BC-0.1)

Assumed shape (to check against the rulebook): each player chooses a set number of cards or schools to form their
own deck, possibly with copy limits; spells are drawn from the player's own deck instead of the shared one. If the
rule keeps one shared deck built from all players' picks, the engine change is small; if each player has a **personal
deck**, `GameState` gets per-player decks and discard piles (the bigger change, see plan.md).

## Requirements

- **FR-001** `MatchConfig.cantrip?: 'white' | 'black' | 'both'` (absent = white: unchanged); and
  `MatchConfig.options.customSpellbook` with each seat's spellbook in `MatchConfig.spellbooks` (so replays need
  nothing else).
- **FR-002** Spellbook building is validated by the engine (legal cards for the enabled schools and expansions,
  limits) and by the server before the start.
- **FR-003** Spellbooks are private until the match starts and, during the match, hidden as the rule says; replays
  reveal them.
- **FR-004** The AI builds a spellbook from a seeded heuristic (deterministic from the match seed).
- **FR-005** Custom packs: custom cards may go into a spellbook when the match has a pack (open question).
- **FR-006** Localization, original art, approvals as the other expansions.

## Success criteria

- Black Cantrip cards each have a scenario test; base golden hashes unchanged.
- A Custom Spellbook match with 4 seats (2 AI) builds, plays and restores; spellbook building takes under 2 minutes
  for a new player in a usability check, on a phone too.
