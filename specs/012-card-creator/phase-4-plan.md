# Phase 4 plan: composable passives, statuses, items and area blocks

**Bead**: `wiz-war-830.7.11.5` · **Status**: plan only (Owyn, 2026-12-07), nothing built · **Parent**: [plan.md](plan.md)
(architecture decision 3), [data-model.md](data-model.md), [tasks.md](tasks.md) phase 4.

Phase 4 makes the rules that are hard-coded by card key (a passive item's bonus, a status like Strength, a form's
restrictions) into **data the rules look up**, so building-block cards can use them, and adds **item** and **area**
blocks. The base game must behave identically at every step.

## Open questions for Owyn

1. **Scope of forms.** Forms (Golem, Werewolf, Slime, Gnome, Big Man, Mist Body) touch about 25 call sites with
   unusual rules (walking through doors, no casting, punch damage). Proposal: phase 4 moves their *numbers* (speed,
   punch damage, damage reduction) into the modifier table, but custom cards can't create forms; forms stay
   bespoke. OK?
2. **Global effects** (Flood, Gravity, Fog) change the whole board. Proposal: not available to blocks in phase 4.
3. **Item blocks.** Proposal: custom items may have passive modifiers (speed, hand limit, damage taken, damage
   dealt, immunity to one element) and up to two active uses built from the existing steps; no "while carried,
   react to X" triggers (Fire Cloak style) in phase 4.
4. **Area targets.** Proposal: three shapes: every wizard in line of sight, every wizard next to you, every wizard
   in your sector. Area attacks follow the existing rules (`mods.area`: Shield-type counters may answer, Full
   Shield may not). OK?
5. **`RULES_VERSION`.** Proposal: refactor PRs keep it (behaviour unchanged, proven by the gates below); the PR that
   adds new *capabilities* for custom cards bumps `INTERPRETER` (custom cards only) but not `RULES_VERSION`.
6. **Perf budget.** Proposal: at most +3 % on the AI benchmark (`test:ai-slow` timings) and the LOS equivalence
   bench; any PR above that is held.

## Inventory: hard-coded passive checks (at `origin/main`, 2026-12-07)

Lines are from `packages/engine/src/`. "Kind" is where each lands in the target design.

### Items carried (counted by card key)

| Check | Where | Rule | Kind |
|---|---|---|---|
| `speedstone` | `rules.ts:54` `baseSpeed` | +1 speed each | modifier `speed +1` |
| `brainstone` | `rules.ts:58` `handLimit` | +2 hand limit each | modifier `handLimit +2` |
| `bloodshard` | `rules.ts:427` `damageWizard` | −1 damage taken each | modifier `damageTaken −1` |
| `powerstone` | `engine.ts:64` `energyValueOf` | +1 to the energy of spells | modifier `spellEnergy +1` |
| `spellstone` | `engine.ts:1001` draw | +1 card drawn | modifier `draw +1` |
| `lifestone` | `engine.ts:436` | life at Time Passes | modifier `regen` (bespoke number) |
| `mightstone` | `engine.ts:589` punch | punch damage | modifier `punchDamage +n` |
| `fire-cloak` | `engine.ts:602`, `rules.ts:475,483` | punch/fire retaliation, put out by water | stays bespoke (trigger) |
| `boomstone` | `rules.ts:570` | explodes on loss | stays bespoke (trigger) |
| `visionstone` | `targeting.ts:20` | LOS through one wall | modifier `seeThroughWalls 1` (LOS hot path) |
| Magic Stone trait | `rules.ts` `destroyMagicStones`, `countItemsWithTrait` | fire destroys | stays (trait rule) |

### Statuses on a wizard (effects by key)

