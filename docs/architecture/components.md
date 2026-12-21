# Components

Last reviewed: 2026-12-21

C4 level 3: the parts of each package and the contracts between them.

```mermaid
flowchart LR
  client[client] -- "Action (validated)" --> server
  server -- "GameView + LegalAction[] + timer" --> client
  server --> host --> engine
  host --> ai --> engine
  client -. types, data, Msg formatting, replayMatch .-> engine
```

## Engine (`@wizwar/engine`)

Pure, deterministic rules. No I/O except reading JSON data at import. Public API: `packages/engine/src/index.ts`.

**Dice**: every die roll goes through `rollDie(state, { roller, purpose })` in `packages/engine/src/rng.ts` (scripted
dice first, then the seeded RNG, then expansion rerolls), which tells `ROLL_LISTENERS` the roller, the purpose (a
short key such as `summon`, `evade-gnome`, `hex-of-pain`) and the result, and logs it as a `die` event that every
client animates as the big die ([dice.md](dice.md)). Listeners must not change the state; the `die` events change no
outcome (`rulesSeq`, `withoutDieEvents`), so replays and golden games are unchanged.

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
  scenario[scenario.ts, tutorial.ts<br/>fixed starts, lessons, TutorialRun]
  msg[msg.ts<br/>Msg, m, card, list, formatMessage]
  data[data.ts, cardSchema.ts, art.ts, look.ts<br/>JSON from data/]
  rng[rng.ts<br/>seeded RNG in state]
  engine --> rules & targeting & registry & board & rng
  legal --> engine & registry & targeting
  cards -- register --> registry
  replay --> setup & engine
  scenario --> setup & engine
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
  `cardSchema.ts`. Player-made cards (`custom/schema.ts`, [card-creator.md](card-creator.md)) are installed into
  `CARD_DEFS` by id from `MatchConfig.customCards` and keyed by id, never by name; sealed clones run their base card's
  code, which reads its changeable numbers with `num()` (`custom/params.ts`).
- **Line of sight and target validation (performance, wiz-war-x0f.5)**: `board.ts` keeps an occupancy grid and the
  square list per `squares` record (squares never change after `buildBoard`), interns edge keys, and tests a line's
  geometry before looking up the edge, without allocating. Edges do change, so nothing about them is cached. Applying a
  `cast` or `useItem` aimed at a wall, door or object lists only that target's variants (`CastCtx.only`: the shared
  `objectTargets`/`borderTargets` skip every other edge and object) instead of checking sight to every edge.
  `packages/engine/test/losEquivalence.test.ts` checks both against the old code (`test/boardBaseline.ts`) over
  seeded random games.
- **Golden games and the engine benchmark** (phase 4 of specs/012-card-creator): `packages/engine/test/golden.test.ts`
  plays nine seeded AI-vs-AI games and compares their state hashes with `test/golden/states.json`; any rules
  refactor must keep them (regenerating them is a rules change: bump `RULES_VERSION`). `npm run bench:engine`
  (`tools/engine-bench.ts`) measures legal actions, stat queries, line of sight and tactical AI decisions per second;
  `npx tsx tools/engine-bench.ts <base-dir> [<head-dir>]` compares two checkouts in one process, in paired slices
  of CPU time, and fails when both the median paired ratio and the overall rate show the head more than 3 % slower. On a busy machine the noise is a few
  per cent: compare on an idle one, or run it twice.
- **Messages**: log entries, labels and errors are `Msg` objects (`{key, params}`) with English in
  `data/locales/engine/`. See [../localization.md](../localization.md).
- **Scenarios and tutorials**: `applyScenario` places a fixed start on a normal setup (tutorials and the e2e
  servers); `TutorialRun` drives lessons with scripted opponents in the browser. See [tutorial.md](tutorial.md).
- **Views**: `viewFor(state, viewer)` removes other players' hands, the deck order, the RNG, other players'
  choice options and trap contents. Everything is revealed once there's a winner.
  Log entries are never changed once written, so a view copies each entry once and reuses the copy (`logCopy`);
  `copyState` deep-copies a state but shares the log's entries (the match host's rollback backup, `packages/host/src/matchHost.ts` `applyInner`).

