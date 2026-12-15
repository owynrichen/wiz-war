# Dice rolls

Last reviewed: 2026-12-15

Every die in the game is a d4 rolled by the engine from the seeded PRNG, and every player (and spectator and
replay) sees the same roll (beads `wiz-war-v0yq`).

## Engine: one roll helper, one event

`rollDie(state, { roller, purpose })` in `packages/engine/src/rng.ts` is the only way the rules roll a die. It takes
the next scripted die (`GameState.dice`, scenarios) or a seeded one, lets `ROLL_HOOKS` replace it (Ilmarinen's
Astrolabe), tells `ROLL_LISTENERS` (which must not change the state), and logs a `die` event:

| Field | Meaning |
|---|---|
| `type` | `'die'` |
| `playerId` | who rolled (`roller`; the active player when it is `null`) |
| `data.value` | the result, 1-4 |
| `data.purpose` | what for: a rule key (`summon`, `random-energy`, `evade-gnome`, `punch-werewolf`, `random-direction`, `grendel`, ...) or a card's key (`prismatic-bolt`, `planar-call`, ...) |
| `data.rerolled` | only when a reroll hook (Ilmarinen's Astrolabe) replaced the roll: the first result; `msg` is then `log.dieReroll` and the client plays its reroll sound |
| `msg` | `log.dieRoll` ("The die shows {n}.") |

The rules' own `roll` lines (e.g. "Ana rolls 3 for Fireball: 5 energy") stay as they were; the `die` event is
presentation only. Nothing in the rules reads it, so it changes no outcome:

- `rulesSeq(state)` is `seq` less the `die` events. The AI seeds its choices on it (`packages/ai/src/index.ts`) and
  the Astrolabe's once-per-moment flag keys on it (`cards/mythology.ts`), so both behave as before.
- `withoutDieEvents(state)` drops the events and renumbers `seq`; the golden tests
  (`packages/engine/test/golden.test.ts`) and the cross-version restore and replay digests
  (`packages/server/test/fixtures/stored/digest.ts`, `packages/client/test/expansionRestore.test.ts`) compare through
  it, so states recorded by older versions still match hash for hash.

```mermaid
sequenceDiagram
  participant R as Rule (card, creature, energy)
  participant D as rollDie (rng.ts)
  participant S as GameState.log
  participant C as Clients
  R->>D: rollDie(s, { roller, purpose })
  D->>D: scripted die or PRNG, then ROLL_HOOKS
  D->>S: die event { value, purpose }
  D-->>R: result
  S-->>C: view.log (players, spectators, replays)
  C->>C: animate the die to data.value
```

## Client: the big die

`packages/client/src/DiceRoll.tsx` (lazy, its own chunk; never on the first screen) is mounted by `Game.tsx` and
`Replay.tsx` over the board. For each batch of new `die` events (up to three dice, e.g. Planar Call's two) it shows:

- **2D**: a painted ivory d4 (SVG), ringed in the roller's team colour, spinning through a fixed run of faces
  (`tumbleFace`, no client randomness) and landing on `data.value`.
- **3D**: `DiceRoll3D.tsx` (lazy): the table's approved die model (`assets/models/die.glb`, `d4.ts` gives its resting
  turn for each result) in a small transparent canvas of its own, so it stays big and centred whatever the board
  camera does, thrown over a team-coloured glow. Its canvas takes no pointer events (`pointerEvents: 'none'`), so a tap
  while the result shows reaches the board under it (wiz-war-pjh.1.25). The painted die stands in while it loads. The small die thrown beside
  the roller on the 3D table (`Tabletop3D.tsx` `Dice`) follows the same `die` events.
- A caption ("Ana rolls for summoning", then the number and "Ana, for summoning"); the purpose is the card's name
  `dice.for.<purpose>` in `data/locales/en.ui.json`, or the name of the one card whose id ends in the purpose
  (`prismatic-bolt` is Prismatic Bolt); a unit test checks every purpose in the engine has one.

| Rule | How |
|---|---|
| Never blocks input for long | only the tumble (at most 940 ms, 60% of the 1.6 s shown) has a full-screen tap catcher; a tap or Escape skips to the result; after landing input goes straight through while it fades |
| Reduced motion | no tumble: the result shows at once, without the fade |
| Screen readers | a `role="status"` region reads "Ana rolled 3 for summoning"; the game log hides `die` events (the rules' own `roll` line is still there) |
| Catch-up replay | `Game.tsx` passes 80% of `CATCH_UP_STEP_MS` while a catch-up plays, so the die fits each compressed step |
| Replays | `Replay.tsx` passes 90% of the step time while playing; stepping back clears it; the die shows for steps taken after the replay opened |
| Phones | sized in `vmin` (`diceRoll.css`), caption wraps under `90vw` |
| Sound | `sfx.ts` plays `die-tumble` (sheet `sfx-dice`: Owyn's pick, the `anikadebeer` recording, approved 2026-12-12) for each `die` event; the `roll` line is silent. Its first table hit is 0.94 s in, so the full tumble (`TUMBLE_MAX_MS`) ends as the dice hit the table |

Tests: `packages/engine/test/dieEvents.test.ts`, `packages/client/test/diceRoll.test.ts`, and the e2e
`packages/client/e2e/dice.mjs` (suites `dice` with the replay, `dicePhone` under reduced motion, `diceMulti` with two
players seeing the same number, `dice3d`, and `dice3dNoGl`, where the 3D die's canvas gets no WebGL context and
the painted die stands in, and `dice3dSlow`, with the page's CPU slowed 4 times), on `packages/client/e2e/dice-scenario.json` (a summon with the die fixed at 3).
The 3D die has its own canvas; if it fails (no WebGL context to spare beside the board's), an error boundary in
`DiceRoll.tsx` swaps in the painted die, so the roll still lands (wiz-war-mn0m). The landed die's time on screen starts once the landing has rendered, not
when the tumble timer fires: on a busy page the landing used to render in the same pass as the removal and never
showed (wiz-war-mn0m).