| Check | Where | Rule | Kind |
|---|---|---|---|
| `strength` | `cards/common.ts:30`, `engine.ts:595` | double physical damage and punches | status `strength` (already used by blocks: `effect.data.status`) |
| `shatter` | `cards/common.ts:32`, `rules.ts:623` | per-point cracks | status `shatter` (blocks already) |
| `invisible` | `engine.ts:514` evasion | must roll to be targeted | status `invisible` (blocks already) |
| `adrenaline` | `engine.ts:93,98,641`, `legal.ts:133` | two attacks; move after attacking while stunned | status `extraAttack` |
| `extra-arms` | `engine.ts:693,717,858`, `legal.ts:148,157`, `rules.ts:66` | items don't count against hand; punch everyone; treasure costs a move | stays bespoke (5 rules), exposed as status `extra-arms` only to the base card |
| `featherweight` | `rules.ts:433` | damage becomes knockback | status `featherweight` |
| `homunculus` | `cards/common.ts:43`, `engine.ts:538` | blocks one LOS attack | status `ward` |
| `pain-link` | `rules.ts:459` | reflects attack damage | status `painLink` |
| `disease` | `rules.ts:325` | damage on entering squares | status with tokens + trigger: bespoke in phase 4 |
| `slow-death` | `engine.ts:1013` | damage at Time Passes | status `dot` (damage per turn) |
| `acid-bath` | `engine.ts:440` | damage at Time Passes, washed off | status `dot` + `washedByWater` |
| `glue` | `engine.ts:668,671` | treasure/object can't be picked up | stays bespoke (targets objects) |

### Forms (`form(s, p) === ...`)

`mist-body` (`engine.ts:95,533,571,644`, `rules.ts:201,212,274,287,302`, `targeting.ts:110`, `cards/neutral.ts:398`),
`slime-form` (`engine.ts:95`, `rules.ts:202,266,336`, `targeting.ts:244`), `golem-form` (`engine.ts:582,718`,
`legal.ts:148`, `rules.ts:52,426`, `targeting.ts:244`), `werewolf-form` (`engine.ts:584`, `rules.ts:53`,
`targeting.ts:244`), `gnome-form` (`engine.ts:509`, `rules.ts:52`), `big-man-form` (`engine.ts:583`, `rules.ts:120`,
`cards/neutral.ts:436`). **Numbers** (speed 2/4, punch 2/3, damage −2) → modifiers attached to the form; **rules**
(no casting, through doors, can't be attacked) stay bespoke.

### Global effects

`flood` (`engine.ts:190`, `legal.ts:180`, `targeting.ts:245`), `gravity` (`engine.ts:662,691`, `legal.ts:144,157`),
`fog` (`rules.ts:136,163`, LOS hot path). Stay bespoke (open question 2).

### Durations and tokens

Temporary effects lose a token per caster's turn (`engine.ts:453`), created by `createEffect` (`rules.ts:690`) from
the card's `duration`. Already data-driven; blocks reuse it.

### Area effects

`area: true` on Globe of Pain (`attacks.ts:308`) and Lightning Bolt (`attacks.ts:390`); `engine.ts:897` sets
`f.mods.area`; Shield-type counters check it (`counters.ts:42,78`, `items.ts:76`, `common.ts:109`). Blocks need an
area target that sets the same flag and a per-wizard step loop.

## Target design

### Modifier table (`custom/modifiers.ts`)

```ts
type Stat = 'speed' | 'handLimit' | 'damageTaken' | 'damageDealt' | 'spellEnergy' | 'draw' | 'punchDamage' | 'seeThroughWalls';
interface Modifier { stat: Stat; add: number; element?: 'fire' | 'water' | 'lightning' }
/** per behaviour key (base cards, forms) or custom def id: what carrying it (items) or being under it (forms) adds */
const ITEM_MODS: Record<string, Modifier[]>;   // 'speedstone': [{ stat: 'speed', add: 1 }], ...
const FORM_MODS: Record<string, Modifier[]>;   // 'golem-form': [{ stat: 'damageTaken', add: -2 }, ...]
function statOf(s: GameState, p: PlayerState, stat: Stat, base: number): number
```

`statOf` sums the carried items' modifiers (`ITEM_MODS[keyOfCard]`, or a custom item's `item.modifiers`) and the
form's. Call sites change from `p.items.filter((c) => keyOfCard(s, c) === 'speedstone').length` to
`statOf(s, p, 'speed', base)`. Base cards register their modifiers as data, so the sum is the same number.

