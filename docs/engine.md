# Engine, data contracts & protocol

## Engine (`@wizwar/engine`)

The engine is a pure, deterministic state machine. All randomness — shuffles and
die rolls — comes from a seeded PRNG stored in `GameState.rng`, so a match can be
replayed exactly from its `MatchConfig` and the ordered list of actions.

```ts
import { newGame, applyAction, applyActionMut, listActions, viewFor } from '@wizwar/engine';

let s = newGame({ seed: 'abc', side: 'A', players: [{ id: 'p0', name: 'Ann' }, { id: 'p1', name: 'Bo' }] });
const legal = listActions(s, 'p0');          // LegalAction[] with { action, label, kind, cardId? }
s = applyAction(s, { playerId: 'p0', action: legal[0].action }); // returns a new state; throws RuleError if illegal
const view = viewFor(s, 'p1');               // redacted per-player view (hidden hands, deck, RNG)
```

- `applyActionMut` mutates in place; it's faster and is what the server and AI use.
- **Whose input is needed:** `s.pending[0]?.playerId`, or otherwise the active
  player, `s.players[s.turn.active]`.
- `s.winner` is set when the game ends. If everyone left dies in one action, the active wizard dies first and
  cannot win: the first of the others alive before the action, in turn order, wins (R-17a, specs/018; `RULES_VERSION` 2; the current version is 3, bumped when Rotate Sector began to carry creatures, hexes and mist).
- **Classic Grimoire fields** (specs/019, absent in base games): `board.closedSeams` (closed wrap seams and portal
  pairs; `step()` returns null across them), `Edge.unlocked` (a door anyone opens) and the `'shadow'` edge overlay
  (blocks LOS only).
- **The 9th edition deck** (`MatchConfig.deck: 'ninth-edition'`, specs/019 §7): one shared deck from
  `data/cards/decks/ninth-edition.json` instead of the schools; absent in every other match.
- **9th edition options** (`MatchConfig.options`, specs/018, all off by default so base games and replays don't
  change): `refillHand` deals 7 cards (`REFILL_HAND` in `state.ts`) and lets the draw (`maxDraw`) refill the hand to
  its limit instead of drawing up to 2; `treasuresOnLair` puts both of a wizard's treasures on their home base at
  setup (`newGame`) instead of on the sector's treasure start squares; `reattackAfterCounter` gives the active
  wizard's attack back (`turn.attacks` minus 1, a `reattack` log entry) when their attack frame resolves canceled.
  The waiting room's "9th edition feel" preset (`NINTH_EDITION` in `packages/client/src/WaitingRoom.tsx`, R-19) turns
  these three on with `heavyItems` and `permanentCreations`; the engine sees only the five options.

### State model (`types.ts`)

- `board`: squares `"x,y"`, and edges keyed `h:x,y` (top side of square x,y) and
  `v:x,y` (left side). Each edge is `open`, `wall`, or `door`, with a crack count,
  `maxCracks` (`null` means indestructible), `homeOf` for doors, and optional
  `overlay: 'fire'`.
- `players`: position, life, hand, carried items, stun tokens, carried
  treasure, kill victory points, and current transformation.
- `effects`: maintained or persistent spells (temporary spells carry `tokens`).
- `objects`: dropped items and created objects (rosebush, stone block, dust
  cloud, tacks, trap tokens).
- `stack`: frames being resolved. A frame is a spell, an item use, a punch, or
  a treasure pickup.
- `pending`: decisions the engine is waiting for:
  - `respond`: a counter-spell window
  - `discardToLimit`
  - `choice`: a multi-step card, such as Thought Steal or Brain Burn
- `turn`: phase (`moveCast` or `discardDraw`), movement points, attacks this
  turn, the stunned flag, and per-turn flags.

### Turn flow and counters

1. Casting a spell, using an item, punching, or picking up a treasure pushes a
   **frame**.
2. Every other living player is asked in turn order, starting with the active
   player. Players who have no legal response are skipped.
3. A counter spell pushes its own frame, which can itself be countered. When the
   counter resolves, the player who cast it may respond again.
4. When nobody responds, the top frame resolves.

`advance()` drives this loop plus the phase transitions until input is needed.

### Cards

`data/cards/schools/*.json` holds the printed data for each card: type, range,
traits, duration, energy value, rules text, and image paths.

Card behavior lives in `packages/engine/src/cards/*.ts`. Each behavior is
registered under the card's name slug, so cards that appear in several schools
share one implementation. An implementation provides:

- `variants(ctx)`: every legal target/option combination for casting on your
  turn.
- `counterVariants(ctx, frame)`: legal responses to a frame.
- `resolve(state, frame)`: applies the effect.
- Optional item hooks: `itemUses`, `itemCounterUses`, `resolveUse`,
  `onAcquire`, and `onLose`.

### Player-made cards

