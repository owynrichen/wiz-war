# Components

C4 level 3: the parts of each package and the contracts between them.

```mermaid
flowchart LR
  client[client] -- "Action (validated)" --> server
  server -- "GameView + LegalAction[] + timer" --> client
  server --> engine
  server --> ai --> engine
  client -. types, data, Msg formatting, replayMatch .-> engine
```

## Engine (`@wizwar/engine`)

Pure, deterministic rules. No I/O except reading JSON data at import. Public API: `packages/engine/src/index.ts`.

```mermaid
flowchart TB
  setup[setup.ts / state.ts<br/>createGame, newGameFromConfig] --> GS[(GameState)]
  engine[engine.ts<br/>applyActionMut, advance,<br/>stack, pending decisions, turns]
  legal[legal.ts<br/>listActions → LegalAction]
  rules[rules.ts<br/>movement, LOS, speed, hand limit, VP]
  targeting[targeting.ts<br/>ranges, sight, targets, labels]
  registry[registry.ts<br/>IMPLS: CardImpl per card]
  cards[cards/*.ts<br/>attacks, counters, neutral, items, movement]
  board[board.ts<br/>sectors, edges, wrap, portals, LOS]
  view[view.ts<br/>viewFor: hidden info removed]
  replay[replay.ts<br/>replayMatch]
  msg[msg.ts<br/>Msg, m, card, list, formatMessage]
  data[data.ts, cardSchema.ts, art.ts, look.ts<br/>JSON from data/]
  rng[rng.ts<br/>seeded RNG in state]
  engine --> rules & targeting & registry & board & rng
  legal --> engine & registry & targeting
  cards -- register --> registry
  replay --> setup & engine
  view --> GS
  engine --> GS
```

- **State**: `GameState` (`types.ts`) is plain JSON: board, players, card instances, deck, discard, objects,
  treasures, effects, the resolution `stack` of `Frame`s, `pending` decisions, `turn`, `log`, `rng`, `seq`.
  The RNG lives in the state, so the same config, seed and actions always give the same state.
- **Applying actions**: `applyActionMut(state, {playerId, action})` validates and mutates, throwing `RuleError`
  (with a `Msg`) when illegal. `applyAction` is the copy-on-write wrapper. After each action, `advance` resolves
  the stack, offers counter windows (`pending: respond`), checks the win, and moves through turn phases
  (`moveCast` → `discardDraw`).
- **Legal actions**: `listActions(state, playerId)` lists every legal action with a label, `Msg` and UI `kind`.
  The client never computes legality itself; it picks from this list.
- **Cards**: each card's behaviour is a `CardImpl` (`registry.ts`) registered by the `cards/*.ts` modules on
  import, keyed by the slug of the card name. Card text and stats come from `data/` and are checked by
  `cardSchema.ts`.
- **Messages**: log entries, labels and errors are `Msg` objects (`{key, params}`) with English in
  `data/locales/engine/`. See [../localization.md](../localization.md).
- **Views**: `viewFor(state, viewer)` removes other players' hands, the deck order, the RNG, other players'
  choice options and trap contents. Everything is revealed once there's a winner.

## AI (`@wizwar/ai`)

One module, `packages/ai/src/index.ts`.

- `chooseAction(state, playerId, {style, seed})` returns an `Action` or `null`.
- Styles `casual`, `tactical`, `competitive` differ by weights (`WEIGHTS`): counter chance, randomness, scoring.
- Pending decisions are handled first (discard lowest-value cards, choose, respond). Otherwise it simulates up to
  70 candidate actions (`bestBySim`: all moves, punches and pickups, plus a sample of the rest) with the engine and
  scores each result with `evaluate`. It explores more as games drag on, to avoid stalls.
- Randomness comes from the seed passed in, so AI play is reproducible.

## Server (`@wizwar/server`)

```mermaid
flowchart TB
  main[main.ts<br/>env, FileStore, startServer]
  server[server.ts<br/>HTTP routes, static files,<br/>WebSocket, auth message,<br/>rate limits, heartbeat]
  security[security.ts<br/>validateAction, cleanName,<br/>TokenBucket, WindowCounter,<br/>headers, origin check]
  match[match.ts: MatchManager<br/>guests, lobby, seats,<br/>start, apply, timers,<br/>AI scheduling, broadcast, replay]
  store[store.ts<br/>FileStore, MemoryStore]
  main --> server --> match --> store
  server --> security
  match --> engine[(engine)] & ai[(ai)]
```

