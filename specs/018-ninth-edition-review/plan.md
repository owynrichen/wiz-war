# Plan: 9th edition options

**Spec**: [spec.md](spec.md) · **Review bead**: `wiz-war-j9cc` (closed) · **Epic**: `wiz-war-420k` "9th edition
options"

Owyn's decisions are in the spec's Decisions section. Six players is parked as `wiz-war-x8pb`.

## Beads

| Bead | Work | Estimate | Depends on |
|---|---|---|---|
| `wiz-war-420k.1` | Fix: a double kill with two players left; the active player cannot win. `RULES_VERSION` 1→2, fixtures (R-17a) | 1 h | — |
| `wiz-war-420k.2` | Option `refillHand`: a 7-card start and a refill to 7 | 2 days | — |
| `wiz-war-420k.3` | Option `treasuresOnLair` | 1 day | — |
| `wiz-war-420k.4` | Option `reattackAfterCounter` | 1.5 days | — |
| `wiz-war-420k.5` | Lobby preset "9th edition feel" | 1 day | .2, .3, .4 |
| `wiz-war-420k.6` | Classic Grimoire: design spec ([019](../019-classic-grimoire/spec.md)) and card mapping, 16 cards (spec §3.3) | 2.5 days | — |
| `wiz-war-420k.7` | Classic Grimoire: expansion plumbing and data | 1 day | .6 |
| `wiz-war-420k.8` | Board cards: Swap Sectors, Trade Lairs, Abolish Portals, Renew Portals | 5 days | .6, .7 |
| `wiz-war-420k.9` | Walls, doors and statuses: Wall of Water, Wall of Shadow, Remove Lock, Shrink, Ugly | 5 days | .6, .7 |
| `wiz-war-420k.10` | Items and attacks: Dagger, Teleport Foe, Drag, Shadowstone | 3.5 days | .6, .7 |
| `wiz-war-420k.11` | Art: card illustrations and the new 3D objects | 4.5 days | .6 |
| `wiz-war-420k.12` | AI scoring hooks and a soak | 2.5 days | .8, .9, .10, .14 |
| `wiz-war-420k.13` | Library, rules reference and localization | 2 days | .8, .9, .10, .14 |
| `wiz-war-420k.14` | Counters and self: Reflection, Heal, Power Run | 3 days | .6, .7 |

The Grimoire beads' estimates and dependencies are now kept in [019's plan](../019-classic-grimoire/plan.md).

The total is about 1 week for the options, the preset and the fix, plus about 4.5 weeks for the 16-card Grimoire
(revised 2026-12-13: assumed card text, spec §3.2).

## Rules for every bead

- Options default to off and are stored in `OptionalRules`, so replays and golden fixtures don't change. Each option
  adds a replay fixture.
- Only `.1` bumps `RULES_VERSION` ([change-safety.md](../../docs/architecture/change-safety.md), G6).
- Player-visible text is localized. Update [engine.md](../../docs/engine.md),
  [settings.md](../../docs/architecture/settings.md) and [expansions.md](../../docs/architecture/expansions.md) as
  each bead touches them.
- Grimoire wording is our own. No 5th or 9th edition card text goes into the repo. The BGG pages and their extraction
  stay on the art share.

## Not planned

- A full "9th edition rules" ruleset; the edge-wall die roll on Rotate Sector; terrain hit points (spec §4).
