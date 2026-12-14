# AI (`@wizwar/ai`)

Last reviewed: 2026-12-13

The computer opponents. All of it is one module, `packages/ai/src/index.ts`, used only by the server
(`packages/host/src/matchHost.ts`, through the AI worker pool in `aiPool.ts`; see [Performance](#performance)). The tutorial's wizards are not this AI: they follow scripts (see
`packages/engine/src/tutorial.ts`).

## Interface

```ts
chooseAction(state: GameState, playerId: PlayerId, ai: { style: AIStyle; seed: number; budgetMs?: number }): Action | null
```

It returns `null` when `listActions(state, playerId)` is empty, which means the decision isn't this player's. It is
handed the full `GameState`.

**Hidden information (decision, wiz-war-x0f.1)**: Competitive no longer cheats. It plans on a `beliefState`, one
determinization of what it can know: the unknown cards (the deck and every enemy hand) are shuffled and dealt back in
the same counts, which tokens of each enemy trap effect are real is guessed again (keeping the number of real ones),
and the dice get a new seed. So it can't see enemy hands, the deck order, blank traps or future rolls, and it still
beat the cheating version (see Tournament). It also models counters: a cast or item use that gives an enemy holding
cards a chance to respond is discounted by the chance one of their cards is a counter (from the share of counters among
the unseen cards, capped at 60%), scoring that case as the cards spent for nothing. Casual and Tactical still plan on the
true state: they are the easier opponents, and a single determinization makes their one-action search noisier.

## Styles

`AI_STYLES` lists `casual`, `tactical` and `competitive`. They share one algorithm and differ only in `WEIGHTS`:

| Weight | casual | tactical | competitive | Used for |
|---|---|---|---|---|
| `vp` | 150 | 200 | 220 | own victory points (opponents' count at 0.8x against) |
| `life` / `enemyLife` | 2 / 1 | 4 / 2.5 | 5 / 7 | own life, enemies' life |
| `dist` | 3 | 5 | 6 | path cost to the current goal |
| `hand` | 1 | 2 | 2 | cards in hand |
| `random` | 0.45 | 0 | 0 | chance of a random move in Move and Cast |
| `exposure` | 0 | 1.5 | 3 | being seen by enemies while below 10 life |
| `counterChance` | 0.5 | 1 | 1 | chance of considering a counter at all |
| `beam` | 0 | 0 | 3 | best first actions whose follow-ups are searched (0: one action ahead) |
| `honest` | no | no | yes | plan on a `beliefState` instead of the true state |
| `counterModel` | no | no | yes | discount casts by the chance of being countered |
| `threat` | 0 | 0 | 40 | against the leading enemy's progress: VP, plus 0.5 to 1 for a carried treasure by how near it is to their home |

## Decision flow

```mermaid
flowchart TD
  start(["chooseAction"]) --> legal{"listActions empty?"}
  legal -- yes --> none(["null"])
  legal -- no --> pend{"pending[0] kind"}
  pend -- discardToLimit --> dl["discard lowest cardValue cards"]
  pend -- "choice, pick > 1" --> pickN["choose highest cardValue options"]
  pend -- "choice, pick 1" --> sim1["bestBySim"]
  pend -- respond --> cc{"counters and rand <= counterChance?"}
  cc -- no --> pass["respond with no card"]
  cc -- yes --> sim2["bestBySim, else pass"]
  pend -- none --> phase{"turn phase"}
  phase -- discardDraw --> dd["maybe discard one junk card, then draw the most allowed"]
  phase -- moveCast --> explore{"rand < random + anti-stall?"}
  explore -- yes --> rnd["random non-ending action, 70 percent of the time"]
  explore -- no --> sim3["bestBySim over all but endPhase, threshold current score + 0.5"]
  sim3 -- "nothing better" --> endmc["endMoveCast"]
```

- **Anti-stall**: from turn 120 the exploration chance gains 0.2, and from turn 300 it gains 0.4, so even tactical and
  competitive AIs make random moves in long games.
- **Junk discard** (not casual): when at most one card may be drawn, the turn hasn't discarded yet and the hand has
  more than 3 cards, the lowest-value card is discarded if its `cardValue` is at most 2.
- **Refill to 7** (`refillHand` option, not casual): the draw replaces whatever is discarded, so before drawing the AI
  discards every card whose `cardValue` is at most 2. A 100-game base soak (`tools/expansion-soak.ts --base
  --options refillHand`, seeds 101-200) had no stuck or crashed game, with AI decision p95 44.7 ms against 40.1 ms
  without the option (+11%, from the larger hands).
- **Treasures on the Lair** (`treasuresOnLair` option): an enemy treasure still on its owner's home base counts 3
  squares further in `goalDistance`, since it sits behind locked doors and the owner's guard; kills stay worth
  chasing. The same 100-game soak with `--options treasuresOnLair` had no stuck or crashed game, decision p95
  40.4 ms (+1%).
- **Attack again after a counter** (`reattackAfterCounter` option): no special case. Once the engine gives the attack
  back, `listActions` offers attacks again and the next `chooseAction` weighs a second attack like any other
  (`packages/ai/test/ai-options.test.ts`). The 100-game soak with the option had no stuck or crashed game; its
  decision times sat within the run-to-run spread of the base soak on a loaded machine (p95 52.9 ms, base 40.1 to
  60.9 ms).
- **Classic Grimoire** (specs/019, 420k.12): its cards are scored by the same one-step simulation; the only special case
  is pathing, where `distances()` no longer charges the door cost for a door Remove Lock has unlocked. Golden games:
  `cg-*` in `packages/engine/test/golden.test.ts` (Grimoire with base schools, four schools, with both other
  expansions, under Custom Spellbook, and with the 9th edition preset's options). Soaks (`tools/expansion-soak.ts
  --expansion classic-grimoire`, 30 games each, seeds 1-30 and 31-60, on a loaded machine): no stuck or crashed game;
  decision p50 3.4-3.5 ms against Malefic Curses' 2.8-3.5 ms, p95 50-55 ms against 39-42 ms. The p95 gap is above the
  15 % target and was followed up in wiz-war-420k.17 (below).
- **Grimoire decision cost** (wiz-war-420k.17). Profiling (`node --cpu-prof` on the soak, and the soak's
  `--breakdown`: decision time, simulations and legal actions by context, by chosen action and by each card held)
  showed a simulation costs the same in Grimoire and Malefic Curses matches; Grimoire decisions simply had about 17 %
  more simulations, from about 10 % more legal actions (Wall of Shadow's border lines, Teleport Foe's landings, Power
  Run's amounts, each repeated per energy choice, and bigger hands of counters and conditional cards). Fixes, none of
  which touch other matches: Grimoire spells whose energy changes nothing are `energyless` and offered without energy
  cards (engine); the search keeps only the 3 shadow lines nearest an enemy, the 6 farthest landings per Teleport Foe
  target, the biggest Power Run that keeps 5 life and Swap Sectors that move the AI's own sector
  (`capShadowLines`, `capTeleportFoe`, `capSelfSpells`); and Grimoire matches search with 80 % of the candidates
  (`budgetFor`). Only the `cg-*` golden games changed. 30-game soaks after: seeds 1-30 p95 39.9 ms against Malefic
  Curses' 37.9 ms (+5 %), seeds 31-60 41.4 ms against 34.7 ms (+19 %), about +12 % over both.
- **Drag threat** (Grimoire matches only): `evaluate` takes 4 points per own treasure lying in a straight line of
  sight within 5 squares of an enemy (`dragExposure`), since Drag can pull it away. The 9th edition deck
  (`--deck ninth-edition`, 30 games): no stuck or crashed game, p50 3.6 ms, p95 48 ms.
- `cardValue` is the energy value, plus 4 for attacks, 3 for counters and items, and 1 for energy cards.

## Creatures (Bestial Forces)

`packages/ai/src/creatures.ts`. A creature's activation is one compound action: `simulate` follows
`activateCreature` with a greedy plan (attack the weakest foe in reach, else step toward the nearest one, then end),
so each creature adds one candidate, not a branch per step (`prune` always keeps them, kind `creature`), and only at
the first ply (`extend` leaves activations out). The plan reads the creature's own options (`CREATURE_RULES.planOptions`),
not the full legal-action list. In a real activation `chooseAction` plays the same plan step by step
(`creaturePlanStep`), simulating creature attack spells cast through the creature against it. `evaluate` adds `creatureValue`
(life and closeness to foes, mine minus the enemies') only when creatures exist. Casual activates its creatures
without search. Test: `packages/ai/test/ai-creatures.test.ts`.

## Search: `bestBySim`, `extend`, `simulate`, `evaluate`

Every candidate is simulated one action ahead (`MAX_CANDIDATES` 70; with a beam, at most 6 targets per card, wizard
targets first, and 3 wall targets in all, since a cast at a wall is costly to simulate). With `beam` (Competitive), the
best 3 first actions that leave it still on its Move and Cast are extended greedily (`extend`: 16 candidates per step)
up to 3 actions deep, and a line is worth the best state along it, since the turn can stop anywhere. That is
intra-turn planning: walk into sight, then attack. The search spends at most `SIM_BUDGET` (120) simulations, a count
rather than a clock, so the same state and seed give the same action. The server also passes `budgetMs` (250 ms,
`AI_BUDGET_MS` in `packages/host/src/matchHost.ts`): past it the search stops adding simulations and returns its best so
far, so under load a decision may differ from an unbudgeted rerun (replays don't rerun the AI: they read the action
log). `lastSearch` records the last search's simulations, depth and whether it was cut short.

```mermaid
sequenceDiagram
  participant C as chooseAction
  participant B as bestBySim
  participant S as simulate
  participant E as engine applyActionMut
  participant V as evaluate
  C->>B: legal actions, weights, rng
  B->>B: over 70 candidates, keep move/punch/pickup/pass, sample the rest
  loop each candidate
    B->>S: action
    S->>S: scratch copy: clone the state, share cards and squares, copy edges, empty the log
    S->>E: apply the action
    S->>E: auto-resolve up to 20 pending decisions, everyone passes
    S-->>B: new state, or null if illegal
    B->>V: score plus tiny random tie-break
  end
  B-->>C: best action above the threshold, or null
```

`evaluate(state, me, weights)`:

- 1e6 when I won, -1e6 when someone else won, -1e5 when I'm dead.
- Otherwise: VP, life, enemies' life and VP, enemies' stun (+4 each), -30 per living enemy, +70 when carrying an enemy
  treasure, -30 per own treasure stolen, hand and items (+3 each), own lasting effects (+3 each), own stun (-6).
- **Goal distance**: a Dijkstra search (`distances`) from the wizard. Blocking walls (no `maxCracks`) can't be
  crossed. Breakable walls cost +10, others' doors +6, fire +4, stone blocks +12, thorn bushes +4, rose bushes and
  tacks +3, and the search stops at cost 60. The goal is home when carrying an enemy treasure. Otherwise it's the
  nearest loose enemy treasure that isn't already scoring, or an enemy wizard: a thief or a wizard on 6 life or less
  costs +1, anyone else +6. The weighted distance is subtracted. When it's my Move and Cast, movement left (up to the
  distance) adds a little.
- **Exposure**: below 10 life, each enemy that can see me costs `exposure x (10 - life)`.
- **Threat** (Competitive): `threat x` the leading enemy's progress (see Styles).
- **Hexes** (expansion matches only, specs/013-malefic-curses): a hex square adds its `HEX_COST` (Pain and Lethargy
  +4, Amnesia and Teleportation +3) to the path cost of every wizard, the caster included; each of my hexes scores
  `2 + 2 x (4 - distance to my home or nearest treasure)`, so hexes guard where enemies must walk. Prismatic Mist adds
  +2 on each of its squares; a Boneyard costs +3 like a rose bush.

`distances` is a Dijkstra search on a binary heap.

## Custom Spellbook draft

`draftSchool(free, mine, seed)` picks a school for an AI-only group (and finishes any draft at start): attacks count
1.5, counters 1 (2 if its group has none yet), items 0.5, and a seeded tiebreak. In play the belief state shuffles
each group deck (`groupDecks`) so the AI never peeks at its draws.

## Determinism and the server

All randomness comes from `rand`, a mulberry32-style PRNG seeded with `(ai.seed ^ state.seq * 2654435761)`. The same
state and seed always give the same action, so AI turns replay exactly from the action log (see
[replay-persistence.md](replay-persistence.md)).

```mermaid
sequenceDiagram
  participant MM as MatchManager
  participant T as "timer ai:<matchId>"
  participant AI as chooseAction
  participant EN as engine
  MM->>MM: kick(m), actor is an AI seat or a human seat taken over by the AI
  MM->>T: schedule aiStep after aiDelay, default 500 ms
  T->>MM: aiStep(m, pid, style)
  MM->>AI: decide, seed = seq x 7919 + seat index, span wizwar.ai.decide
  AI-->>MM: action
  MM->>EN: apply. If it throws, apply the last legal action instead
  MM->>MM: push action, persist, kick, broadcast
```

- An AI seat plays its own style. A human seat with `aiTakeover` (three timeouts in a row with the `ai` disconnect
  policy) plays as `tactical`.
- Timeouts on a human's pending choice also go through `decide(..., 'tactical', seq)`.
- Metrics: `aiDecision` duration by style (`packages/server/src/metrics.ts`).

## Tests

- `ai.test.ts` plays whole AI-only matches with 2 to 4 players and mixed styles, and checks each finishes with a winner.
- `ai-strength.test.ts` checks that Competitive beats Casual more often than not.
- `ai-search.test.ts` checks the belief state (own hand kept, unknown cards reshuffled in the same counts), that a
  decision without a time budget is deterministic, and that a decision cut short by `budgetMs` is still legal.
- `ai-expansions.test.ts` (slow lane): 12 seeded games with Hexcraft, Chaos and Necromancy (with base schools) across all styles must
  finish, cast expansion cards, and trigger the AI's own hexes no more often than its opponents' hexes.
- `ai-styles.test.ts` (SC-003, wiz-war-x0f.2; slow lane only, `npm run test:ai-slow`, as it takes a few minutes of
  CPU): about 300 Move and Cast positions are recorded from four 3-player Tactical games; every style decides on the
  same positions, and each batch of 25 gives one feature vector per style: how often it passes up the action that looks
  best one action ahead by its own weights (random play, lookahead or guessing hidden cards), how often it takes the
  action a neutral yardstick rates best, and its mean regret against that yardstick (risk and randomness). A
  leave-one-out nearest-centroid classifier must label at least 80% of the samples correctly (it scores about 85 to 90%;
  Casual is told apart by randomness and regret, Competitive from Tactical by passing up its own greedy choice).
  `styleProbe.ts` holds the probe.

## Tournament

`npm run ai:tournament -- [games] [players] [a] [b] [startSeed]` (`tools/ai-tournament.ts`) plays side `a` against `b`
over seeded games with rotating seats and prints the win rate with a 95% Wilson interval and decision times. A side is
a style of the current AI, or `old:<style>` for `packages/ai/test/baseline.ts`, a frozen copy of the AI before
wiz-war-x0f.1. `AI_BUDGET_MS` gives the current AI the server's time budget. Results on 2026-12-05 (no time budget):

| Match-up | Players | Games | Win rate (95% CI) | Fair share |
|---|---|---|---|---|
| Competitive vs old Competitive | 2 | 100 | 66.0% (56.3 to 74.5%) | 50% |
| Competitive vs old Competitive | 3 | 60 | 43.3% (31.6 to 55.9%) | 33% |
| Competitive vs old Competitive | 4 | 40 | 27.5% (16.1 to 42.8%) | 25% |
| Competitive vs Casual | 2 | 40 | 85.0% (70.9 to 92.9%) | 50% |
| Competitive vs Tactical | 2 | 40 | 55.0% (39.8 to 69.3%) | 50% |
| Tactical vs old Tactical | 2 | 40 | 45.0% (30.7 to 60.2%) | 50% |

The 2-player gain is significant; 3 and 4 players lean the same way but need more games. Tactical is unchanged in
strength, and Casual stays easy to beat.

## Performance

`npm run ai:perf -- moves [games] [players] [budgetMs]` and `npm run ai:perf -- load [matches] [seconds] [budgetMs]
[players] [workers]` (`tools/ai-perf.ts`). One search runs on one thread, so the `moves` numbers are single-core
whatever the host's core count. They are from an Apple Silicon laptop (a 2-vCPU cloud host's core is roughly 1.5 to
2x slower) on 2026-12-05, with the server's 250 ms budget, measured before and after wiz-war-x0f.5 back to back on
the same machine. The machine was shared with other jobs, so the absolute numbers are noisier than the before/after
ratios (the earlier figures on this page, from a quieter run, were 2 players 20/156/338 ms, 4 players 80/310/632 ms).

| Competitive, against old Competitive | Median move | p95 | Max | Simulations per second | Cut short by the budget | Depth 3 reached |
|---|---|---|---|---|---|---|
| 2 players, 20 games, before | 35 ms | 255 ms | 473 ms | 438/s | 7.2% | 84% of searches |
| 2 players, after | 15 ms | 74 ms | 273 ms | 1282/s | 0.2% | 83% |
| 3 players, 12 games, before | 46 ms | 266 ms | 467 ms | 425/s | 7.1% | 80% |
| 3 players, after | 23 ms | 98 ms | 727 ms | 992/s | 0.9% | 82% |
| 4 players, 10 games, before | 27 ms | 156 ms | 466 ms | 704/s | 2.7% | 84% |
| 4 players, after | 19 ms | 98 ms | 410 ms | 1119/s | 2.5% | 84% |

Without the budget the searches are identical before and after (same decisions), so that isolates the engine work: 4
players, 4 games went from median 35 / p95 431 / max 1069 ms and 340 simulations per second to 18 / 128 / 373 ms and
854 per second (2.5x); 2 players, 6 games from 976 to 1256 per second.

What changed in the engine (wiz-war-x0f.5): line of sight tests each edge's geometry before looking the edge up,
without building key strings or point objects; on-board checks use a per-board occupancy grid; the square list, edge
keys and parsed edge keys are cached (squares never change; edges do, so their state is always read live); and
applying a cast or item use aimed at a wall, door or object only checks that target (`CastCtx.only`), where before
validating a cast at a wall re-checked line of sight to every edge on the board, the 100 to 600 ms simulations that
the budget couldn't interrupt. `packages/engine/test/losEquivalence.test.ts` checks the new line of sight against a
frozen copy of the old code, and the narrowed validation against the full list, over seeded random games. A search
still overshoots its budget by at most one simulation plus one `listActions`; the worst seen is now about 0.4 to
0.7 s on a busy machine. The old Competitive opponent in these runs still clones whole states, which is now the
largest item in the profile; Competitive's own `scratch` copy shares the board's static parts.

**Off the event loop**: the server runs AI decisions in a worker-thread pool (`packages/server/src/aiPool.ts`,
`AI_WORKERS`, default one per spare core up to 4, `0` for inline). The state goes over by structured clone, the
worker runs `chooseAction` with the budget, and the same input gives the same action as inline (`aiPool.test.ts`).
A result is applied only if the match is still at the same step; jobs of a match that ended are cancelled; a worker
that can't start, crashes or hangs past 10 s is replaced and that decision made inline, and if no worker can start
every decision is inline. Human time-out decisions stay inline.

Concurrent all-Competitive matches paced like the server (one decision per 500 ms per match), 60 s each, before (the
AI inline on the event loop) and after (4 AI workers). CPU is the whole process, all threads:

| Matches | Before: CPU, event-loop delay p50 / p99 / max | After, inline AI | After, 4 workers | Decision wait p95 (workers) |
|---|---|---|---|---|
| 4 two-player | 32%, 11 / 103 / 360 ms | 22%, 11 / 71 / 410 ms | 26%, 11 / 17 / 66 ms | 104 ms |
| 8 two-player | 52%, 11 / 320 / 558 ms | 41%, 11 / 152 / 641 ms | 51%, 10 / 17 / 92 ms | 130 ms |
| 8 four-player | 73%, 11 / 336 / 576 ms | 54%, 11 / 309 / 1495 ms | 75%, 11 / 18 / 73 ms | 163 ms |

With workers the main thread is about 4% busy (event-loop utilisation) whatever the AI load, and the event-loop delay
p99 stays under 20 ms (a 10 ms timer resolution is the floor); the earlier quieter-machine run had 237 / 501 / 1160 ms
p99 for these three rows inline. Capacity is now bounded by cores, not the event loop: 8 four-player matches use
about three quarters of one core, so the default 4 workers hold roughly 40 such matches before decisions queue.

**Native core (wiz-war-x0f.4)**: not triggered. Its prerequisites are done: the engine hot paths are optimised (2.5x
more simulations per second in 4-player games) and AI decisions are off the event loop. The budget now cuts 0 to 3%
of searches and depth 3 is reached in over 80%, so quality holds, and the event loop stays responsive under load.
Revisit only if the AI worker pool saturates (decision waits well past the budget at realistic load) or a deeper
search is wanted.