## AI (`@wizwar/ai`)

One module, `packages/ai/src/index.ts`.

- `chooseAction(state, playerId, {style, seed, budgetMs})` returns an `Action` or `null`; the server calls it in a worker thread (see AI worker pool below).
- Styles `casual`, `tactical`, `competitive` differ by weights (`WEIGHTS`): counter chance, randomness, scoring.
- Pending decisions are handled first (discard lowest-value cards, choose, respond). Otherwise it simulates up to
  70 candidate actions (`bestBySim`: all moves, punches and pickups, plus a sample of the rest) with the engine and
  scores each result with `evaluate`. It explores more as games drag on, to avoid stalls.
- Randomness comes from the seed passed in, so AI play is reproducible.

## Match host (`@wizwar/host`)

Everything about running a match that is neither Node nor browser specific, shared by the server and the in-browser
host for offline play ([offline.md](offline.md)): `MatchHost` in `packages/host/src/matchHost.ts` (lobby, seats and
settings, engine calls, the response, turn, reconnect, load and catch-up timers, AI seats and take-over, catch-up,
replays, guests and tokens), `dispatch` (a client message to a host method), the store record format and
`MemoryStore`, input validation (`validateAction`, `cleanName`, `ValidationError`) and `ATTR`/`EVT`. Its environment
is injected (`HostOptions`): `send`, `now`/`schedule`/`cancel`, an `aiPool`, a `store`, `packs` and an `observer`
(spans, events, logs, metrics; `noopObserver` by default). Its tsconfig has no Node types (`lib: WebWorker`), so a
Node import fails the typecheck. `packages/host/test/parity.test.ts` proves the server and the bare host send
identical message streams for every golden game, every restore fixture and a scripted game.

## Server (`@wizwar/server`)

```mermaid
flowchart TB
  main[main.ts<br/>env, FileStore, startServer]
  server[server.ts<br/>HTTP routes, static files,<br/>WebSocket, auth message,<br/>rate limits, heartbeat]
  tel[telemetry.ts, metrics.ts<br/>OTel logs, traces, metrics,<br/>securityEvent, withSpan]
  relay[telemetryRelay.ts, clientErrors.ts<br/>browser OTLP relay, error reports]
  events[events.ts<br/>match and connection events,<br/>salted guest hashes]
  analytics[analytics.ts<br/>match aggregates, UX events,<br/>pseudonymous ids, retention]
  security[security.ts<br/>validateAction, cleanName,<br/>TokenBucket, WindowCounter,<br/>headers, origin check]
  match[match.ts: MatchManager<br/>the shared MatchHost with the<br/>OTel observer, AI pool, packs]
  store[store.ts<br/>FileStore, MemoryStore]
  pool[aiPool.ts, aiWorker.ts<br/>AI worker_threads pool,<br/>inline fallback]
  main --> server --> match --> store
  server --> security
  server --> relay --> analytics
  server --> analytics
  match --> events --> tel
  server & match --> tel
  server --> pool
  match --> pool --> ai[(ai)]
  match --> host[(host)] --> engine[(engine)] & ai
```

