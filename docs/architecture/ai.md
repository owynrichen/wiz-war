# AI (`@wizwar/ai`)

Last reviewed: 2026-12-02

The computer opponents. All of it is one module, `packages/ai/src/index.ts`, used only by the server
(`packages/server/src/match.ts`). The tutorial's wizards are not this AI: they follow scripts (see
`packages/engine/src/tutorial.ts`).

## Interface

```ts
chooseAction(state: GameState, playerId: PlayerId, ai: { style: AIStyle; seed: number }): Action | null
```

It returns `null` when `listActions(state, playerId)` is empty, which means the decision isn't this player's. It reads the
full `GameState` (not the player's `viewFor` view). This is a known simplification: the AI's simulations can see
hidden hands and traps.

## Styles

`AI_STYLES` lists `casual`, `tactical` and `competitive`. They share one algorithm and differ only in `WEIGHTS`:

| Weight | casual | tactical | competitive | Used for |
|---|---|---|---|---|
| `vp` | 150 | 200 | 220 | own victory points (opponents' count at 0.8x against) |
| `life` / `enemyLife` | 2 / 1 | 4 / 2.5 | 5 / 4 | own life, enemies' life |
| `dist` | 3 | 5 | 6 | path cost to the current goal |
| `hand` | 1 | 2 | 2 | cards in hand |
| `random` | 0.45 | 0 | 0 | chance of a random move in Move and Cast |
| `exposure` | 0 | 1.5 | 3 | being seen by enemies while below 10 life |
| `counterChance` | 0.5 | 1 | 1 | chance of considering a counter at all |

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

## Search: `bestBySim`, `simulate`, `evaluate`

The search looks one action ahead.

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
    S->>S: structuredClone state, but share cards and empty the log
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

`packages/ai/test/ai.test.ts` plays whole AI-only matches with 2 to 4 players and mixed styles, and checks that each
one finishes with a winner. `ai-strength.test.ts` checks that competitive beats casual more often than not.