`MatchConfig.customCards = { pack, mode, replaces?, hash? }` carries a whole card pack
(`wizwar-pack@1`, `packages/engine/src/custom/schema.ts`; design in `specs/012-card-creator/`). `createGame`
validates and installs its cards into `CARD_DEFS` (ids `u-…`, never a base id), then either drops one school
(`mode: 'replaceSchool'`, `replaces` or the last school chosen) or keeps all of them (`'addToDeck'`), and adds each
custom card's copies to the deck. `implKey` keys custom cards by id; a sealed clone (`behavior.kind: 'builtin'`)
runs its base card's code with its changed numbers (`BUILTIN_PARAMS`, read through `num(frame, key, default)`). Base
cards have no `params`, so their behaviour is unchanged. A building-block card (`behavior.kind: 'blocks'`,
`custom/blocks.ts`) is played by `custom/interpret.ts`, registered by id when installed. Replays need nothing else: the pack is in the config.

Passive items' numbers come from the modifier table (`modifiers.ts` `ITEM_MODS`, `itemStat`: Speedstone, Brainstone,
Bloodshard, Powerstone, Spellstone, Mightstone, Visionstone's sight through one wall; phase 4 of specs/012-card-creator), and forms' numbers from
`FORM_MODS` (`formMods`: speed, punch, damage taken). Statuses (Strength, Shatter, Invisible, Adrenaline's extra attack,
Featherweight, Homunculus's ward, Pain Link) are asked through the status table (`statuses.ts` `hasStatus`,
`EFFECT_STATUS`), which also answers for building-block statuses. Global spells' effects on the board come from the global rule table
(`globals.ts` `GLOBAL_RULES`: Fog limits sight, Gravity stops pick-ups, Flood blocks Fire cards; `losLimit`,
`noPickUp`, `traitBlocked`). Other passive items and the forms' special rules are handled by
rule queries
in `rules.ts`, such as `baseSpeed`, `handLimit`, and `damageWizard`.

## Data files

- `data/cards/schools/<school>.json`: an array of
  `{ id, name, school, type, range, traits[], duration, energyValue, text, copies, images[], notes }`.
