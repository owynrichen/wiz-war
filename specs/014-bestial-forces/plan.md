# Plan: Bestial Forces expansion

**Spec**: [spec.md](spec.md) · **Tasks**: [tasks.md](tasks.md) · **Bead**: `wiz-war-pjh.1`

Reuses the foundations in [Malefic Curses' plan](../013-malefic-curses/plan.md#foundations-shared-by-all-expansions)
(expansion config and lobby, versioning, flash energy, the `pull`/`move`/`discard` steps).

## Mapping summary (provisional until BF-0.2)

| Bucket | Cards | Notes |
|---|---|---|
| D: data only | 4 | Anti-Anti, Negate Neutral (reprints), Energy 4, Energy 5 |
| B / B+: building blocks | 14 | Siren Song and Yank! need the `pull` step from MC-1.3 |
| T / I: tables and item blocks | 6 | Eye of Horus, Hermes' Sandals, Thor's Hammer (items); Bone Armor, Cloak of Shadows, Enervate |
| K: totem bond (new) | 7 | 6 spirits, Spiritual Infusion |
| F: flash energy (from Malefic Curses) | 2 | Flash Energy 4, 5 |
| S: creatures (new) | 9 | Summon Boggart, Genie, Grendel, Minotaur, Totem Spirit, Skull Servant, Boneyard, Planar Call (Totem, Mythology) |
| N: bespoke | 5 | Ilmarien's Astrolabe, Embrace of Jorogumo, Medusa's Gaze, Phoenix Flames, Delay Death |

About **24 of 47** (51 %) use existing systems, **18** need the new creature or totem systems (or flash energy), and
**5** need one-off code.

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

### Totem bond (`totems.ts`)

A totem spirit is a status effect with `data.totem = key`, at most one per wizard (a new bond replaces the old, per
the rules). Its numbers are modifier-table entries (`TOTEM_MODS`, read by `statOf` like `FORM_MODS`), its abilities
status-table entries. Spiritual Infusion acts on the bonded spirit. Small: ≈ 1.5 days.

### Artifacts

Item blocks (phase 4.7) cover passive modifiers and up to two uses; Eye of Horus, Hermes' Sandals and Thor's Hammer
are item-block cards. Ilmarien's Astrolabe is bespoke if its ability is a trigger (decision 3: no "while carried,
react to X" in blocks).

### New statuses

`petrified` (Medusa's Gaze), `webbed` (Jorogumo), `deathDelayed` (Delay Death) join `statuses.ts`; the last two need
hooks in `damageWizard` and the death path (bespoke).

## Rules interactions with base cards (to confirm in BF-0.2)

Creature vs: Fireball, Lightning Bolt's path, Globe of Pain area, Rosebush/Thornbush squares, doors (creatures open
doors?), Teleport, Dispel (is a summon dispellable?), Flood/Fog/Gravity, Mist Body. Totems vs forms and Strength.
Artifacts vs Fire (Magic Stone trait), Heavy Items, Deadly Treasures, Treasure Hunters (creatures carrying treasure?).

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
| Card illustrations | 38 (47 minus the two reprints, Energy 4/5 and Flash Energy 4/5 reusing energy art, and the two Planar Calls and Yank! shared with Malefic Curses) | ≈ 4 min each → ≈ 3 h GPU, ≈ 5 h with redos | Owyn per school batch (`art:pick`) |
| School icons | 3 | < 30 min | Owyn |
| Creature models (Boggart, Genie, Grendel, Minotaur, Skull Servant, Totem Spirit), rigged with clips idle, move, attack, hit, die | 6 | Blender MCP ≈ 1.5 d each → ≈ 9 d; renders < 1 h | Owyn per model: blockout, textured, animated |
| Boneyard prop (board object) | 1 | ≈ 0.5 d | Owyn |
| Artifact models (Eye of Horus, Hermes' Sandals, Astrolabe, Thor's Hammer; `artifact-kit.json`) | 4 | ≈ 0.5 d each | Owyn |
| Totem spirit auras (6 animal spirits, translucent, idle loop) | 6 | ≈ 0.5 d each → 3 d | Owyn |
| 2D creature tokens (live top-down renders) | 6 | minutes | with the models |
| FX (summon portal, petrify, webs, drain-life beam, spectral hand) | ~6 | ≈ 2 d | Owyn in game |
| Sounds (summon, each creature's attack/hurt/death, totem bond, petrify, bones) | ~25 | ≈ 1 h GPU | Owyn in Library |
| Tutorial voice lines (Creatures lesson) | ~12 | ≈ 15 min GPU | Owyn |

Total ≈ 5 h GPU (images and audio) plus ≈ 17 days of Blender/agent time, the biggest cost of this expansion.

## Tutorial, Library, rules, localization

- Library: a Creatures section (model preview in `LibraryPreview3D`, life/speed/attack, its sounds), Totems and
  Artifacts topics; Expansions filter from Malefic Curses.
- Rules reference: Creatures, Totems, Artifacts, FAQ rulings.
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

1. May creatures ship with placeholder models first (gameplay before art), or must art be approved first?
2. Creature direction UX: click the creature then its square (like the wizard), or a separate "creature phase"?
3. Should player-made packs get a `summon` step with a fixed creature roster?
4. Totem spirits: an aura on the wizard, or a small companion model following them?
5. Rule calls the FAQ leaves open (e.g. do creature kills score?) — follow the rulebook literally or decide per case?
