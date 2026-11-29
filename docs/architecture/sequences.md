# Use cases and sequences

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

## Connect and authenticate

```mermaid
sequenceDiagram
  participant C as Client (net.ts)
  participant S as server.ts
  participant M as MatchManager
  C->>S: WebSocket /ws (origin and per-IP connection checks)
  C->>S: {t:'auth', token?, name?}
  alt unknown or no token
    S->>S: newGuests.hit(ip) (≤10 per minute)
  end
  S->>M: resolveGuest(token, name)
  M-->>S: Guest (new id + token if unknown)
  S->>M: greet(guest)
  M-->>C: welcome {guestId, token, name, look, lang, versions}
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
  alt actor is AI (or human with aiTakeover)
    M->>M: schedule ai:<id> after AI_DELAY
    M->>AI: chooseAction(state, pid, {style, seed})
    AI->>E: listActions, simulate, evaluate
    AI-->>M: action
    M->>M: apply (falls back to a legal action if it throws)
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
  M->>M: greet → reconnect: connected = true, aiTakeover = false, clear dc timer
  M-->>C: match + state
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
