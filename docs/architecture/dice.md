# Dice rolls

Last reviewed: 2026-12-11

Every die in the game is a d4 rolled by the engine from the seeded PRNG, and every player (and spectator and
replay) sees the same roll (beads `wiz-war-v0yq`).

## Engine: one roll helper, one event

`rollDie(state, { by, for })` in `packages/engine/src/rng.ts` is the only way the rules roll a die. It takes the
next scripted die (`GameState.dice`, scenarios) or a seeded one, lets `ROLL_HOOKS` replace it (Ilmarinen's
Astrolabe), and logs a `die` event for each result:

| Field | Meaning |
|---|---|
| `type` | `'die'` |
| `playerId` | who rolled (`by`; the active player if not given) |
| `data.value` | the result, 1-4 |
| `data.for` | what for: a card definition id (shown as the card's name) or a rule key: `randomEnergy`, `evade`, `punch`, `direction`, `summon`, `boneyard`, `delay-death`, `roll` |
| `data.reroll` | `true` on the Astrolabe's second roll (`for: 'ilmarinen-s-astrolabe'`) |
| `msg` | `log.dieRoll` ("The die shows {n}.") |

The rules' own `roll` lines (e.g. "Ana rolls 3 for Fireball: 5 energy") stay as they were; the `die` event is
presentation only. Nothing in the rules reads it, so it changes no outcome:

- The AI seeds its choices on `seq` less the `die` events (`packages/ai/src/index.ts`), so it plays as before.
- `withoutDieEvents(state)` drops the events and renumbers `seq`; the golden tests
  (`packages/engine/test/golden.test.ts`) and the cross-version restore and replay digests
  (`packages/server/test/fixtures/stored/digest.ts`) compare through it, so states recorded by older versions still
  match hash for hash.

```mermaid
sequenceDiagram
  participant R as Rule (card, creature, energy)
  participant D as rollDie (rng.ts)
  participant S as GameState.log
  participant C as Clients
  R->>D: rollDie(s, { by, for })
  D->>D: scripted die or PRNG, then ROLL_HOOKS
  D->>S: die event { value, for, by }
  D-->>R: result
  S-->>C: view.log (players, spectators, replays)
  C->>C: animate the die to data.value
```
