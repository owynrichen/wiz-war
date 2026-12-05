# AI (`@wizwar/ai`)

Last reviewed: 2026-12-05

The computer opponents. All of it is one module, `packages/ai/src/index.ts`, used only by the server
(`packages/server/src/match.ts`). The tutorial's wizards are not this AI: they follow scripts (see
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
- `cardValue` is the energy value, plus 4 for attacks, 3 for counters and items, and 1 for energy cards.

## Search: `bestBySim`, `extend`, `simulate`, `evaluate`

Every candidate is simulated one action ahead (`MAX_CANDIDATES` 70; with a beam, at most 6 targets per card, wizard
targets first, and 3 wall targets in all, since a cast at a wall is costly to simulate). With `beam` (Competitive), the
best 3 first actions that leave it still on its Move and Cast are extended greedily (`extend`: 16 candidates per step)
up to 3 actions deep, and a line is worth the best state along it, since the turn can stop anywhere. That is
intra-turn planning: walk into sight, then attack. The search spends at most `SIM_BUDGET` (120) simulations, a count
rather than a clock, so the same state and seed give the same action. The server also passes `budgetMs` (250 ms,
`AI_BUDGET_MS` in `packages/server/src/match.ts`): past it the search stops adding simulations and returns its best so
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

`distances` is a Dijkstra search on a binary heap.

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
[players]` (`tools/ai-perf.ts`). The AI runs on the server's one event-loop thread, so its cost is single-core whatever
the host's core count; these numbers are from an Apple Silicon laptop core (a 2-vCPU cloud host's core is roughly 1.5
to 2x slower), on 2026-12-05, with the server's 250 ms budget:

| Competitive, against old Competitive | Median move | p95 | Max | Simulations per search, per second | Cut short by the budget | Depth 3 reached |
|---|---|---|---|---|---|---|
| 2 players, 20 games | 20 ms | 156 ms | 338 ms | 39, 805/s | 2% | 82% of searches |
| 3 players, 12 games | 36 ms | 254 ms | 475 ms | 39, 515/s | 6% | 79% |
| 4 players, 10 games | 80 ms | 310 ms | 632 ms | 31, 213/s | 30% | 80% |

A search overshoots its budget by at most one simulation plus one `listActions`, but those can cost 100 to 600 ms
when a card can target any wall in sight: validating a cast at a wall makes the engine re-list every target with line
of sight. Without the budget the worst 3-player decision took 29 s.

Concurrent all-Competitive matches paced like the server (one decision per 500 ms per match, one event loop):

| Matches | CPU | Event-loop delay p50 / p99 / max |
|---|---|---|
| 4 two-player | 42% of a core | 10 / 237 / 496 ms |
| 8 two-player | 62% | 11 / 501 / 934 ms |
| 8 four-player | 68% | 13 / 1160 / 1637 ms |

**Native core (wiz-war-x0f.4)**: not triggered yet. The budget is hit in 2 to 30% of searches but depth 3 is still
reached in about 80%, so quality holds; CPU from concurrent matches does limit capacity (about 8 matches per core before
the event-loop delay hurts other players), and engine line-of-sight and target validation dominate profiles, but the
trigger's prerequisites, JS optimisation of those hot paths and moving AI decisions off the event loop into worker
threads, come first (wiz-war-x0f.5). Re-measure after that.