Two rules need care. **Order of operations:** speed is *set* by a form (golem 2, werewolf 4) and then *added to* by
items, so a form modifier is `{ stat: 'speed', set: 2 }`, applied first. **Caps:** damage reduction can't make
damage negative (`dmg <= 0` shrugs off), kept at the call site.

### Status table (`custom/statuses.ts`)

```ts
type Status = 'strength' | 'shatter' | 'invisible' | 'extraAttack' | 'featherweight' | 'ward' | 'painLink' | 'dot';
/** behaviour key of a base effect -> the status it is */
const EFFECT_STATUS: Record<string, Status>;   // 'adrenaline': 'extraAttack', 'homunculus': 'ward', ...
function hasStatus(s: GameState, pid: PlayerId, st: Status): boolean
```

`effectKey` already lets a block's effect carry `data.status`; phase 4 adds the alias map so the call sites ask for
a status (`hasStatus(s, pid, 'extraAttack')`) instead of a card key. A base Adrenaline effect answers `extraAttack`
through `EFFECT_STATUS`, so nothing changes for it.

### Block schema additions (`custom/blocks.ts`, `INTERPRETER` 2)

```ts
interface BlocksBehavior { kind: 'blocks'; cast?: Ability; counter?: Ability; item?: ItemBlocks }
interface ItemBlocks { modifiers?: Modifier[] /* ≤ 3, small ranges */; uses?: Ability[] /* ≤ 2, attack uses flagged */ }
type TargetSpec = ... | { kind: 'area'; shape: 'losWizards' | 'adjacentWizards' | 'sectorWizards'; others?: boolean };
type Step = ... | { do: 'status'; status: Status; tokens?: number }   // the wider status set
             | { do: 'dot'; amount: Expr }                         // damage at each Time Passes while it lasts
```

### Interpreter changes

- `item.uses` → `itemUses` / `resolveUse` (frames with `fromItem`), `useIsAttack` from the use's first damage step.
- `item.modifiers` → read by `statOf` through the custom def (`CARD_DEFS[id].modifiers`, set by `toCardData`).
- Area targets → one variant (`{ kind: 'none' }`, `area: true` on the impl, `mods.targets` set in `onCast` to the
  wizards hit, so counters and `threatens` see them as for Globe of Pain); steps run once per wizard with `landed`
  per wizard.
- Power score: modifiers and area scale the score (area ×1.5, modifiers per point), band recalibrated from the newly
  re-expressed base cards.

### Engine call-site changes

About 30 call sites in `rules.ts`, `engine.ts`, `legal.ts`, `targeting.ts`, `cards/common.ts`: each `keyOfCard ===`
count becomes `statOf`, each status `effectsOn(..., key).length` becomes `hasStatus`. Forms' numbers move into
`FORM_MODS`; their rule checks stay. No change to `GameState`, the protocol, views or stored data: modifiers and
statuses are looked up from card data, never stored.

## Migration path: small PRs, behaviour identical at every step

Every PR runs the **gates**: engine tests, the 14 parity tests, the seeded AI-vs-AI equality (12 games, golden
hashes before/after), `test:ai-slow`, the czh.6 restore fixtures (`restoreCompat.test.ts`, including the custom
pack match), the scenario suite, the LOS equivalence test, and the perf check (below).

