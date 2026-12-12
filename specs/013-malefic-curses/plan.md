# Plan: Malefic Curses expansion

**Spec**: [spec.md](spec.md) · **Tasks**: [tasks.md](tasks.md) · **Bead**: `wiz-war-pjh.1`

Builds on the card creator's engine work ([phase-4-plan.md](../012-card-creator/phase-4-plan.md),
[card-creator.md](../../docs/architecture/card-creator.md), [engine.md](../../docs/engine.md)): building blocks,
the modifier (`modifiers.ts`), status (`statuses.ts`) and global-rule (`globals.ts`) tables, items, area targets,
statuses with turns, damage over time and global effects. This plan also owns the **expansion foundations** shared
with [Bestial Forces](../014-bestial-forces/plan.md) and [Black Cantrip](../015-black-cantrip-custom-spellbook/plan.md).

## Mapping summary (verified, MC-0.2)

| Bucket | Entries | Notes |
|---|---|---|
| D / F / R: energy cards | 5 | Flash Energy 4, 5, 6 (flash rule); Random Energy +2, +3 (random rule) |
| B: building blocks as they are | 3 | Stunning Gaze, Drain Life, Wraith Strike |
| B+ / T: new step, term or table entry | 15 | the `roll` term (most Chaos cards), `discard`, `moveTarget`, `drop`, `crackAdjacent`, `endPhase`; counts `cardsInTargetHand`; statuses `noCounters`, `losSector`; modifiers `speedSet`/`noSpeedBoost`, `attackDamage` |
| H: hexes and markers (new) | 6 | 4 hexes, Prismatic Mist (multi-square), Boneyard (an object with enter and removed triggers) |
| N: bespoke | 12 | Beguile and Skull Servant (cast from another square), Chaos Claws, Dematerialize, Dispelport, Mind Meld, Nevermind, Yank! (×2), Bone Armor, Delay Death, Ghost Shield |

Shared names (Flux Shield, Yank!, Flash Energy) share one implementation by name slug, as base cards do; Yank! keeps
its per-school printed energy (Chaos: random, Necromancy: 3).

## Foundations (shared by all expansions)

1. **Expansion data.** `data/cards/schools/<school>.json` per new school with an `expansion` field
   (`'malefic-curses' | 'bestial-forces'`; the files live in `data/cards/expansions/` until then); `data.ts` loads them; `SCHOOLS` lists base schools,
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
5. **Engine registry for new concepts.** Each new concept (hexes here; creatures, totems, relics in Bestial Forces) is a
   table keyed by behaviour key like `EFFECT_STATUS`, so base code paths don't grow `if (card === ...)` checks.

## New engine concepts

### Hexes and markers (`hexes.ts`)

A hex is a **permanent effect on a square** (`effect.target = { kind: 'square' }`, `effect.data.hex = key`), not a
board object (MC-R7), read from `HEXES: Record<string, HexDef>`:

```ts
interface HexDef {
  steps: Step[];          // run on the entering wizard (damage, stun, discard, teleport, endPhase, roll tables)
  squares?: 'one' | 'plusOpenNeighbours';   // Prismatic Mist
}
```

