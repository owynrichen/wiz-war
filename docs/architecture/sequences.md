# Use cases and sequences

Last reviewed: 2026-12-07

## Use cases

| Use case | Where |
|---|---|
| Play against the AI | Lobby: create match, AI fills open seats on start (`aiFill`) |
| Host and join a match, invite link | `?join=<id>`; `MatchManager.create`, `join` |
| Configure seats and settings (host only) | `configure` |
| Rejoin after a disconnect | token auth → `greet` → `reconnect` |
| Spectate | `join` on a started or full match adds a spectator (`viewFor(state, null)`) |
| Replay and download | `/api/matches/:id/replay` (finished matches), Replay viewer |
| Timeouts and AI takeover | `kick`, `timeout`, `disconnectTimeout` |
| Language and wizard look on the profile | `lang`, `look` messages, stored on the guest |
| Library and rules browsing | client only (`Library.tsx`, `Rules.tsx`), no server calls besides assets |
| Change settings (graphics, audio, gameplay, accessibility, controls and keys, language, privacy) | client only, `SettingsMenu` over `settings.ts` ([settings.md](settings.md)) |
| Learn with a tutorial, choose a guide | client only, `TutorialGame.tsx` over `TutorialRun` ([tutorial.md](tutorial.md)) |
| Send gameplay analytics (opt-in) | `uxEvent` → telemetry relay → `analytics.ts`; finished matches folded server-side ([observability.md](observability.md#gameplay-analytics)) |
| Reset guest or clear this site's data | client only (Settings → Privacy): forgets the token and the analytics device id |
| Look around in 3D (presets, per-player, first person), watch instant replays | client only, `Camera3D.tsx` ([rendering-3d.md](rendering-3d.md#camera)) |
| Hear sound and adaptive music | client only, `sfx.ts`, `music.ts` ([audio.md](audio.md)) |

## Connect and authenticate

```mermaid
sequenceDiagram
  participant C as Client (net.ts)
  participant S as server.ts
  participant M as MatchManager
  C->>S: WebSocket /ws (origin and per-IP connection checks)
  C->>S: {t:'auth', token?, name?, protocol}
  alt protocol below MIN_CLIENT_PROTOCOL
    S-->>C: reload {protocol, msg}
    C->>C: painted reload dialog
  end
  alt unknown or no token
    S->>S: newGuests.hit(ip) (≤10 per minute)
  end
  S->>M: resolveGuest(token, name)
  M-->>S: Guest (new id + token if unknown)
  S->>M: greet(guest)
  M-->>C: welcome {guestId, token, name, look, lang, versions, protocol}
  M-->>C: lobby {matches}
  opt guest.matchId set
    M-->>C: match + state (reconnect)
  end
  C->>C: save token and name in localStorage
```

## Create, join and start a match

```mermaid
sequenceDiagram
  participant H as Host
  participant G as Guest
  participant M as MatchManager
  participant E as Engine
  H->>M: create {settings}
  M-->>H: match (seat s0)
  G->>M: join {matchId}
  M-->>H: match
  M-->>G: match
  H->>M: configure {settings, seats}
  H->>M: start
  M->>M: fill open seats with AI, drop empty seats
  M->>E: newGame(config, seed = randomUUID)
  M->>M: persistMatch, kick (timers / AI)
  M-->>H: match + state (view s0, actions)
  M-->>G: match + state (view s1, actions)
```

## A turn action

```mermaid
sequenceDiagram
  participant C as Client
  participant S as server.ts
  participant M as MatchManager
  participant E as Engine
  C->>S: {t:'action', matchId, action}
  S->>S: token bucket, validateAction
  S->>M: action(guestId, matchId, action)
  M->>M: find the guest's seat (s<i>)
  M->>E: applyActionMut(state, {playerId, action}) on a live state, with a structuredClone backup
  alt RuleError
    M->>M: restore backup
    M-->>C: error {message, msg}
  else ok
    M->>M: actions.push, persistMatch, kick
    loop each seated human and spectator
      M->>E: viewFor(state, seat), listActions(state, seat)
      M-->>C: state {view, actions, timer}
    end
  end
```

## Counter-spell response window

```mermaid
sequenceDiagram
  participant A as Caster
  participant M as MatchManager
  participant E as Engine
  participant B as Opponent
  A->>M: cast Fireball at B
  M->>E: applyActionMut → push Frame (status open, queue = other players)
  E->>E: advance: next player in queue with counters → pending respond
  M->>M: kick: response clock for B (responseSeconds)
  M-->>B: state (actions: counters, respond null)
  alt B counters
    B->>M: respond {cardId, target}
    E->>E: push counter Frame on top, offer responses to it
  else B passes or clock expires
    B->>M: respond {cardId: null}
  end
  E->>E: queue empty → resolve frame (CardImpl.resolve)
  M-->>A: state
  M-->>B: state
```

## AI move and turn timer

```mermaid
sequenceDiagram
  participant M as MatchManager
  participant AI as @wizwar/ai
  participant E as Engine
  M->>M: kick: actor = pending[0].playerId or active player
  alt actor is AI and the only human's table is still loading (single player, wiz-war-19o)
    M->>M: no AI step yet, state.loading = true (ready or load:<id> kicks again)
  else actor is AI (or human with aiTakeover)
    M->>M: schedule ai:<id> after AI_DELAY
    M->>AI: chooseAction(state, pid, {style, seed})
    AI->>E: listActions, simulate, evaluate
    AI-->>M: action
    M->>M: apply (falls back to a legal action if it throws)
  else a connected human's table is still loading (no ready message yet, under 60 s since start or reconnect)
    M->>M: hold the clock (turn clock keeps its time left), state.loading = true
    Note over M: client sends ready when its veil lifts, or load:<id> fires: kick again
  else actor is a human watching their catch-up replay (multiplayer)
    M->>M: hold their clock until caughtUp, or catchup:<id>:<guest> fires (30 s)
  else actor is human
    M->>M: schedule timer:<id> (response clock, or one turn clock per turn)
    Note over M: on expiry: timeouts[pid]++, respond null / AI choice / endMoveCast / draw
    Note over M: 3 timeouts in a row: AI takeover, or concede if policy is forfeit
  end
```

## Reconnect and restore

```mermaid
sequenceDiagram
  participant C as Client
  participant M as MatchManager
  participant St as FileStore
  Note over M,St: server start
  M->>St: load() (purges old finished matches and stale guests)
  loop each stored match
    M->>M: newGame(config, seed) then apply every stored action
    M->>M: humans marked disconnected, dc:<id>:<seat> timers started
  end
  Note over C,M: socket closed
  M->>M: disconnect: seat.connected = false, dc timer (reconnectSeconds)
  C->>M: auth with saved token (backoff reconnect)
  M->>M: greet → reconnect: connected = true, aiTakeover = false, clear dc timer, hold clocks
  M-->>C: match + state (loading, in multiplayer the view they last saw before the disconnect)
  C->>M: ready {matchId} (table up): clocks resume
  opt multiplayer and moves were missed (wiz-war-19o)
    M-->>C: catchup {from, views, missed} (a view per missed move, last 40)
    C->>C: play the views on the board (fast, Skip, reduced motion at once), mark unseen chronicle entries
    C->>M: caughtUp {matchId}: their own clock runs again
  end
  Note over M: if the dc timer fires first: AI takes over, or concede (forfeit)
```

## Replay

```mermaid
sequenceDiagram
  participant C as Replay.tsx
  participant S as server.ts
  participant M as MatchManager
  participant E as Engine (in the browser)
  C->>S: GET /api/matches/:id/replay
  S->>M: replayFor(id)
  alt match not finished
    M-->>C: 409 (seed would reveal hidden cards)
  else finished
    M-->>C: ReplayRecord {config, seats, actions, winner} (attachment)
  end
  C->>E: replayMatch(record, upTo) for each step
  E-->>C: GameState → viewFor(state, null, {reveal})
```

## Localized message rendering

```mermaid
sequenceDiagram
  participant E as Engine / server
  participant C as Client
  E->>C: log entry, LegalAction.msg or error.msg = {key, params}
  C->>C: msgText(msg): look up key in the player's locale (fallback English),<br/>format nested Msg params (card names, lists, numbers)
```

## Art and model preload

```mermaid
sequenceDiagram
  participant App as App.tsx
  participant MM as matchModels.ts
  participant MC as modelCache / Gltf
  participant TD as topDown.ts
  App->>MM: prefetchMatchModels(view, seat) when a match opens
  MM->>MC: fetch essential models (board pieces, portals, each wizard's model) 4 at a time
  MM->>MC: then the rest when the browser is idle (only likely ones with Save-Data)
  Note over MM: Board3D waits on essentialsReady() ("setting up the table")
  Note over TD: 2D board: render each piece's model from above (one offscreen renderer, priority queue),<br/>cache PNG per piece and state in memory and IndexedDB
```

## An action traced from click to board

The browser's span for a message becomes the parent of the server's spans (W3C trace context in the WebSocket
envelope), so one trace covers click → server → AI reply → board painted. See
[observability.md](observability.md#traces).

```mermaid
sequenceDiagram
  participant UI as Game UI
  participant T as telemetry.ts (client)
  participant N as net.ts
  participant S as server.ts
  participant M as MatchManager
  participant E as Engine
  participant R as Relay and collector
  UI->>N: send action
  N->>T: traceSend(msg): start span "wizwar.ui action <type>"
  T-->>N: msg + traceparent, tracestate (if sampled and the SDK is loaded)
  N->>S: {t:'action', ..., traceparent}
  S->>S: extractContext(msg), span "ws action" as a child
  S->>M: action
  M->>E: span wizwar.match.action, then wizwar.engine.apply
  M-->>N: state
  N->>T: event reply, then after the next frame board.updated, end span
  Note over M: an AI move scheduled by this message continues the same trace (wizwar.timer ai, wizwar.ai.decide)
  T->>R: POST /api/telemetry/v1/traces (batched, scrubbed)
  S->>R: OTLP spans (if OTEL_EXPORTER_OTLP_ENDPOINT is set)
```

## First person: click versus drag

`pointerGesture.ts` holds the one rule; `Camera3D.tsx` applies it to the canvas, `Board3D.tsx` drops clicks that
were drags. See [rendering-3d.md](rendering-3d.md#camera).

```mermaid
sequenceDiagram
  participant P as Pointer
  participant C as Camera3D handlers (capture)
  participant G as gesture {down, dragged}
  participant B as Board3D onClick
  P->>C: pointerdown
  C->>G: down = true, dragged = false, remember camera pose
  alt second finger
    C->>G: dragged = true (pinch, orbit)
  end
  P->>C: pointermove
  alt moved more than dragThreshold (6 px mouse, 9 pen, 12 touch)
    C->>G: dragged = true, take the camera from presets
    C->>C: first person: yaw look and clamped pitch from the motion
  else within the threshold
    C->>C: ignore (frame loop holds the camera still while down)
  end
  P->>C: pointerup
  alt not dragged
    C->>C: restore the pose the press began from (undo any tiny orbit or pan)
    P->>B: click reaches the board → onTarget
  else dragged
    P->>B: click
    B->>G: dragged is true → click dropped
  end
  C->>G: after the click event (setTimeout 0): dragged = false
```

## Instant replay with slow motion and audio time scale

```mermaid
sequenceDiagram
  participant V as GameView
  participant C as Camera3D (useCamera)
  participant K as keyMoments.ts
  participant FX as Effects
  participant A as audio facade
  V->>C: new log events
  C->>K: keyMoment(view, events)
  alt auto replay on (graphics.autoReplay) or the player presses Replay
    K-->>C: moment (events, board then, caster and target)
    C->>C: glide to cinematicPose(caster → target)
    C->>C: after the lead: timeScale.v = REPLAY_SLOW (0.35), scene clock scaled
    C->>A: setTimeScale(0.35): playing and new SFX playbackRate scaled
    C->>FX: onReplayFx(view, events): re-mount the moment's effects
    Note over FX: clips and effects read the scaled clock, the camera runs on real time
    C->>C: after REPLAY_SECS: timeScale.v = 1
    C->>A: setTimeScale(1)
    C->>C: back to the view it left (re-framed), unless the player took the camera
  end
```

Reduced motion skips the lead. The replay is client-side only: nothing is sent to the server.

## Music tension

```mermaid
sequenceDiagram
  participant G as Game (useMatchMusic)
  participant MU as music.ts
  participant A as audio facade
  participant EN as AudioEngine
  G->>MU: matchTrack(view, me, matchId)
  MU-->>G: gameplay loop by match id, tutorial loop for scenario games, stinger at the end
  G->>A: music.play(id, {loop, fade 2})
  A->>EN: playMusic: stream base, and its tension layer in sync, both on the music bus
  loop every new view
    G->>MU: musicIntensity(view, me)
    Note over MU: enemy within 3 squares → 1, within 6 → 0.5, life ≤ 5 → 1, ≤ 8 → 0.5, carrying treasure → 0.7
    G->>A: music.intensity(x) (only when it changed)
    A->>EN: setMusicIntensity(x, 3 s)
    EN->>EN: layerGains(x): base 1 − 0.45x, tension 0.9x, setTargetAtTime
    EN->>EN: resync the layer if it drifts over 0.06 s
  end
  G->>A: on leave: music.intensity(0)
```

Before the first gesture nothing streams; the wanted track starts when audio unlocks. Settings' music volume and
mute apply through the mixer ([audio.md](audio.md#music-wiz-war-nzy3)).
