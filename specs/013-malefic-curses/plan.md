# Plan: Malefic Curses expansion

**Spec**: [spec.md](spec.md) · **Tasks**: [tasks.md](tasks.md) · **Bead**: `wiz-war-pjh.1`

Builds on the card creator's engine work ([phase-4-plan.md](../012-card-creator/phase-4-plan.md),
[card-creator.md](../../docs/architecture/card-creator.md), [engine.md](../../docs/engine.md)): building blocks,
the modifier (`modifiers.ts`), status (`statuses.ts`) and global-rule (`globals.ts`) tables, items, area targets,
statuses with turns, damage over time and global effects. This plan also owns the **expansion foundations** shared
with [Bestial Forces](../014-bestial-forces/plan.md) and [Black Cantrip](../015-black-cantrip-custom-spellbook/plan.md).

## Mapping summary (provisional until MC-0.2)

| Bucket | Cards | Notes |
|---|---|---|
| D: data only | 1 | Adrenaline (reprint; shares the Mutation implementation by name slug) |
| B / B+: building blocks | 17 | 4 need a `roll` formula term, Yank! a `pull` step, Winged Strike a `move` step, Hex of Amnesia a `discard` step |
| T: tables | 4 | Dragon Scales, Magic Resistance, Regeneration (status or `dot` with heal), Prismatic Mist (global rule, if it is a board effect) |
| C: curse table (new) | 7 | Counter Curse plus 6 curses |
| F: flash energy (new) | 4 | Flash Energy 4, 5, 6 (Draconic) and 6 (Hexcraft) |
| R: random energy (new) | 2 | Random Energy +2, +3 |
| S: creatures (new) | 2 | Summon Drake, Planar Call (system designed in Bestial Forces' plan) |
| N: bespoke | 6 | Beguile, Dematerialize, Dispelport, Mind Meld, Treasure Lust, Prismatic Mist if not a global |

So about **22 of 43** (51 %) map to systems that exist, **15** to four new data-driven concepts, and **6** need
one-off code. Cards appearing in several schools (Flux Shield, Yank!, Planar Call, Flash Energy) share one
implementation by name slug, as base cards do.

## Foundations (shared by all expansions)

1. **Expansion data.** `data/cards/schools/<school>.json` per new school with an `expansion` field
   (`'malefic-curses' | 'bestial-forces' | 'black-cantrip'`); `data.ts` loads them; `SCHOOLS` lists base schools,
   `EXPANSION_SCHOOLS` the rest. Card ids keep the `<school>-<slug>` form.
2. **Match config.** `MatchConfig.expansions?: ExpansionId[]` (absent = none: every stored match and replay is
   unchanged). `schools` may name expansion schools only when their expansion is on; random school choice draws from
   the enabled pool; Giant Book of Spells stays "all six base schools" unless Owyn rules otherwise (open question).
   Custom packs: `addToDeck` works as now; `replaceSchool` may replace any chosen school.
3. **Versioning.** Adding schools changes nothing for existing configs, so **no `RULES_VERSION` bump** for the data
   and config work. A bump happens only when a rules change or FAQ erratum alters a **base** card's behaviour, with
   new restore fixtures (`packages/server/test/fixtures/stored`, `change-safety.md` G6). `PROTOCOL_VERSION` (or the
   protocol's lobby settings schema) gains `expansions`; old clients see an "update required" refusal for expansion
   matches rather than a broken game. Replays record `expansions` in `config`, so they need nothing else.
4. **Server and lobby.** `settings.expansions` validated in `packages/server/src/match.ts`; the lobby's school
   picker (`Lobby.tsx`) gets an Expansions section (toggles, then the school grid grows); the lobby summary shows an
   expansion badge; quick match stays base-only by default.
5. **Engine registry for new concepts.** Each new concept (curses here; creatures, totems in Bestial Forces) is a
   table keyed by behaviour key like `EFFECT_STATUS`, so base code paths don't grow `if (card === ...)` checks.

## New engine concepts

### Curses (`curses.ts`)

A curse is a persistent effect on a **wizard** (`effect.target = { kind: 'wizard' }`, `effect.data.curse = key`)
with a trigger and a consequence, read from `CURSES: Record<string, CurseDef>`:

```ts
interface CurseDef {
  trigger: 'startTurn' | 'endTurn' | 'move' | 'cast' | 'attack' | 'pickUp' | 'damaged';  // final set from MC-0.2
  steps: Step[];            // building-block steps run on the cursed wizard (damage, stun, teleport, discard, status)
  endsAfterTrigger?: boolean;
  removedBy?: ('dispel' | 'counterCurse' | 'water' | 'death')[];
}
```

- **Hooks**: `startTurn`/`endTurn` (where `dot` already runs), `moveTo` (where Disease's per-square damage runs),
  `pushFrame` for cast/attack, pick-up. Each hook asks `cursesOn(s, pid, trigger)`, a filter over `s.effects`
  cached per `s.seq` (the phase-4 lesson: scan only when a curse exists in the match, like `customGlobals`).
- **Counter Curse** targets a curse effect (a new target kind `curse` in `targeting.ts`) and is also a counter.
- **State**: no new `GameState` fields; the curse is an `Effect` with `data`. `viewFor` shows curses to everyone.
- **Blocks**: not exposed to player-made cards in this phase (open question: a `curse` step for custom cards later).

### Flash energy and random energy (`energy.ts`)

- Energy is today a card's printed `energyValue`, summed with `spellEnergy` modifiers. Flash Energy adds a timing
  rule (from the rulebook) to the energy-card play path in `legal.ts`/`engine.ts`.
- Random Energy's value is rolled from `s.rng` when it is committed, so replays stay exact. The roll is logged in
  the frame (`f.mods.energyRoll`) and shown to all players.
- `power.ts`: energy cards don't need a power score; the AI values random energy at its expectation.

### New building-block steps (`custom/blocks.ts`, interpreter 3)

`pull` (Yank!, Siren Song), `move` (Winged Strike), `discard` (Hex of Amnesia, random or chosen), and a `roll` term
in `Expr` (`{ roll: 6, plus: n }`, Chaos). Each also becomes available to player-made cards (`INTERPRETER` 3;
v2 packs keep playing as before, a v2 server refuses v3 packs, as with 2). Limits and text in `custom/text.ts`.

## Rules and FAQ interactions with base cards (to confirm in MC-0.2)

- Anti-Anti, Negate Neutral and Dispel versus curses (is a curse a neutral spell? can Dispel end it?).
- Uncluttered Minds and the maintained-spell hand cost of curses.
- Flood's Fire block and Fire-trait Draconic cards; Fog's sight limit and LOS curses (Stunning Gaze).
- Forms: Mist Body and Golem with curses that move or stun; transformations of a cursed wizard.
- Powerstone and Random Energy (+1 after the roll?), Brainstone and hand limit after Hex of Amnesia.
- Deadly Treasures and Treasure Lust; Heavy Items with Treasure Lust's pick-up.

## AI (`packages/ai`)

The beam search plays through `listActions`/`applyActionMut`, so new cards are legal moves automatically; what it
needs is **evaluation** and **budget**:

- **Curses in the state score**: value a curse on an enemy by its expected harm over its likely lifetime
  (damage-per-turn × turns, speed loss × value of speed), and negatively on itself; value Counter Curse / Dispel on
  its own curses accordingly.
- **Random energy**: expected value (3.5 + n) for planning; the actual roll is applied by the engine.
- **Flash energy**: if it allows out-of-turn plays, the counter-window search considers it (bounded: one flash play
  per window in the search).
- **Creatures** (Drake): see Bestial Forces' AI section.
- **Budget**: `tools/engine-bench.ts` and `test:ai-slow` with an expansion seed set; hold any PR > 3 % slower on the
  base benchmark (phase-4 rule), and a separate expansion baseline.

## Art and audio (original only; art PC, one GPU job at a time)

| Need | Count | GPU / time on the art PC | Approval |
|---|---|---|---|
| Card illustrations (ComfyUI, house style, `data/art/card-illustrations.json`) | 37 (43 minus Adrenaline's reprint, the second Flux Shield, the four Flash Energy cards sharing one illustration, and the two Random Energy cards sharing one) | ~4 candidates × ~1 min each ≈ 4 min per card → ~3 h GPU, plus regenerations ≈ 5 h | Owyn picks per school batch (`npm run art:pick`), manifest status `approved` |
| School icons (Hexcraft, Chaos, Draconic) | 3 | < 30 min | Owyn |
| Curse marker on the wizard (3D aura + 2D badge), per-curse tint | 1 shared effect + 6 tints | Blender/FX, no heavy GPU, ~1 day agent time | Owyn screenshot review (`wizwar-art-review`) |
| Drake creature model (rigged; clips from `data/art/clips.json`: idle, move, attack, hit, die) | 1 | Blender MCP ~1.5 days; renders minutes | Owyn: blockout, textured, animated (3 checkpoints) |
| Spell FX (Flame Breath cone, Prismatic Bolt/Storm colours, Chaos shards) | ~6 | reuse `assets/fx` with variants; ~1 day | Owyn in-game review |
| Sounds (Stable Audio Open: curse cast, curse trigger, curse removed, random-energy roll, dragon roar, breath, wing beat) | ~10 | ~30 s each + variants ≈ 30 min GPU | Owyn listens in the Library |
| Tutorial voice lines (Chatterbox) for the curses lesson | ~10 lines | ~15 min GPU | Owyn |

Check the ComfyUI queue first (`npm run art:check-pc`). Total ≈ 6 h GPU spread over batches; ≈ 4 days of agent time.

## Tutorial, Library, rules reference, localization

- **Library** (`Library.tsx`, `data/locales/en.library.json`): an Expansions filter; school pages for the three
  schools; a "Curses" topic; card entries come from the card data like base cards.
- **Rules reference** (`data/locales/en.rules.json`, `specs/006-rules-reference`): sections for curses, flash and
  random energy, and the FAQ rulings; marked "Malefic Curses".
- **Tutorial**: one optional lesson "Curses" (scenario in `tutorial.ts`): cast a curse, watch it trigger, remove one
  with Counter Curse.
- **Localization**: card names/text in the card-text locale files like base cards; engine messages
  (`m('curse.triggered', …)`) in `data/locales/engine/en.curses.json`; UI in `en.ui.json`; `npm run soak:i18n`.

## Testing

- **Scenario tests** per card and per FAQ ruling (`specs/001-wizwar-multiplayer/scenarios/`).
- **Golden**: base-game golden hashes unchanged by every PR; a new golden set of seeded AI games with expansion
  schools, checked in once the expansion is complete.
- **Restore fixtures**: one stored expansion match (mid-game, curses up) in `restoreCompat.test.ts`.
- **Parity**: cards built with blocks have parity with a hand-written reference where one exists (Yank! vs a
  hand-written pull).
- **Property tests** (fast-check): curses never fire on a dead wizard; a removed curse never triggers; random energy
  is within its range and replay-stable.
- **Perf**: `tools/engine-bench.ts` with no curses in play must be within 3 % of main; with curses, record a baseline.
- **e2e**: lobby expansion toggle (`2d-a11y`, `2d-phone`), a curse visible in 2D and 3D.

## Risks

- **Transcription accuracy**: wrong text means wrong rules; every card gets a second read against its scan.
- **Curse hooks on hot paths** (`moveTo`, `pushFrame`): guarded by a per-match "any curse" flag.
- **Creatures** are the biggest unknown and are shared with Bestial Forces; Summon Drake can ship last (or hidden
  behind a flag) without blocking the rest.
- **Rules ambiguity**: the FAQ may not cover curse corner cases; each gets an `ambiguities.md` entry and Owyn's call.
- **Balance with player-made packs**: power scores don't know curses; packs get no curse step in this phase.

## Open questions for Owyn

1. Build order: Malefic Curses first (smaller, curses before creatures), or Bestial Forces first as the bead title
   reads?
2. Does Giant Book of Spells mean all six base schools, or all schools enabled (up to 15)?
3. Should custom packs get a `curse` step (and later `summon`) in the card creator?
4. Prismatic Mist and other ambiguous cards: follow the FAQ strictly, or house-rule where the FAQ is silent?
5. Quick match: base only, or include expansions when every player has them on?
6. Should the share be mounted for planning agents (the scans were unreachable for this plan)?
