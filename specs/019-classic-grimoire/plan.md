# Plan: Classic Grimoire

**Spec**: [spec.md](spec.md) · **Epic**: `wiz-war-420k` · **Design bead**: `wiz-war-420k.6`

Owyn answered the spec's questions on 2026-12-13, and building has started.

| Bead | Work | Estimate | Depends on |
|---|---|---|---|
| `wiz-war-420k.7` | Plumbing: the `classic-grimoire` expansion entry, `grimoire.json` (16 entries, 24 copies), the on-demand chunk, the lobby, `en.grimoire.json`, the base hooks behind absent fields (`board.closedSeams`, `Edge.unlocked`, the `'shadow'` overlay), and `PROTOCOL_VERSION` 5 → 6 | 1.5 days | .6 |
| `wiz-war-420k.8` | Board: Swap Sectors (and a shared `moveSectorContents` with Rotate Sector, checking creatures and hexes), Trade Lairs, Abolish Portals, Renew Portals | 5 days | .7 |
| `wiz-war-420k.9` | Walls, doors and statuses: Wall of Water, Wall of Shadow, Remove Lock, Shrink, Ugly | 4.5 days | .7 |
| `wiz-war-420k.10` | Items and attacks: Dagger, Teleport Foe, Drag, Shadowstone | 3 days | .7 |
| `wiz-war-420k.14` | Counters and self: Reflection, Heal, Power Run | 3.5 days | .7 |
| `wiz-war-420k.11` | Art and sound: 16 illustrations, `edge-shadow`, `item-dagger`, `item-shadowstone`, the VFX and about 10 sound cues | 4.5 days | .6 |
| `wiz-war-420k.12` | AI: per-card scoring (spec §2), Grimoire golden games (alone, mixed, both expansions, Custom Spellbook, the 9th edition preset), an expansion soak within 15 % | 3 days | .8, .9, .10, .14 |
| `wiz-war-420k.16` | The 9th edition deck match option (spec §7): the deck list, `MatchConfig.deck`, the waiting room, the Library filter, the AI soak, golden games, the e2e | 2.5 days | .8, .9, .10, .14 |
| `wiz-war-420k.13` | Library (`library.cg.*`), the rules reference section (`rules.grimoire.*`), localization, pseudo and RTL soaks, and an expansions e2e with the Grimoire | 2 days | .8, .9, .10, .14 |

The total is about 29.5 days of build time after this design (it was about 4.5 weeks before). Each card bead ships its
engine rule tests, its data, and its card text in English.

## Rules for every bead

- A match without `classic-grimoire` stays the same, hash for hash. `RULES_VERSION` stays 2.
- Every new field of the state is absent unless a Grimoire card sets it.
- Grimoire wording is our own (spec §2). No 5th or 9th edition card text goes into the repo.
- Update [expansions.md](../../docs/architecture/expansions.md), [engine.md](../../docs/engine.md) and
  [ai.md](../../docs/architecture/ai.md) as each bead touches them.