- **HTTP**: `/api/health`, `/api/version`, `/api/matches` (lobby list), `/api/matches/:id/replay` (finished only),
  `/assets/*` (cached a day), the client bundle and SPA fallback to `index.html`. All responses carry
  `SECURITY_HEADERS`.
- **WebSocket** (`/ws`): client messages `auth`, `create`, `join`, `leave`, `configure`, `start`, `action`,
  `rename`, `look`, `lang`. Server messages (`ServerMessage` in `match.ts`): `welcome`, `lobby`, `match`, `state`,
  `error`.
- **MatchManager** holds all matches and guests in memory. A match keeps `seed` and the accepted `actions`; with the
  deterministic engine, that is enough to rebuild it. On each accepted action it persists, calls `kick` (schedule
  the next AI move or the human's response/turn clock), and `broadcast`s a `match` summary and per-seat `state`
  (`viewFor` + `listActions`) to seated players and spectators.
- **Timers**: per match, `ai:<id>` (AI delay), `timer:<id>` (turn or response clock), `dc:<id>:<seat>` (reconnect
  window). Three timeouts in a row hand the seat to the AI or forfeit it, per `disconnectPolicy`.

## Client (`@wizwar/client`)

```mermaid
flowchart TB
  main[main.tsx] --> App[App.tsx<br/>routes: lobby, match, replay,<br/>/rules, Library]
  App --> net[net.ts: useNet<br/>WebSocket, reconnect backoff,<br/>token in localStorage]
  App --> Lobby & WaitingRoom & Game & Replay[Replay.tsx]
  App -. lazy .-> Library & Rules
  Game --> Board[Board.tsx<br/>2D SVG]
  Game -. lazy .-> Board3D[Board3D.tsx<br/>R3F scene, Pieces3D, Walls3D,<br/>Spells3D, Fx3D, Camera3D]
  Game --> interaction["useGameInteraction, interaction.ts<br/>select from LegalAction[]"]
  Board --> topDown[topDown.ts + topDownCache.ts<br/>top-down renders of models,<br/>memory + IndexedDB]
  Board3D & topDown --> models[Model3D, Gltf, modelCache,<br/>matchModels: preload plan]
  Game --> cardRender[CardFace, cardRender.ts]
  all[(i18n.ts: t, msgText, format*)]
```

- **Net**: one WebSocket; on open it sends `auth` with the stored token and name; on close it reconnects with
  exponential backoff (up to 10 s). Server state messages replace the local `view`, `actions` and `timer`.
- **Interaction**: the UI filters the server's `LegalAction[]` by selected card, target and energy choice and sends
  the chosen `action`. It never builds actions the server didn't offer.
- **2D board**: SVG; modelled pieces are drawn as top-down images of their 3D models, rendered in the browser by
  one offscreen WebGL renderer and cached (`topDownCache.ts`, in memory and IndexedDB).
- **3D board**: a lazy chunk (bundle budget checked in CI by `tools/check-bundle.mjs`). `matchModels.ts` plans and
  preloads the models a match needs.
- **Replay**: fetches `/api/matches/:id/replay` or loads a file, then rebuilds states locally with `replayMatch`.
- **i18n**: `t(key)` for UI strings, `msgText(Msg)` for engine messages; language in `localStorage`
  (`wizwar.lang`) and saved to the guest profile.

## Data contracts

| Contract | Defined in | Direction |
|---|---|---|
| `Action` | `engine/src/types.ts` | client → server (after `validateAction`) → engine |
| `LegalAction` `{action, label, msg, kind, cardId}` | `engine/src/legal.ts` | server → client |
| `GameView`, `PlayerView` | `engine/src/view.ts` | server → client |
| `Msg` `{key, params}` | `engine/src/msg.ts` | engine/server → client (rendered in the player's language) |
| `MatchSummary`, `ServerMessage` | `server/src/match.ts` (mirrored in `client/src/net.ts`) | server → client |
| `ReplayRecord` | `engine/src/replay.ts` | server → client, file download |
| `StoredMatch`, `StoredGuest` | `server/src/store.ts` | server ↔ disk |
