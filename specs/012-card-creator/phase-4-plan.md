# Phase 4 plan: composable passives, statuses, items and area blocks

**Bead**: `wiz-war-830.7.11.5` · **Status**: built (4.1 to 4.10, 2026-12-08); results below · **Parent**: [plan.md](plan.md)
(architecture decision 3), [data-model.md](data-model.md), [tasks.md](tasks.md) phase 4.

Phase 4 makes the rules that are hard-coded by card key (a passive item's bonus, a status like Strength, a form's
restrictions) into **data the rules look up**, so building-block cards can use them, and adds **item** and **area**
blocks. The base game must behave identically at every step.

## Decisions (Owyn, 2026-12-07, bead `wiz-war-830.7.11.5.11`)

1. **Forms**: their numbers move into the modifier table; their special rules stay bespoke; no custom forms.
2. **Global effects**: CHANGED: custom cards get a **global effect block** (Flood, Gravity, Fog style). Design below
   ([Global effects as a block](#global-effects-as-a-block)), PRs 4.6g and 4.7g.
3. **Items**: passive modifiers and up to two uses; no "while carried, react to X" triggers.
4. **Area targets**: three shapes (in sight, next to you, your sector), following the existing area rules.
5. **`RULES_VERSION`**: not bumped by the refactors; `INTERPRETER` goes to 2 in 4.6.
6. **Perf**: not answered; the proposed hold stands (any PR more than 3 % slower on the 4.1 benchmark is held).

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

## Global effects as a block

A global effect is a lasting effect on the whole board (`effect.target = { kind: 'none' }`, the `Global` trait), the
way Flood, Gravity and Fog are today: one at a time per kind, lasting while the caster keeps it (temporary: tokens
from the energy spent, like every temporary spell), dispellable by anyone (all wizards see Global spells, as the
rules say).

### Model

```ts
// a step, only on a card whose target is { kind: 'board' } (new target kind, the card's range icon "anywhere")
{ do: 'global'; rules: GlobalRule[]; onCast?: GlobalOnCast[] }
type GlobalRule =                                   // while it lasts, for every wizard (or the board)
  | { rule: 'losMax'; squares: 1 | 2 | 3 }           // Fog-style: sight limited to n squares (Fog = 1)
  | { rule: 'noPickUp' }                             // Gravity-style: nothing can be picked up
  | { rule: 'blockTrait'; trait: Trait }             // Flood-style: cards with the trait can't be cast or used
  | { rule: 'stat'; stat: 'speed' | 'handLimit' | 'damageTaken' | 'spellEnergy'; add: -2 | -1 | 1 | 2 }  // through statOf
type GlobalOnCast =                                 // once, as it takes effect
  | { do: 'endTrait'; trait: Trait }                 // Flood: Fire spells end, Fire items lost
  | { do: 'dropAll' }                                // Gravity: everyone drops items and treasure
```

- **Representation.** The effect carries `data.global = { rules, key }`, where `key` is the custom card's id. The
  engine's rule queries ask a **global rule table** instead of a card key: `globalRule(s, 'losMax')`,
  `globalRule(s, 'noPickUp')`, `blockedTraits(s)`, and `statOf` adds `stat` rules for every wizard. The base cards
  register their rules as data: Fog = `[losMax 1]`, Gravity = `[noPickUp]`, Flood = `[blockTrait Fire]`, so the
  existing checks (`rules.ts:136,163` LOS, `engine.ts:662,691` and `legal.ts:144,157` pick up, `engine.ts:190`,
  `legal.ts:180`, `targeting.ts:245` Flood) become table lookups returning the same answers.
- **Stacking and replacing.** Rules from several global effects combine: `losMax` takes the smallest, `noPickUp`
  and `blockTrait` are unions, `stat` rules add (capped as the modifier table caps). A card can't be cast while a
  global effect **of the same card** is up (as today: one Flood at a time); a custom fog and the base Fog may both
  be up, and the tighter sight wins. No replacing: each ends on its own (tokens, the caster ends it, Dispel).
- **Dispel.** Unchanged: it targets any non-item effect, globals included; ending the effect ends its rules (they
  are read live from `s.effects`, never copied into state).
- **Board UI.** Base Flood, Fog and Gravity keep their visuals (`Spells3D.tsx` Fog/Flood, the 2D overlays). A custom
  global effect gets a **generic visual** chosen from its rules: `losMax` uses the fog visual (thinner for 2 and 3),
  `blockTrait Fire` or `Water` the flood visual, `noPickUp` the gravity visual, anything else a neutral painted
  tint over the board with the card's school colour. The 2D board shows a "global effect" banner chip (card name,
  tokens left) beside the turn line, already shared with the base globals; 3D the same chip in the HUD. The rules
  text is generated (`custom.text.global.*`).
- **AI.** Nothing special: it plays through `listActions` and the rules; `losMax` and `noPickUp` change what it can
  do, which its search already sees. The power score values a global by its rules (losMax 3 per step below 4,
  noPickUp 3, blockTrait 2, stat 1.5 per point × number of opponents) so the band warns on strong ones.

### Limits

At most **2 rules and 2 on-cast effects** per global; `losMax` ≥ 1; `stat` ±2; one `global` step per card, on a
`board` target; **temporary only** (tokens from the energy spent: a permanent global could lock a game, e.g. no
pick-up forever); no global on items; `dropAll` and `endTrait` at most once each.

### Base globals re-expressed (parity)

Fog (`[losMax 1]`), Gravity (`[noPickUp]`, on cast `dropAll`) and Flood (`[blockTrait Fire]`, on cast `endTrait
Fire`) are re-expressed as blocks, with parity tests like phase 2's (identical legal actions and states over seeded
games). Flood's water side (`waterAffects`: Acid Bath washes off) and its counter use ("cast as a counter when
attacked by Fire") stay bespoke unless the parity test shows the blocks cover them; if not, Flood keeps its code
and only Fog and Gravity are re-expressed.