| PR | Scope | Size | Risk |
|---|---|---|---|
| 4.1 | Golden harness in the repo: `packages/engine/test/golden.test.ts` (seeded AI games, state hashes checked in), perf baseline script `tools/engine-bench.mjs` (AI decisions/s, LOS calls/s) | S (0.5 d) | none |
| 4.2 | `statOf` + `ITEM_MODS` for speedstone, brainstone, bloodshard, powerstone, spellstone, mightstone; call sites switched one stat at a time | M (1.5 d) | hot path in `baseSpeed`/`handLimit` (called by legal-action listing): cache per state seq if the bench moves |
| 4.3 | `FORM_MODS` (speed set, punch damage, damage reduction) | S (1 d) | order of operations (set then add) |
| 4.4 | `hasStatus` + `EFFECT_STATUS` (adrenaline, featherweight, homunculus, pain-link, strength, shatter, invisible) | M (1.5 d) | `effectsOn` per-call cost; keep the filter, add a key alias only |
| 4.5 | `visionstone` → `seeThroughWalls` (LOS) | S (1 d) | LOS hot path and its cache: separate PR so the bench isolates it |
| 4.6 | Block schema v2 (`INTERPRETER` 2): item modifiers and uses, area targets, wider statuses, `dot`; validation, text, power; old packs still validate as v1 | M (2 d) | interpreter versioning: v1 packs must play exactly as before (golden replays of v1 packs) |
| 4.7 | Interpreter: items (uses, modifiers through `statOf`), area loop, statuses | L (3 d) | AI: items with uses add actions every turn (beam width), check `test:ai-slow` time |
| 4.8 | Parity: re-express speedstone, brainstone, bloodshard, powerstone, mightstone, strength, shatter, invisible, adrenaline, featherweight, Globe of Pain, Lightning Bolt (area), slow-death (`dot`) as blocks; parity tests | M (2 d) | Lightning Bolt's path is a line, not an area shape: may stay bespoke |
| 4.9 | Editor UI: item section (modifiers, uses), area targets, statuses; text and power warnings | M (2 d) | phone layout of nested uses |
| 4.10 | Docs, property tests (below), perf report, `tasks.md` | S (1 d) | — |

Total about 15 working days. 4.1 to 4.5 are pure refactors (base game only); 4.6 to 4.9 add capabilities for
custom cards.

## Risks

- **Hot paths.** `baseSpeed`, `handLimit` and `effectsOn` run inside `listActions` and the AI's beam search;
  `seeThroughWalls` is inside LOS. Each refactor PR runs `tools/engine-bench.mjs` before and after; > 3 % is held and
  fixed (a per-state cache keyed by `s.seq`, or precomputed key→modifier arrays).
- **AI behaviour.** The AI picks from `listActions` and scores states; identical rules give identical picks (the
  golden hashes prove it). New custom items with uses add actions: the AI's time budget caps the search, so only
  custom matches see any change.
- **Protocol and stored data.** None for the refactors (no new state fields). Custom packs gain v2 fields; servers
  that only know v1 refuse v2 packs at publish and at restore (`validatePack` interpreter check), so a rollback
  quarantines nothing and plays nothing new.
- **`RULES_VERSION`.** Not bumped by 4.1 to 4.5 (behaviour identical, proven by the golden hashes and the restore
  fixtures). If a gate ever shows a difference, the PR is wrong, not the fixtures. `INTERPRETER` goes to 2 in 4.6.
- **Edge cases the tables hide.** Bloodshard and Golem reduce before the shrug-off check; Strength doubles after
  the punch base; Powerstone counts only for spells (not items). The inventory table is the checklist; each row
  gets a focused test before its call site moves.

## What stays bespoke

Forms' rules (Mist Body, Slime, Golem casting limits, Big Man), global effects (Flood, Gravity, Fog), triggers
(Fire Cloak, Boomstone, Disease, Glue), multi-step choices (Thought Steal, Brain Burn, Fire Darts split, Mental
Force), Dispel, Anti-Anti, Backlash, Rotate Sector, Windrider, Stretch, Extra Arms, Lightning Bolt's path. Their
numbers may still move into the tables where that's free.

## Test strategy

- **Golden equality** (4.1, every PR): 12 seeded AI-vs-AI games' state hashes; the czh.6 restore fixtures.
- **Parity** (phase 2's harness, extended in 4.8): each re-expressed card gives identical legal actions and state.
- **Property tests** (shared with `wiz-war-czh.19`, fast-check): for random states and modifier sets,
  `statOf` equals the old hand-written formula; adding a carried item with `speed +1` never lowers speed; no
  modifier makes damage negative; area steps hit exactly the wizards in the shape; v1 packs validate and play the
  same under the v2 interpreter.
- **Perf budgets**: `tools/engine-bench.mjs` in CI (main lane), ≤ 3 % regression on AI decisions per second and LOS
  calls per second, against a checked-in baseline.