- **Hook**: `moveTo` (where Disease's per-square damage already runs) and the end of push/teleport moves call
  `hexesAt(s, pos)`, guarded by a per-match "any hex" flag so base matches pay nothing.
- **Placement**: target kind `square` with a new range `sector` and an `emptyNotHome` filter (MC-R6, MC-L2).
- **Removal**: Dispel and Negate Neutral as for other permanent neutral spells (MC-L10); `viewFor` shows hexes to all.
- **Boneyard** and **Skull Servant** are board objects (they take a crack), so they use the object path with an
  enter trigger and an on-removed trigger (Boneyard), not the hex table.

### Flash and random energy (`energy.ts`)

- Energy is today a card's printed `energyValue`, summed with `spellEnergy` modifiers. `energyKind: 'flash'` cards are
  legal only as a spell's energy (MC-R2); `energyKind: 'random'` and `randomEnergy: true` cards roll one die from
  `s.rng` when committed (MC-R3), plus the printed bonus. The roll goes in the frame (`f.mods.energyRoll`), is logged
  and shown to all players, so replays stay exact.
- `power.ts` and the AI value random energy at its expectation (3.5 + bonus).

### Teleportation (`board.ts`)

`teleportStep(s, who, dir, n)` implements MC-R9/R10 (ignore edges and objects on the way, wrap at map edges and
portal edges, 1 damage per blocked end square). Used by Hex of Teleportation, Dematerialize and Dispelport; used by
the base Teleport only when Malefic Curses is on (assumption 6).

### Same-sector range

`Range` gains `'sector'` (targeting.ts: target on the caster's sector board). Area shape `sectorWizards` already exists
for blocks.

### New building-block steps (`custom/blocks.ts`, interpreter 3)

`discard` (random, N cards), `moveTarget` (the caster moves the target up to N squares), `drop` (target drops an item or
treasure of the caster's choice), `endPhase`, a `roll` term in `Expr` (`{ roll: 1 | 2; add?: n; half?: true }`) and a
`rollTable` step (up to 6 branches) for the Chaos tables. Each is also available to player-made cards (`INTERPRETER`
3; v2 packs keep playing as before, a v2 server refuses v3 packs). Limits and text in `custom/text.ts`. No hex or
summon step for player-made cards yet (assumption 2).

## Rules and FAQ interactions with base cards

See [rulings.md](rulings.md). Notable: Dispel and Negate Neutral versus hexes (MC-L10); Teleport in expansion matches
(MC-R11); Acid Bath, Curse of Fire and Curse of Ice share the "ends on the opposite element" rule; Powerstone after a
random roll (MC-L7); Brainstone and hand size after Hex of Amnesia, Mind Meld and Nevermind.

## AI (`packages/ai`)

The beam search plays through `listActions`/`applyActionMut`, so new cards are legal moves automatically; what it
needs is **evaluation** and **budget**:

- **Hexes in path costs**: the move planner treats a hex square as a cost (expected damage, stun, lost cards), and the
  state score values own hexes near enemy treasure routes.
- **Random energy**: expected value (3.5 + bonus) for planning; the engine applies the real roll.
- **Flash energy**: only offered for spells, so no new search.
- **Budget**: `tools/engine-bench.ts` and `test:ai-slow` with an expansion seed set; hold any PR > 3 % slower on the
  base benchmark (phase-4 rule), and a separate expansion baseline.

## Art and audio (original only; art PC, one GPU job at a time)

| Need | Count | GPU / time on the art PC | Approval |
|---|---|---|---|
| Card illustrations (ComfyUI, house style, `data/art/card-illustrations.json`) | 35 (41 entries minus the shared Flux Shield and Yank!, the three Flash Energy and two Random Energy entries sharing one each) | ~4 candidates × ~1 min each ≈ 4 min per card → ~3 h GPU, plus regenerations ≈ 5 h | Owyn picks per school batch (`npm run art:pick`), manifest status `approved` |
| School icons (Hexcraft, Chaos, Necromancy) | 3 | < 30 min | Owyn |
| Hex markers on the board (3D rune decal + 2D marker), Prismatic Mist, Boneyard and Skull Servant props | 4 hex tints + mist + 2 props | Blender/FX, no heavy GPU, ~1 day agent time | Owyn screenshot review (`wizwar-art-review`) |
| Spell FX (Prismatic Bolt/Storm colours, Chaos Shards, Wraith Strike, teleport blink) | ~6 | reuse `assets/fx` with variants; ~1 day | Owyn in-game review |
| Sounds (Stable Audio Open: hex placed, hex triggered, hex dispelled, random-energy roll, mist, bone shatter, wraith) | ~10 | ~30 s each + variants ≈ 30 min GPU | Owyn listens in the Library |
| Tutorial voice lines (Chatterbox) for the hexes lesson | ~10 lines | ~15 min GPU | Owyn |

Check the ComfyUI queue first (`npm run art:check-pc`). Total ≈ 6 h GPU spread over batches; ≈ 4 days of agent time.

## Tutorial, Library, rules reference, localization

- **Library** (`Library.tsx`, `data/locales/en.library.json`): an Expansions filter; school pages for the three
  schools; a "Hexes" topic; card entries come from the card data like base cards.
- **Rules reference** (`data/locales/en.rules.json`, `specs/006-rules-reference`): sections for hexes, teleportation, flash and
  random energy, and the FAQ rulings; marked "Malefic Curses".
- **Tutorial**: one optional lesson "Hexes" (scenario in `tutorial.ts`): place a hex, watch it trigger, dispel one,
  and play a random energy card.
- **Localization**: card names/text in the card-text locale files like base cards; engine messages
  (`m('hex.triggered', …)`) in `data/locales/engine/en.hexes.json`; UI in `en.ui.json`; `npm run soak:i18n`.

## Testing

- **Scenario tests** per card and per FAQ ruling (`specs/001-wizwar-multiplayer/scenarios/`).
- **Golden**: base-game golden hashes unchanged by every PR; a new golden set of seeded AI games with expansion
  schools, checked in once the expansion is complete.
- **Restore fixtures**: one stored expansion match (mid-game, hexes on the board) in `restoreCompat.test.ts`.
- **Parity**: cards built with blocks have parity with a hand-written reference where one exists (Yank! vs a
  hand-written pull).
- **Property tests** (fast-check): hexes never sit on a home base; a dispelled hex never triggers; a teleport always ends on a legal square; random energy
  is within its range and replay-stable.
- **Perf**: `tools/engine-bench.ts` with no hexes in play must be within 3 % of main; with hexes, record a baseline.
- **e2e**: lobby expansion toggle (`2d-a11y`, `2d-phone`), a hex visible in 2D and 3D.

## Risks

- **Transcription accuracy**: wrong text means wrong rules; every card gets a second read against its scan.
- **Hex hooks on hot paths** (`moveTo`, push, teleport): guarded by a per-match "any hex" flag.
- **Bespoke count** is higher than the draft (12, not 6): several counters act after damage or while damage is
  dealt (Yank!, Delay Death, Dematerialize), which needs a new counter window; it is built once in MC-2.1.
- **Rules ambiguity**: the FAQ may not cover hex and random-effect corner cases; each gets an `ambiguities.md` entry and Owyn's call.
- **Balance with player-made packs**: power scores value `roll` at its expectation; packs get no hex step in this phase.

## Open questions for Owyn

Working assumptions are in [spec.md](spec.md#working-assumptions-assumed-pending-owyn) (assumed, pending Owyn), and
the literal readings in [rulings.md](rulings.md#literal-readings-faq-silent-rulebook-followed-literally-for-owyn).
Still open:

1. Confirm the build order (Malefic Curses first) and the other working assumptions.
2. Teleport clarification in base-only matches: keep today's Teleport (assumed) or adopt the expansion rule for every
   match (a `RULES_VERSION` bump with new fixtures)?
3. Five-player games (the purple board): wanted, and when?

## On-demand expansion code (wiz-war-pjh.5, Owyn 2026-12-10)

**Question.** Keep the expansion code in every download and raise the budgets, or let player-made cards use the
expansion mechanics and download that code only when needed?

**Evaluation (feasible, implemented).**

| Concern | Finding | Choice |
|---|---|---|
| Registration | Expansion cards register their behaviour, hooks (`hooks.ts`) and hex effects at module load; the core only reads tables | Move the schools' code into `packages/engine/src/expansions/` (`index.ts` imports `hexDefs.ts` and the three card modules); keep the generic parts in core (hex lookup and triggering, `teleportWizard`, `discardRandom`, `queueMove` in `moves.ts`, the hooks, random and flash energy) |
| Entry points | Node (server, server AI worker, tools, tests) can load everything | `index.ts` = core + expansions (eager); `core.ts` = without; the client's Vite alias maps `@wizwar/engine` to `core.ts` |
| Determinism | Replays and matches stay exact only if the code is in before a match is built | `createGame` throws "expansion code not loaded" for an unready school; the interpreter throws on a `createHex` without its runner; the client loads the code before showing a match, replay or sandbox that needs it (`packages/client/src/expansions.ts` `ensureExpansions`) |
| What needs it | Matches with `expansions`, replays of them, packs whose cards use expansion steps, the Library, the card-fit check | `App.tsx` and `Replay.tsx` wait for it; the Library's lazy import loads it; `loadMatchCards` and the Workshop sandbox (main thread and worker) load it when `packUsesExpansions(pack)` is non-empty |
| Player-made cards | The packs must say what they need | Derived, not declared: `packUsesExpansions` reads the steps (`EXPANSION_STEPS`), so a pack can't lie; the first such step is `createHex` (interpreter 4) |
| Card text | The expansion cards' English text was in `en.json` (first screen) | `en.json` holds base cards only; the client adds the expansion cards' text from their data when their code loads (`i18n.ts`) |
| Lobby | The waiting room must offer schools before the code loads | `PLAYABLE_EXPANSION_SCHOOLS` (static) drives `selectableSchools`; a test checks it equals the schools the code readies |
| Budgets | 2D app 154.0 KB and sandbox worker 89.3 KB with the code eager | 149.5 KB and 82.8 KB; budgets back down to 152 KB and 85 KB; the expansion chunk is 9 KB with its own 20 KB budget |

Bestial Forces schools go into `expansions/` the same way; summons for player-made cards would be another
`EXPANSION_STEPS` entry.

## Per-school loading and the first screen (wiz-war-pjh.7, Owyn 2026-12-12, "option B")

**Question.** Load card code per school, on demand, for the expansions; and does it make sense for every download,
the base schools and the engine included?

**Where the bytes were** (gzipped, `tools/check-bundle.mjs`, before): first screen 134.0 KB = entry 107.3 + `engine-core`
26.6. `engine-core` held **no card behaviour**: it was the base schools' card data (about 14 KB, for the English card
text in `i18n.ts`), the engine's message catalogue (about 8 KB), looks, the art manifest's menu part, the protocol and
the server messages. The rules engine and the base cards' behaviour were already off the first screen (`engine`, 57.4
KB, loaded with the game). Expansions: `engine-malefic` 9.1, `engine-bestial` 9.3 + `engine-bestial-schools` 14.6.

| Option | Finding | Choice |
|---|---|---|
| Expansion schools, one chunk each | Each school's code and data are separate modules; the shared parts are small (the hexes 0.5 KB, the creature system 9.3 KB). A match uses 1-3 of an expansion's schools | **Done**: `expansions/schools/<school>.ts`, one chunk each (`engine-hexcraft`, ... `engine-draconic`), each importing its expansion's shared chunk (`engine-malefic`, `engine-bestial`) |
| Base schools, one chunk each | The base cards' behaviour is organised by card kind (attacks, counters, neutral, items, movement), not school, and every base match uses White Cantrip plus 3 of 6 schools; the AI, Library, rules and Workshop need all of them. A split would save at most about 8 KB per match, never on the first screen, at the cost of reorganising every base card | **Not done** |
| Card data and engine messages off the first screen | The menu and lobby show no card text and only the server's messages (`net.ts` errors) | **Done**: `engine-text` (21.5 KB), loaded by `ensureEngineText()` (`i18n.ts`, `engineText.ts`) with the game, waiting room, replay, Library, rules, Workshop, tutorial and reports screens; fetched while the menu is idle after the page's load event |
| The rules engine | Already off the first screen | Renamed `engine-rules`; the waiting room prefetches it with the game screen |

**Measured** (local gzip server, Chromium network emulation, median of 5):

| | slow 4G (1.6 Mbps, 150 ms) | fast 4G (9 Mbps, 60 ms) |
|---|---|---|
| first-screen JS, before / after | 1325 / 1100 ms | 349 / 257 ms |
| entering a match: Game + rules engine, before | 620 ms | 155 ms |
| entering a match after, card text prefetched (usual) / cold | 528 / 643 ms | 136 / 173 ms |
| card text alone (fetched while idle) | 274 ms | 93 ms |
| Malefic Curses match, before / one school / all three | 210 / 181 / 234 ms | 80 / 74 / 84 ms |
| Bestial Forces match, before / one school / all three | 286 / 234-257 / 311 ms | 95 / 86-89 / 98 ms |

So 20.6 KB leave the first screen (225 ms on slow 4G); entering a match costs nothing more when the idle prefetch has
run, and at most about 115 ms more (slow 4G) when the player enters a match within the first seconds. The waiting room
loads the match's chosen schools (all its expansions' schools when they are random), so the table opens at once.

**Risks and how they are handled.**

| Risk | Handling |
|---|---|
| Determinism: a client with a subset of schools | `createGame` still refuses a match whose schools aren't loaded; schools not in a match never act (their hooks look for their own cards, objects or creatures), proven by replaying every Malefic and Bestial fixture with only its own schools loaded (`packages/client/test/schoolLoading.test.ts`) |
| Load order | Expansion cards join the deck, and hooks run, in the fixed `PLAYABLE_EXPANSION_SCHOOLS` order whatever order the chunks arrive in (`readyExpansionSchool`, `addHook` in `hooks.ts`); the same test loads the schools in reverse and compares |
| Which schools a replay needs | `matchSchools(config)` (`state.ts`) gives a match's schools from its seed without building it; `Replay.tsx` and the sandbox worker load exactly those |
| AI worker, sandbox | The worker loads the match's schools (`matchSchools`), a pack's expansion steps load Hexcraft (`packSchools`) |
| Protocol | Unchanged: the server and Node stay eager (`expansions/index.ts` imports every school in the fixed order) |
| Tests | Node tests are unchanged; client unit tests get the card text from `test/clientEngineText.ts`; `engineTextLazy.test.ts` checks the first screen has only the server messages |