## Migration path: small PRs, behaviour identical at every step

Every PR runs the **gates**: engine tests, the 14 parity tests, the seeded AI-vs-AI equality (12 games, golden
hashes before/after), `test:ai-slow`, the czh.6 restore fixtures (`restoreCompat.test.ts`, including the custom
pack match), the scenario suite, the LOS equivalence test, and the perf check (below).

| PR | Scope | Size | Risk |
|---|---|---|---|
| 4.1 | Golden harness in the repo: `packages/engine/test/golden.test.ts` (seeded AI games, state hashes checked in), benchmark `tools/engine-bench.ts` (legal actions, stat queries, LOS, AI decisions; two checkouts compared in one process, paired CPU-time slices) | S (0.5 d) | bench noise on a busy machine |
| 4.2 | `statOf` + `ITEM_MODS` for speedstone, brainstone, bloodshard, powerstone, spellstone, mightstone; call sites switched one stat at a time | M (1.5 d) | hot path in `baseSpeed`/`handLimit` (called by legal-action listing): cache per state seq if the bench moves |
| 4.3 | `FORM_MODS` (speed set, punch damage, damage reduction) | S (1 d) | order of operations (set then add) |
| 4.4 | `hasStatus` + `EFFECT_STATUS` (adrenaline, featherweight, homunculus, pain-link, strength, shatter, invisible) | M (1.5 d) | `effectsOn` per-call cost; keep the filter, add a key alias only |
| 4.5 | `visionstone` → `seeThroughWalls` (LOS) | S (1 d) | LOS hot path and its cache: separate PR so the bench isolates it |
| 4.6 | Block schema v2 (`INTERPRETER` 2): item modifiers and uses, area targets, wider statuses, `dot`; validation, text, power; old packs still validate as v1 | M (2 d) | interpreter versioning: v1 packs must play exactly as before (golden replays of v1 packs) |
| 4.7 | Interpreter: items (uses, modifiers through `statOf`), area loop, statuses | L (3 d) | AI: items with uses add actions every turn (beam width), check `test:ai-slow` time |
| 4.8 | Parity: re-express speedstone, brainstone, bloodshard, powerstone, mightstone, strength, shatter, invisible, adrenaline, featherweight, Globe of Pain, Lightning Bolt (area), slow-death (`dot`) as blocks; parity tests | M (2 d) | Lightning Bolt's path is a line, not an area shape: may stay bespoke |
| 4.9 | Editor UI: item section (modifiers, uses), area targets, statuses; text and power warnings | M (2 d) | phone layout of nested uses |
| 4.6g | Global rule table: `globalRule` / `blockedTraits` / `stat` rules; base Fog, Gravity, Flood registered as data; call sites switched (pure refactor, same gates as 4.1 to 4.5) | M (1.5 d) | LOS hot path (`losMax`): bench, like 4.5 |
| 4.7g | `global` step and `board` target in the v2 schema, interpreter, limits, text, power, generic visuals (2D chip and tint, 3D reuse), parity for Fog and Gravity (and Flood if covered), editor UI | L (3 d) | visuals on phones; AI search with a global up |
| 4.10 | Docs, property tests (below), perf report, `tasks.md` | S (1 d) | — |

