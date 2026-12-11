# Plan: Bestial Forces expansion

**Spec**: [spec.md](spec.md) · **Tasks**: [tasks.md](tasks.md) · **Bead**: `wiz-war-pjh.1`

Reuses the foundations in [Malefic Curses' plan](../013-malefic-curses/plan.md#foundations-shared-by-all-expansions)
(expansion config and lobby, versioning, flash energy, the `pull`/`move`/`discard` steps).

## Mapping summary (verified, BF-0.2)

| Bucket | Entries | Notes |
|---|---|---|
| D / F: reprints and energy | 9 | Adrenaline, Anti-Anti, Negate Neutral, Energy 4/5, Flash Energy 4/5/6 (rule from Malefic Curses), Spiritual Infusion (energy = 1 + Totems) |
| B / B+ / T: building blocks and tables | 12 | new area shape `squareAndAdjacent` (Flame Breath), path range (Tail Slap), `placeAtCaster` (Jorogumo), `rooted` status (Medusa's Gaze, Fearsome Bite at speed 0) |
| K: Totem spirits | 6 | objects with an aura while maintained; Totem counts feed 4 more cards |
| L: relics | 4 | relic carry rule (one relic or one treasure) on top of item blocks |
| S: creatures | 9 | 6 summons (Drake, Totem Spirit, Boggart, Genie, Grendel, Minotaur), Planar Call ×3 |
| N: bespoke | 7 | Magic Resistance, Treasure Lust, Mercy of Quetzalcoatl (heal part), Phoenix Flames, Siren Song, Wrath of Quetzalcoatl (reflect, shared with Ghost Shield), Wrath of the Ancestors (pick-up counter window) |

## New engine concepts

### Creatures (`creatures.ts`)

The largest new system (also used by Malefic Curses' Summon Drake and Planar Call).

```ts
// GameState gains (absent in old states, so stored matches restore unchanged):
creatures?: Creature[];
interface Creature {
  id: string; kind: string /* 'boggart' | 'genie' | … */; owner: PlayerId; at: Square;
  life: number; stun: number; tokens?: number /* if maintained/temporary */; acted?: { moved: number; attacked: boolean };
}
const CREATURES: Record<string, CreatureDef>;   // life, speed, attack (damage, physical/element), traits, special rule key
```

- **Turn**: during its owner's Move and Cast phase, each creature has its own movement points and one attack;
  `listActions` adds `creatureMove` and `creatureAttack` (bounded: one step per action, like wizard movement).
- **Targeting**: a new target kind `creature`; whether wizard-targeting cards may target creatures follows BF-0.2
  (a `targetsCreatures` flag per card, data). Damage, stun, push and teleport helpers accept a creature target.
- **Board**: creatures occupy squares (movement and LOS rules from BF-0.2), and are in `viewFor`.
- **Death and ownership**: removed at 0 life; owner's death removes or frees them per the rules.
- **Protocol**: new action kinds and the `creatures` view field → `PROTOCOL_VERSION` bump; no `RULES_VERSION` bump
  (old action logs never create creatures). Replays record the actions as usual.
- **Blocks**: a `summon` step for player-made cards is out of scope (open question).
- **Client**: creature models in `Board3D` (instanced via `GltfInstances`), 2D tokens, a selection affordance to
  direct a creature, life pips, a "creature turn" hint; keyboard and screen-reader paths like wizard moves.

### Totems (`totems.ts`)

Spirits are created board objects (1 damage or crack destroys them) carrying `data.totem = key`; their auras are table
entries (`TOTEM_AURAS`: `damageTaken`, `freeStep`, `losSector`, `keepTokens`, `enterSectorHarm`, `attackBonus`) applied
while the caster maintains the spirit and stands in its sector (BF-L5). `totemsInPlay(s)` and `totemsMaintainedBy`
feed Feral Strike, Primal Scream, Spiritual Infusion, Summon Totem Spirit and Wrath of the Ancestors. ≈ 2 days.

### Relics

Relic is a trait on item cards. The carry rule (BF-R17: one relic or one treasure; the marker shows in the base) is a
check in pick-up and in steals; the passives are item modifiers (Eye of Horus `noMagicalDamage`, Thor's Hammer
`noLightningDamage`), Hermes' Sandals a once-per-turn roll, Ilmarinen's Astrolabe a reroll hook on `rollDie` and the
Uncluttered Minds rule for its carrier.

### Creature attack spells

A new card type icon `creatureAttack` (shown with the attack icon): a wizard casts it as his attack, or a creature
casts it during its activation as its one attack (BF-R6).

### New statuses

`rooted` (Medusa's Gaze; Fearsome Bite at speed 0), `speedTimed` (Fearsome Bite), relic passives as modifiers.

## Rules interactions with base cards

See [rulings.md](rulings.md). Base "target wizard" cards don't target creatures (BF-L2); creatures can be punched
(BF-R14) and transformed (BF-R15); Teleport, Dispel and Mist Body as in the rulings; relics vs Heavy Items and Deadly
Treasures (a relic is not a treasure for Deadly Treasures).

## AI

- **Action space**: creatures multiply moves. The beam search treats each creature's move and attack as actions in
  the same turn; cap the branching (move creatures toward the nearest enemy or treasure with a greedy pre-step, then
  search attacks), and keep the per-turn time budget.
- **Evaluation**: own creatures add value (life × threat to enemies within reach), enemy creatures subtract it;
  danger maps include creature reach; totems as their modifier value; artifacts through `statOf`.
- **Gates**: `test:ai-slow` with a Bestial seed set; perf budget 15 % over base for creature-heavy positions.

## Art and audio (original only)

| Need | Count | Art PC GPU / agent time | Approval |
|---|---|---|---|
| Card illustrations | 37 (47 minus the three reprints, Energy 4/5 and Flash Energy 4/5/6 reusing energy art, and the other two Planar Calls) | ≈ 4 min each → ≈ 3 h GPU, ≈ 5 h with redos | Owyn per school batch (`art:pick`) |
| School icons | 3 | < 30 min | Owyn |
| Creature models (Drake, Boggart, Genie, Grendel, Minotaur, Totem Spirit), rigged with clips idle, move, attack, hit, die | 6 | Blender MCP ≈ 1.5 d each → ≈ 9 d; renders < 1 h | Owyn per model: blockout, textured, animated |
| Relic models (Eye of Horus, Hermes' Sandals, Astrolabe, Thor's Hammer; `artifact-kit.json`) | 4 | ≈ 0.5 d each | Owyn |
| Totem spirit board objects (6 animal spirits, translucent, idle loop) | 6 | ≈ 0.5 d each → 3 d | Owyn |
| 2D creature tokens (live top-down renders) | 6 | minutes | with the models |
| FX (summon portal, petrify, webs, flame breath, tail slap) | ~6 | ≈ 2 d | Owyn in game |
| Sounds (summon, each creature's attack/hurt/death, spirit created, petrify, dragon roar) | ~25 | ≈ 1 h GPU | Owyn in Library |
| Tutorial voice lines (Creatures lesson) | ~12 | ≈ 15 min GPU | Owyn |

Total ≈ 5 h GPU (images and audio) plus ≈ 17 days of Blender/agent time, the biggest cost of this expansion.

## Tutorial, Library, rules, localization

- Library: a Creatures section (model preview in `LibraryPreview3D`, life/speed/attack, its sounds), Totems and
  Relics topics; Expansions filter from Malefic Curses.
- Rules reference: Creatures, Totems, Relics, rulings.
- Tutorial: optional "Creatures" lesson (summon, move, attack, kill an enemy creature).
- Localization: creature names (`engine/en.creatures.json`), messages, UI; `soak:i18n`; RTL check of creature HUD.

## Match options and versioning

Same as Malefic Curses (`expansions: ['bestial-forces']`); `PROTOCOL_VERSION` bump for creature actions and the view
field; old clients refused for expansion matches; no `RULES_VERSION` bump unless a FAQ erratum changes a base card.

## Testing

Scenario test per card and ruling; creature property tests (a dead creature never acts, ownership after the owner's
death, no two creatures on a square if the rules forbid it); restore fixture with creatures; expansion golden set;
perf baseline for creature-heavy boards (`tools/engine-bench.ts`); e2e: direct a creature by mouse, keyboard and
phone; 3D frame budget with 6 animated creatures on a phone (`docs/perf`).

## Risks

- **Creature system scope** touches targeting, movement, LOS, damage, view, protocol, AI and both renderers; it gets
  its own design review PR before code.
- **Phone performance** with several animated creatures; instancing and LOD from the start.
- **AI branching**; greedy pre-step and caps.
- **Model time**: 6 creatures and 6 spirits at ≈ 12 days of Blender work; can ship with placeholder primitives behind
  a flag (open question).

## Open questions for Owyn

Working assumptions (assumed, pending Owyn) are in [Malefic Curses' spec](../013-malefic-curses/spec.md#working-assumptions-assumed-pending-owyn):
placeholder creature models allowed until art is approved; click the creature then a square; no `summon` step for
player-made packs yet; follow the rulebook literally where the FAQ is silent (rulings.md lists the cases). The creature questions and rulings were answered by Owyn on 2026-12-11 ([creatures-design.md](creatures-design.md),
[rulings.md](rulings.md)); More Summons and Specializations wait for a later bead.