- **HTTP**: `/api/health`, `/api/version`, `/api/offline/packs` (the offline packs, [offline.md](offline.md#offline-packs)), `POST /api/offline/results` (shared offline results, statistics only), `/api/matches` (lobby list, no guest ids), `/api/matches/:id/replay` (finished only),
  `/api/analytics` (token-guarded aggregates, [observability.md](observability.md#gameplay-analytics)), `POST /api/client-errors`, `POST /api/telemetry/v1/{traces,metrics,logs}` (relay), optional `/metrics`,
  `/assets/*` (cached a day), the client bundle and SPA fallback to `index.html`. All responses carry
  `SECURITY_HEADERS`.
- **WebSocket** (`/ws`, `permessage-deflate` for messages over 1 KiB: a `state` is 10-25 KB of JSON and crosses the
  wire at about an eighth of that, wiz-war-j2g): client messages `auth`, `create`, `join`, `leave`, `configure`, `start`, `action`,
  `rename`, `look`, `lang`, `ready` (table loaded). A `look` (`engine/src/look.ts`, spec 002) is one option per wizard-kit slot plus an
  optional treasure `chest` style from `data/art/treasure-kit.json` (spec 008); the server rejects anything else,
  fills a missing chest with the identity's default, and copies the look into the match config at start. Server messages (`ServerMessage` in `host/src/matchHost.ts`): `welcome`, `lobby`, `match`, `state`,
  `error`. A `respond` or `choose` action that arrives after its prompt closed (its window ran out, or an earlier tap
  answered it) is dropped without an `error`: the player already gets the new `state` (wiz-war-8sg). Every client message may carry `traceparent`/`tracestate`; the server's `ws <type>` span continues the
  client's trace ([observability.md](observability.md#trace-context-in-the-websocket-envelope)).
- **Security**: tokens expire after 30 idle days and rotate daily with a 10-minute grace; match creation and AI
  matches are limited per guest and address; every rejection is a `wizwar.security.*` log record. See
  [auth.md](auth.md).
- **MatchManager** holds all matches and guests in memory. A match keeps `seed` and the accepted `actions`; with the
  deterministic engine, that is enough to rebuild it. On each accepted action it persists, calls `kick` (schedule
  the next AI move or the human's response/turn clock), and `broadcast`s a `match` summary and per-seat `state`
  (`viewFor` + `listActions`) to seated players and spectators.
- **Events and analytics**: `events.ts` logs the match and connection lifecycle with salted guest hashes;
  `analytics.ts` folds finished matches and opted-in client UX events (arriving through the relay) into aggregates,
  with pseudonymous player and device ids and at most city-level location ([observability.md](observability.md)).
- **AI worker pool** (`aiPool.ts`, wiz-war-x0f.5): `startServer` makes `AI_WORKERS` worker threads (default one per
  spare core, at most 4; `0` keeps the AI inline). `aiStep` posts the state (structured clone), player, style and
  seed; the worker runs `chooseAction` with its 250 ms budget, so the result is the inline result for the same input.
  The answer is applied only if the match is still at the same `seq` with the same actor; queued jobs of a match
  that moved on are dropped, and a finished or abandoned match's jobs are cancelled. A worker that fails to start,
  crashes or runs past 10 s is replaced and that decision made inline; if workers can't start at all every decision
  is inline. Human time-out decisions (`timeout`) stay inline. See [ai.md](ai.md#performance).
- **Timers**: per match, `ai:<id>` (AI delay), `timer:<id>` (turn or response clock), `dc:<id>:<seat>` (reconnect
  window), `load:<id>` (load timeout). Human clocks are held (`loading: true` on `state`, the turn clock keeping its
  time left) until every connected human's client sends `{t:'ready', matchId}` once its setup veil is gone, or
  `LOAD_TIMEOUT_MS` (60 s) passes; start and each reconnect begin a new wait, and AI seats never hold it
  (wiz-war-779). With one human (single player) the AI seats don't move either until then (wiz-war-19o).
  Multiplayer catch-up (wiz-war-19o): at start and on each disconnect the manager keeps a copy of the state each
  human last saw (`behind`, not persisted); until their `ready` they are sent that view (no actions), then a
  `{t:'catchup', from, views, missed}` with their view after each move they missed (the last `CATCH_UP_MAX_VIEWS`,
  40). The client (`catchUp.ts`, `Game.tsx`) plays those views through the normal view-diff animations, quickly and
  skippably (reduced motion: at once), shows a summary and marks the unseen chronicle entries, then sends
  `{t:'caughtUp'}`; that player's own clock is held meanwhile, at most `CATCH_UP_LIMIT_MS` (30 s,
  `catchup:<id>:<guest>`). Tutorials (in the browser) hold their scripted wizards until the table is ready (60 s
  at most). Three timeouts in a row hand the seat to the AI or forfeit it, per `disconnectPolicy`. When every human wizard is out (conceded, forfeited or dead) and gone (disconnected, no
  spectators), the AI seats concede until one is left and the match ends (`endIfNobodyLeft`; found by the WS7 soak,
  [../perf/adversarial-load-2026-12-21.md](../perf/adversarial-load-2026-12-21.md)).

## Client (`@wizwar/client`)

```mermaid
flowchart TB
  main["main.tsx<br/>settings, audio unlock, telemetry,<br/>error reporting, ?ui=gallery"] --> App["App.tsx<br/>routes: lobby, match, replay,<br/>/rules, Library"]
  App --> net["net.ts: useNet<br/>WebSocket, reconnect backoff,<br/>token in localStorage, traceSend"]
  App --> Lobby
  App -. lazy .-> WaitingRoom & Game & Replay["Replay.tsx"] & Library & Rules & Tutorial["TutorialGame.tsx<br/>TutorialRun, guide overlay,<br/>GuideWizard, tutorialVoice"]
  Tutorial --> Game
  Game --> Board["Board.tsx<br/>2D SVG"]
  Game -. lazy .-> Board3D["Board3D.tsx<br/>R3F scene, Pieces3D, Walls3D,<br/>Spells3D, Fx3D, Tabletop3D"]
  Board3D --> Cam["Camera3D, cameraFraming,<br/>pointerGesture, keyMoments"]
  Board3D --> Perf["LightBudget, ShaderWarmup,<br/>textureBudget, FocusLight"]
  Game --> interaction["useGameInteraction, interaction.ts<br/>select from LegalAction[]"]
  Game --> stage["ui/ kit: FloatingPanel, PortraitStrip,<br/>gameStage.css, motion.ts, flip.ts"]
  Game & Board3D --> keys["keymap.ts, keyNames.ts<br/>rebindable keys"]
  Game --> sound["sfx.ts, music.ts"] --> audio["audio/ facade<br/>lazy engine, mixer, spatial"]
  Board --> topDown["topDownCache.ts + topDown.ts<br/>top-down renders of models,<br/>memory + IndexedDB"]
  Board3D & topDown --> models["Model3D, Gltf, modelCache,<br/>matchModels: preload plan"]
  Game --> cardRender["CardFace, cardRender.ts"]
  settingsS[("settings.ts store")]
  i18n[("i18n.ts: t, msgText, format*")]
  telS[("telemetry.ts facade,<br/>uxEvent, consent")]
```

- **Net**: one WebSocket; on open it sends `auth` with the stored token and name; on close it reconnects with
  exponential backoff (up to 10 s). Server state messages replace the local `view`, `actions` and `timer`. Each sent
  message opens a client span and carries its `traceparent` ([sequences.md](sequences.md#an-action-traced-from-click-to-board)).
- **Interaction**: the UI filters the server's `LegalAction[]` by selected card, target and energy choice and sends
  the chosen `action`. It never builds actions the server didn't offer.
  Cards that move a piece somewhere the caster picks (Mental Force, Teleport Foe) go through `destinationsFor` in
  `interaction.ts` (wiz-war-qkjt): when every action on the tapped target carries `params.path` (steps from the
  target's square) or `params.to` (a square), the board lights the landing squares instead of a menu, a tap draws
  the way there (marked squares, 2D and 3D) and Confirm or a second tap sends the action. The same squares are a
  list in the picker for keyboard and screen readers. A new card gets this by putting `path` or `to` in its variants.
- **2D board**: SVG; modelled pieces are drawn as top-down images of their 3D models, rendered in the browser by
  one offscreen WebGL renderer and cached (`topDownCache.ts`, in memory and IndexedDB).
- **3D board**: a lazy chunk. Cameras, focus, table dressing and the performance machinery are in
  [rendering-3d.md](rendering-3d.md). `matchModels.ts` plans and preloads the models a match needs.
- **Settings**: one typed, versioned store with URL overrides and a lazy menu with Graphics, Audio, Gameplay,
  Accessibility, Controls and Privacy tabs ([settings.md](settings.md)). Keys come from one keymap (`keymap.ts`),
  rebindable in Controls.
- **Tutorial**: `TutorialGame.tsx` plays a lesson's game locally with the engine's `TutorialRun`, the guide overlay
  and the chosen guide's model and voice ([tutorial.md](tutorial.md)).
- **Motion**: duration and spring tokens scaled by Animation speed and zeroed by reduced motion (`ui/motion.ts`),
  the lazy `ui/motion.css`, card FLIP in `ui/flip.ts`, screen view transitions ([ui-design-system.md](ui-design-system.md)).
- **Audio**: a facade that loads the Web Audio engine on the first gesture; `sfx.ts` maps game events to sounds and
  `music.ts` picks tracks and the tension level ([audio.md](audio.md)).
- **UI kit**: tokens, painted 9-slice components and the responsive game stage ([ui-design-system.md](ui-design-system.md)).
- **Telemetry**: a small facade queues spans, metrics and logs until the lazy OTel SDK loads (never when opted
  out) ([observability.md](observability.md#browser-telemetry)); `uxEvent` sends opted-in UX events (Privacy
  setting, GPC/DNT honoured) through the same relay.
- **Replay**: fetches `/api/matches/:id/replay` or loads a file, then rebuilds states locally with `replayMatch`.
- **i18n**: `t(key)` for UI strings, `msgText(Msg)` for engine messages; language in the settings store
  (`language.locale`) and saved to the guest profile.

## Data contracts

| Contract | Defined in | Direction |
|---|---|---|
| `Action` | `engine/src/types.ts` | client → server (after `validateAction`) → engine |
| `LegalAction` `{action, label, msg, kind, cardId}` | `engine/src/legal.ts` | server → client |
| `GameView`, `PlayerView` | `engine/src/view.ts` | server → client |
| `Msg` `{key, params}` | `engine/src/msg.ts` | engine/server → client (rendered in the player's language) |
| `MatchSummary`, `ServerMessage` | `host/src/matchHost.ts` (mirrored in `client/src/net.ts`, `applyServerMessage`) | server → client |
| `ReplayRecord` | `engine/src/replay.ts` | server → client, file download |
| `StoredMatch`, `StoredGuest` | `server/src/store.ts` | server ↔ disk |
| Analytics day files, `aggregates.json` | `server/src/analytics.ts` (`DATA_DIR/analytics/`) | server ↔ disk |
| `ClientMessage` (schema, `checkClientMessage`, `PROTOCOL_VERSION`) with optional `traceparent`, `tracestate` | `engine/src/protocol.ts`, built by `clientMsg` in `client/src/net.ts` | client → server |
| OTLP/JSON batches | `client/src/telemetrySdk.ts` → `server/src/telemetryRelay.ts` | client → server → collector |
| Settings `{v, values}` | `client/src/settings.ts` | browser localStorage only |
| `Scenario`, `Tutorial` | `engine/src/types.ts`, `engine/src/tutorial.ts`, `data/tutorial/*.json` | data → engine |
| `sounds.json`, art manifest | `data/audio/sounds.json`, `data/art/manifest.json` | build → client ([asset-pipeline.md](asset-pipeline.md)) |

## WebSocket protocol

`packages/engine/src/protocol.ts` is the one schema for the WebSocket messages (wiz-war-czh.16, gap G15 in
[change-safety.md](change-safety.md#adversarial-review-how-a-bad-change-gets-through)):

- **Client → server**: `ClientMessage` (a typed union) and `checkClientMessage`, a hand-written guard: known `t`,
  required fields present and of the right kind, unknown extra fields allowed. The server runs it on every message
  before dispatch and answers `server.bad-message` on a misfit; deeper checks (`validateAction`, settings, looks)
  stay in the server. The client builds every message with `clientMsg` in `client/src/net.ts`.
- **Server → client**: `ServerMessage` in `host/src/matchHost.ts`; `SERVER_MESSAGE_TYPES` lists its types (a type
  check fails if they drift) and the client reduces them in `applyServerMessage`, with `HANDLED_SERVER_MESSAGES`
  listing what it handles.
- **Size**: `MAX_CLIENT_MESSAGE_BYTES` (16 KiB) is the server's `maxPayload`, the inflated size after
  `permessage-deflate`.
- **Handshake**: `auth` carries `protocol: PROTOCOL_VERSION`; no field counts as 1 (clients from before the
  handshake). A client below `MIN_CLIENT_PROTOCOL` gets `reload { protocol, msg: server.reload-for-update }` instead
  of a welcome and shows the painted reload dialog (`app.updatedTitle`); `welcome` carries `protocol` and
  `minProtocol` so a client can tell too. The `clientVersion` banner (`staleClient`) still offers a reload for any
  newer build.
- **Protocol 2** (specs/013-malefic-curses) adds `settings.expansions`. Protocol-1 clients are still served, but the
  server remembers each guest's protocol (`Guest.protocol`, in memory) and refuses to let a protocol-1 client create,
  configure or join a match with expansions (`server.update-for-expansions`), so an old client never sees cards it
  can't draw.
- **Protocol 3** (specs/015) adds `settings.spellbook` and the `draft` message (a seated player picks a school for
  their group); matches with Custom Spellbook refuse older clients (`server.update-for-rules`). Fixture
  `packages/server/test/fixtures/protocol/client-v3.json`.
- **Protocol 4** (specs/014-bestial-forces) adds the creature actions (`activateCreature`, `creatureMove`,
  `creatureAttack`, `creatureTreasure`, `endActivation`), `cast.via` and the `creature` target; matches with Bestial
  Forces refuse older clients (`protocolFor`, `server.update-for-rules`). Fixture
  `packages/server/test/fixtures/protocol/client-v4.json`.
- **Protocol 6** (specs/019-classic-grimoire) adds the Classic Grimoire's view fields: `board.closedSeams`,
  `Edge.unlocked` and the `'shadow'` edge overlay (more come with its cards). No client message changes; matches with
  `classic-grimoire` refuse older clients (`protocolFor`, `server.update-for-rules`). Fixture
  `packages/server/test/fixtures/protocol/client-v6.json` (the same messages as v5).

**Contract tests**: `packages/server/test/protocol.test.ts` sends every golden client message
(`packages/server/test/fixtures/protocol/client-v<N>.json`, one file per protocol still served) to a real server
and checks none is refused as malformed, checks the reload path, and compares the shape of every server message
with `packages/server/test/__golden__/protocol-server.json`. `packages/client/test/protocol.test.ts` checks that
`clientMsg` builds every message type, that each fits the schema and the golden fixture, and that every server
message type changes the client state. `packages/server/test/wsClient.ts` is a schema-checked test client for
other socket tests.

### Versioning

- A **compatible change** (a new optional field, a new server message old clients can ignore): update the schema,
  the fixtures or golden file (`vitest -u`), no bump.
- **Bump `PROTOCOL_VERSION`** when a message changes in a way the other side must know: a new required field, a
  renamed or removed field or message, a changed meaning. Add `client-v<N>.json` and keep the old fixture.
- **Raise `MIN_CLIENT_PROTOCOL`** only when the server stops accepting older clients' messages; those clients get
  the reload dialog. Delete fixtures below the new minimum in the same change.

### State patches (protocol 5, wiz-war-i3m6)

- The host (`packages/host/src/matchHost.ts` `stateMsg`, shared by the server and the in-browser host) keeps a
  snapshot of the last view and legal actions it sent each guest. A protocol 5 client gets one full `state` (with
  `rev`), then `{ base, rev, patch }` with the changes since view `base` (`engine/src/viewPatch.ts`: set, delete,
  array append and cut; the log goes as appended entries), and `actionsPatch` when a patch to the last action list is
  smaller than the list. Protocol 5 actions drop the English `label` when they carry a `msg`.
- The client (`resolveState` in `client/src/net.ts`) applies patches copy-on-write; a patch that doesn't fit its base
  (a new tab, a dropped message) sends `resync` and the host answers with the full view. `auth` (`greet`) resets the
  base, so a reconnect starts from a full view. Clients before protocol 5 keep getting full views (no minimum raised).
- Measured (`packages/host/test/statePatch.test.ts`, a 3-seat scripted game): `state` p50 27 KB → 0.4 KB, p95
  36-37 KB → 4.3-8 KB (the rest is the legal-action list); long AI games (`tools/state-size.ts`, 4 players) p95
  146 KB → 1 KB for the view part.