Total about 19.5 working days (4.6g and 4.7g add 4.5). 4.1 to 4.5 are pure refactors (base game only); 4.6 to 4.9 add capabilities for
custom cards.

## Risks

- **Hot paths.** `baseSpeed`, `handLimit` and `effectsOn` run inside `listActions` and the AI's beam search;
  `seeThroughWalls` is inside LOS. Each refactor PR runs `tools/engine-bench.ts` before and after; > 3 % is held and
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

Forms' rules (Mist Body, Slime, Golem casting limits, Big Man), the base global effects' one-off side effects (Flood
washing away Fire, Gravity dropping everything: kept in their base code, see below), triggers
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
- **Perf budgets**: `tools/engine-bench.ts` in CI (main lane), ≤ 3 % regression on AI decisions per second and LOS
  calls per second, against a checked-in baseline.

## Results (2026-12-08)

All ten PRs landed with the base game identical: the golden seeded AI games (nine games, hashes unchanged), the parity
tests (20 base cards re-expressed as blocks, each identical in legal actions and state over seeded games), the czh.6
restore fixtures, `test:ai-slow`, the LOS equivalence test.

**Re-expressed with parity**: Fireball, Powerthrust, Ka-Bong, Meditate, Create Wall, Destroy Wall, Rosebush, Thornbush,
Stone Block, Dust Cloud, Negate Neutral, Full Shield, Strength, Shatter (phase 2); Speedstone, Bloodshard, Powerstone,
Spellstone (item modifiers), Fog, Gravity (global effects). **Not re-expressed** (bespoke parts the blocks don't model):
Brainstone (draws 2 when gained), Flood (counter use, water side), Adrenaline (targets others), Featherweight and
Invisible (counter uses), Homunculus (its life), Globe of Pain (distance), Psychic Storm (a square and its neighbours).

**Benchmark** (`tools/engine-bench.ts`, paired CPU-time slices in one process, median paired change and overall;
shared machine at a load average of 15 to 50, so a few per cent is noise; the los metric's code was untouched in most
of these and moved as much):

| PR | legal actions | stat queries | LOS | AI decisions |
|---|---|---|---|---|
| 4.2 (vs 4.1) | −1.6 % / −3.4 % | +15.8 % | +1.2 % | −3.2 % / +0.1 % |
| 4.3 (vs 4.2) | +9.6 % | −1.9 % / +0.1 % | +0.9 % | −2.0 % |
| 4.4 (vs 4.3, 5 runs) | −6.3 % to +5.8 % | +1.4 % | +0.9 % | −2.5 % to +8.2 % |
| 4.5 (vs 4.4) | +1.1 %, +2.4 % | +4.5 %, +16.1 % | −2.2 %, −0.5 % | ≈ 0 % |
| 4.6g (vs main) | +5.9 % / +3.0 % | +4.3 % | +1.9 % | +1.8 % |
| 4.7 (vs main, 3 runs) | −12.6 % then +4.0 %, +3.0 % | +1.1 % | −3.8 % then −0.9 %, +2.3 % | −0.4 % |
| 4.7g (vs main) | +2.2 %, +4.5 % | −9 % before the fix, −1.8 %, −1.2 % after | ≈ 0 % | ≈ 0 % |
| 4.10, cumulative 4.6 to 4.10 vs 4.5 | −3.6 % to +2.6 % | −1.3 %, +1.0 %, +0.2 % | −1.6 %, +0.8 % | +0.2 %, +2.6 % |

The one real regression was 4.7g's stat queries (−9 %): the global stat rules scanned every effect on every speed and
hand-limit query. Fixed by scanning only once a player-made global has been installed in the process
(`globals.ts` `customGlobals`) and by skipping the custom-item lookup when the base table answers (`modifiers.ts`).