- `data/cards/expansions/<school>.json`: the Malefic Curses and Bestial Forces schools, same shape plus `expansion`,
  and where printed `randomEnergy` (die icon), `energyKind` (`flash`, `random`, `totem`), `reprintOf`, `creature`
  (`{ speed, life }`), range `sector` and type `creatureAttack`. A school's code imports its own file and calls
  `readyExpansionSchool(school, cards)` once every card is built: only then are its cards in `EXPANSION_CARDS` and
  `CARD_DEFS` (and in the client bundles), and a match draws them only when its
  `MatchConfig.expansions` lists the expansion (`selectableSchools`, `chooseSchools`). Absent `expansions` is the
  base game, unchanged (specs/013-malefic-curses). Expansion cards join `EXPANSION_CARDS` in the fixed
  `PLAYABLE_EXPANSION_SCHOOLS` order and their hooks run in that order too (`addHook`, `hooks.ts`), whichever order a
  client loads the schools in; `matchSchools(config)` gives a match's schools from its seed without building it, so the
  client loads exactly those first (wiz-war-pjh.7, [expansions.md](architecture/expansions.md#loading-on-demand-wiz-war-pjh5-pjh7)).
  Board moves reach expansion pieces the same way: `rotateSector` moves wizards, objects, treasures and homes, then
  calls the `SQUARES_MOVED` hooks with a `SquareMove` (which squares move, where to, how facings turn), and creatures,
  hexes and Prismatic Mist follow (wiz-war-g57v; Swap Sectors and Trade Lairs in specs/019 reuse it).
  School and expansion names alone live in `schools.ts` and the message formatter in `msgFormat.ts`, so the client's
  first screen needs no card data.
- `data/cards/schools/black-cantrip.json`: Black Cantrip, a duplicate of White Cantrip used only by the Custom
  Spellbook rule (`MatchConfig.spellbooks`: two groups drawing from `GameState.groupDecks`, specs/015). Hexes, teleportation and the other expansion rules:
  `docs/architecture/expansions.md`.
- `data/boards/sectors.json`: `{ size: 5, sectors: [{ id: "blue-A", color, side, image, home: [x,y], treasureStarts: [[x,y],…], hWalls[6][5], vWalls[5][6] }] }`.
  - `hWalls[r][c]` is the edge above row `r` in column `c`.
  - `vWalls[r][c]` is the edge to the left of column `c` in row `r`.
  - To check a digitized sector against its image, run
    `python3 tools/render_sectors.py`.
- `specs/001-wizwar-multiplayer/scenarios/*.json`: canonical rules scenarios,
  executed by `packages/engine/test/scenarios.test.ts`.

## Network protocol (WebSocket `/ws`, JSON)

Client → server:

| `t` | Fields | Notes |
|-----|--------|-------|
| `auth` | `token?`, `name?`, `protocol?` | Must be sent first. Reusing a stored token resumes the same guest and seat. `protocol` is the client's `PROTOCOL_VERSION` (absent counts as 1). |
| `rename` | `name` | |
| `create` | `settings` | `{ name, maxPlayers, side, schools (3 or null), victoryPoints, reconnectSeconds, disconnectPolicy: 'ai' \| 'forfeit', responseSeconds, turnSeconds, aiFill }` |
| `join` | `matchId` | Joining a match that has started makes you a spectator. |
| `leave` | | Leaves the match you are in. |
| `configure` | `matchId`, `patch: { settings?, seats?: [{ index, seat: 'open' \| 'casual' \| 'tactical' \| 'competitive' }] }` | Host only |
| `start` | `matchId` | Host only |
| `action` | `matchId`, `action` | An engine `Action`, usually taken from `actions[i].action` |
| `look` | `look` | The player's wizard appearance |
| `lang` | `lang` | The player's interface language |
| `ready` | `matchId` | This client's table has loaded: the clocks may run |
| `caughtUp` | `matchId` | The catch-up replay ended or was skipped |
| `draft` | `matchId`, `school` | Custom Spellbook: pick a school for your group (protocol 3) |
| `resync` | `matchId` | A `state` patch didn't fit; ask for the full view again (protocol 5) |

Every message may also carry `traceparent` / `tracestate`. The schema, versioning and contract tests are in
[architecture/components.md#websocket-protocol](architecture/components.md#websocket-protocol).

Server → client:

- `welcome { guestId, token, name, look, lookChosen, lang, serverVersion, clientVersion, protocol, minProtocol }`
- `lobby { matches }`
- `match { match, seat }`
- `state { matchId, view, actions, seat, timer }`, where `timer` is
  `{ playerId, kind: 'turn' | 'response', remainingMs }` or `null`
- `catchup { matchId, from, views, missed }`: the views of the moves this player missed
- `error { message, msg? }`
- `reload { protocol, message, msg }`: the client's protocol is older than the server serves; it shows a reload dialog

HTTP (card packs, specs/012-card-creator): `POST /api/packs`, `GET /api/packs/:code`, `GET /api/matches/:id/cards` and
the rest in [architecture/card-creator.md](architecture/card-creator.md).

HTTP: `GET /api/health`, `GET /api/version`, `GET /api/matches`,
`GET /api/matches/:id/replay` (finished matches only; 409 otherwise), and `/assets/*` (card and board
art). Also: problem reports (`/api/reports`, [problem-reports.md](architecture/problem-reports.md)), telemetry and
analytics (`/api/telemetry/*`, `/api/client-errors`, `/api/analytics`, [observability.md](architecture/observability.md)),
and the offline packs and result replays (`/api/offline/packs`, `/api/offline/results`,
[offline.md](architecture/offline.md)). Any other path serves the client from `packages/client/dist`.

### Disconnects

When a seated player's last socket closes during a game, a timer starts. If the
player doesn't reconnect within `reconnectSeconds`, the seat is either handed to
the Tactical AI (`disconnectPolicy: 'ai'`) or the wizard concedes
(`'forfeit'`). Reconnecting with the same token restores control.

### Timers

- **Turn clock:** a human's whole turn is limited by `turnSeconds` (default
  120; 0 means no limit). The clock keeps running across that player's actions
  and other players' prompts during the turn. When it runs out, the server ends
  Move & Cast and draws as many cards as allowed.
- **Prompts:** counter-spell, discard, and choice prompts are limited by
  `responseSeconds` (default 30). Counter prompts pass; discards and choices
  are resolved the way the Tactical AI would.
- **Away players:** after `MAX_TIMEOUTS` (3) consecutive timeouts, the player is
  treated as away and `disconnectPolicy` applies. Any action of their own
  resets the count.

### Replays

A replay record is `{ format: 'wizwar-replay', version: 1, id, name,
serverVersion, rulesVersion?, createdAt, config, seats, actions, winner }`.

- `config` is the engine `MatchConfig`, including the seed, and `actions` is
  the ordered list of accepted actions.
- `replayMatch(record, upTo?)` rebuilds the state after any number of actions.
- `viewFor(state, null, { reveal: true })` shows all hands.
- Records contain no guest IDs or tokens.
- An engine change can make an old replay diverge. `replayMatch` then reports
  the first action that fails, and the viewer stops there.

### Persistence

A started match is stored as its settings, seats, seed, and the ordered list of
accepted actions (`packages/server/src/store.ts`). Because the engine is
deterministic, replaying the actions rebuilds the exact state.

- **Storage:** `FileStore` writes `DATA_DIR/matches/<id>.json` and
  `DATA_DIR/guests.json` atomically (temp file + rename). A match is saved when
  it starts and after every action.
- **Restart:** matches are rebuilt on startup. Human seats start disconnected,
  so the usual reconnect window and disconnect policy apply. Guests reconnect
  with their stored token.
- **Lobbies** are not persisted.
- **Retention:** finished matches and guests not seen for `RETENTION_DAYS` are
  purged when the server loads. The only personal data stored is guest display
  names and random tokens.

## Performance

`tools/soak.ts` reports `applyAction` and AI decision latencies; the results are
recorded in `specs/001-wizwar-multiplayer/plan.md`. The server applies each
action and broadcasts the result synchronously, so for a single match, network
latency dominates the action round trip.
