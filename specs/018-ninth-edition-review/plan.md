# Plan: 9th edition review

**Spec**: [spec.md](spec.md) · **Bead**: `wiz-war-j9cc`

Nothing gets built until Owyn has answered the open questions in the spec. No implementation beads exist yet. The
beads listed below are proposals, to be filed under an epic once the phases are agreed.

## Phase 0: finish the review (docs only)

- Owyn saves the two BGG threads to `wiz-war-art/reference/9th_edition/cards/`. We then redo spec §3 against the full
  card list and the 5th-to-9th difference list (our own words, card names only).
- Check R-07a (a random-move bump into terrain), R-11 (walls on a rotated edge) and R-17a (a double kill with two
  players left) against the engine, and record the findings in a rulings note.
- Proposed bead: *9e review: card pass with the BGG lists, plus the three engine checks* (P3, about 1 day).

## Phase 1: clarifications (only if the engine is silent or wrong)

- R-07a, R-11, R-17a as rulings and tests. Bump `RULES_VERSION` and refresh the restore fixtures and golden digests
  only if a stored log replays differently ([change-safety.md](../../docs/architecture/change-safety.md), G6).
- Proposed bead: *Rules clarifications from the 9e review* (P3, 1-2 days).

## Phase 2: "9th edition feel" match options

New `OptionalRules` fields, all off by default, so `RULES_VERSION`, replays and golden fixtures stay as they are:

| Field | Rule | Estimate |
|---|---|---|
| `refillHand` | refill to 7 at the end of the turn, and deal 7 at the start | 2 days |
| `treasuresOnLair` | both treasures start on the home base | 1 day |
| `reattackAfterCounter` | another attack allowed after a fully countered one | 1-2 days |
| lobby preset | switches on Heavy Items, Permanent Creations and the three options above | 1 day |

Each option needs: engine tests, one replay fixture, AI tuning and a soak run (`ai.md`), Library and rules-reference
text (`en.ui.json` and `en.library.json`, localized), and an update to the optional-rules section of
[engine.md](../../docs/engine.md) and [settings.md](../../docs/architecture/settings.md) if settings change.
Proposed beads: one per option, plus the preset (P3, about 1 week in total).

## Phase 3 (optional): Classic Grimoire cards

A new `expansions` entry with about 10 cards of our own design: Swap Sectors, Shrink, Wall of Water, Illusion Wall,
Wall of Shadow, Throwing Star, Dagger, Remove Lock, Jam Lock and Granite Cube. Use a spec-kit spec of its own (`019-…`), as
[013](../013-malefic-curses/plan.md) did: a mapping table (blocks, tables, bespoke), art through the wizwar-* skills,
Library text, and the AI hooks. Update [expansions.md](../../docs/architecture/expansions.md). About 2-3 weeks.

## Phase 4 (optional, later): six players

A sixth sector (data and art for both sides), 5- and 6-player layouts and portal sets, lobby, seating, camera and HUD,
and a check of AI performance at 6 players. A spec of its own. About 2-3 weeks.

## Not planned

- A full "9th edition rules" ruleset (number cards, d6 durations, one deck with no schools): see spec R-01, R-05 and R-20.
- The 9th edition terrain hit points, in place of our cracks (R-13).
