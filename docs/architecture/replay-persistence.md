# Replay and persistence

Last reviewed: 2026-12-20

The engine is deterministic: `newGameFromConfig(config)` followed by the same actions in the same order always gives
the same state (seeded RNG in `packages/engine/src/rng.ts`, fixed dice in scenarios). Persistence and replays both
build on that. Nothing stores game state, only the **config (with seed) and the list of accepted actions**.

## Data shapes

```mermaid
classDiagram
  class StoredMatch {
    version 2
    appVersion
    rulesVersion
    id
    hostId
    status: playing or finished
    settings: MatchSettings
    seats: Seat[]
    createdAt
    updatedAt
    seed
    actions
    customCards?: CustomCardsConfig
  }
  class StoredGuest {
    id
    token
    name
    matchId
    lastSeen
    tokenIssuedAt
    look
    lang
  }
  class ReplayRecord {
    format wizwar-replay
    version 1
    id
    name
    serverVersion
    rulesVersion
    createdAt
    config: MatchConfig
    seats: playerId, name, kind, style
    actions
    winner
  }
  class MatchStore {
    saveMatch(m)
    saveGuests(guests)
    load()
  }
  MatchStore <|.. FileStore
  MatchStore <|.. MemoryStore
  MatchStore --> StoredMatch
  MatchStore --> StoredGuest
```

- `StoredMatch` and `StoredGuest` live in `packages/server/src/store.ts`. `ReplayRecord`, `replayMatch` and
  `isReplayRecord` live in `packages/engine/src/replay.ts`.
- **Versions (wiz-war-czh.6).** Every saved match records the server build (`appVersion`) and the engine's
  `RULES_VERSION` (`packages/engine/src/version.ts`; bump it when a change makes an existing action log replay
  differently). Store format v1 records (before these fields) are migrated on read by `migrateStoredMatch`
  (`appVersion: 'unknown'`, `rulesVersion: 1`); writes are always v2, and older servers ignore the new fields.
  Replays carry `serverVersion` and, since v2 of the store, an optional `rulesVersion` (the replay format stays 1).
- **Older rules versions** restore and replay on the current engine (only newer ones are quarantined). `RULES_VERSION`
  2 (R-17a, the double-kill winner) changes only the winner of a game that ends with everyone left dying in one
  action, so a version-1 match or replay that ended that way shows the new winner; every other version-1 log replays
  identically, which the version-1 restore fixtures (kept, not regenerated) prove.
  `RULES_VERSION` 3 (wiz-war-g57v) makes Rotate Sector carry creatures, hexes and Prismatic Mist on the turned
  sector. Only expansion matches that rotated such a sector replay differently (base matches and every golden
  digest are unchanged); the Malefic Curses fixtures were regenerated because `replay-mc-teleport.json` did.
  `RULES_VERSION` 4 (wiz-war-nhll.1, adversarial soak) stops a Wrath of Quetzalcoatl copy of an attack that leaves an
  effect (Fearsome Bite) from discarding the attack's card twice (the effect now ends without a discard), and makes a
  rejected cast or move leave Beguile alone (replays hold only accepted actions, so the Beguile part changes nothing
  for them). Only a match where such a copy's effect ended replays differently; the AI's search copy no longer
  rewrites the real board when it tries Swap Sectors, which changes AI-chosen moves ((WS2 fixed this first, #379, in swapSectors)
  were regenerated), not the rules.
  `RULES_VERSION` 5 (wiz-war-nhll.1) makes a Mind Meld reflected back on its own caster do nothing (it dealt each card
  of that wizard's hand twice); only a match that reflected a Mind Meld replays differently.
  `RULES_VERSION` 6 (wiz-war-nhll.1) kills a wizard whose Phoenix Flames prompt was dropped because the holder died in the
  same action (it was left alive at 0 life); only a match with such a double death replays differently.
- `MatchManager.configFor(id, settings, seats, seed)` in `packages/host/src/matchHost.ts` turns a stored match into
  the engine's `MatchConfig`. Start, restore and replay all use it, so they all build the same game.
  (`E2E_SCENARIO`, for tests only, overrides the seed and scenario.)

### Expansions

A match with expansions (specs/013-malefic-curses) keeps them in `settings.expansions`; `matchConfig` copies them
into `config.expansions` only when non-empty, so base matches, stored records and replays are byte-for-byte as before.
Restore and replay rebuild the deck from the config, so they need nothing else. Expansion schools reach the deck only
when ready (`readyExpansionSchool`) and on in the match.

### Custom Spellbook

A match with the Custom Spellbook rule (specs/015) keeps the groups and the finished draft in `settings.spellbook`;
`matchConfig` turns them into `config.spellbooks` (two groups, each with its cantrip and three schools), so restore and
replay rebuild the two decks (`GameState.groupDecks`) with nothing else. The draft is completed by the AI at start, so
the stored settings are always whole.

### Custom card packs

A match hosted with a card pack (specs/012-card-creator) stores the pack in `StoredMatch.customCards` (optional: older
records load unchanged), with every card id scoped to the match (`scopePack`), and passes it to `matchConfig` on
start, restore and replay; replay records carry it in `config.customCards`, so they need nothing else. Restore fixture:
`packages/server/test/fixtures/stored/match-custom.json` (`restoreCompat.test.ts`). A finished match's custom cards
leave the engine's card table an hour after it ends and come back if the match is shown again (`CUSTOM_IDLE_MS`).

## Storage

- `FileStore(dir, retentionDays)` writes `<dir>/matches/<id>.json` and `<dir>/guests.json`. It writes a `.tmp` file
  first and renames it, so writes are atomic. Match ids must match `^[a-zA-Z0-9-]+$`.
- `main.ts` sets `dir` from `DATA_DIR` (default `<repo>/var`) and `retentionDays` from `RETENTION_DAYS` (default 30).
  `PERSIST=0` turns the store off, which leaves no `store` at all, not even a `MemoryStore`.
- `load()` deletes leftover `.tmp` files and finished matches older than the retention period. It skips unreadable
  match files (logs a WARN and keeps them for inspection). It clears a guest's `matchId` when that match is gone, and
  drops guests not seen within the retention period unless they're in a live match.
- `MemoryStore` keeps everything in memory, for tests.
- Gameplay analytics keep their own files in `<dir>/analytics/` (per-day match summaries and UX events, then
  `aggregates.json`) with their own retention, `ANALYTICS_RETENTION_DAYS`; when a match ends it is summarized there
  by replaying its actions ([observability.md](observability.md#gameplay-analytics)).

## Saving

```mermaid
sequenceDiagram
  participant C as Client
  participant MM as MatchManager
  participant EN as engine
  participant ST as MatchStore
  C->>MM: action over the WebSocket
  MM->>MM: backup = structuredClone(state)
  MM->>EN: applyActionMut
  alt rule error
    MM->>MM: state = backup
    MM-->>C: error
  else accepted
    MM->>MM: actions.push, status finished if there is a winner
    MM->>ST: saveMatch, span wizwar.store saveMatch
    MM->>MM: kick, which schedules the AI or timers
    MM-->>C: broadcast match and state
  end
```

- `persistMatch` skips lobbies (no seed yet). It saves on start and after every accepted action, including AI and
  timeout actions.
- `persistGuests` saves the whole guest list (token, name, look, language, current match) whenever it changes.

## Restore on start

```mermaid
sequenceDiagram
  participant MM as "MatchManager constructor"
  participant ST as MatchStore
  participant EN as engine
  MM->>ST: load()
  ST-->>MM: matches and guests
  MM->>MM: rebuild guests and the byToken index
  loop each stored match
    MM->>EN: newGame(configFor(...))
    MM->>EN: applyActionMut for every stored action
    alt replays
      MM->>MM: status from winner, humans marked disconnected
      MM->>MM: start a reconnect timer per human seat, then kick
    else throws
      MM->>MM: WARN restore_failed, leave the file, count failed
    end
  end
```

- `load()` moves records written by a newer server (store `version` above `STORE_VERSION`, or `rulesVersion` above
  `RULES_VERSION`: a rollback) to `<dir>/matches/quarantine/` instead of replaying them with the older engine; they
  are never deleted, and rolling forward again restores them once moved back.
- A match that fails to replay stays on disk and is skipped. The counts (`restored`, `failed`, `quarantined`) are
  the `wizwar.matches.restore` gauge; `WizwarMatchRestoreFailed` and `WizwarMatchQuarantined` alert on them
  ([../runbooks/alerts.md](../runbooks/alerts.md#wizwarmatchrestorefailed)).
- **Cross-version fixtures:** `packages/server/test/fixtures/stored/` keeps matches (store v1 and v2) and replays
  (one with a custom card pack embedded in its config) saved by today's code, with the digest of the state they
  must restore to; `restoreCompat.test.ts` checks the current engine still gets there. Regenerate them (with
  `generate.ts`) only together with a `RULES_VERSION` bump.
- **Golden fixtures:** `packages/server/test/fixtures/golden/` keeps anonymised matches, replays and guests files
  from released versions (sampled from production and staging, and played nightly by each release's image);
  `goldenFixtures.test.ts` restores and replays each to its recorded state
  ([change-safety.md](change-safety.md#golden-fixtures)).

## Replays

```mermaid
sequenceDiagram
  participant U as Player
  participant UI as "ReplayViewer (client)"
  participant HTTP as "server.ts"
  participant MM as MatchManager
  U->>UI: open with ?replay=<id>, or load a saved file in the Lobby
  UI->>HTTP: GET /api/matches/:id/replay
  HTTP->>MM: replayFor(id)
  alt not finished
    MM-->>HTTP: RuleError, the seed would reveal hidden cards
  else finished
    MM-->>HTTP: ReplayRecord
    HTTP-->>UI: JSON, sent as attachment wizwar-replay-<id>.json
  end
  UI->>UI: isReplayRecord check, then ReplayPlayer builds snapshots
```

- Only finished matches have replays. A live match's seed would reveal the deck order and hidden hands.
- Seats in the record are `s<index>` with their display name, `human` or `ai`, and the AI style. Open seats show
  `?`.
- `ReplayPlayer` (`packages/client/src/Replay.tsx`) replays the whole match once. It keeps a snapshot every 20 actions
  (`SNAPSHOT_EVERY`), and `stateAt(step)` clones the nearest snapshot and applies the remaining actions. When an
  action fails (for example, a replay from an older engine version), the viewer stops there and shows
  `replay.stepFailed`. It draws `viewFor(state, null, { reveal: true })` on the 2D or 3D board, with step, play and
  speed controls and arrow keys.
- `replayMatch(rec, upTo)` in the engine does the same without snapshots (used by tests and tools).

## Tutorials

The tutorial engine itself is described in [tutorial.md](tutorial.md).

Tutorials (`TutorialRun` in `packages/engine/src/tutorial.ts`) run in the client and are never stored. They keep
`actions` in the same `{ playerId, action }` shape, and a lesson that restarts drops the actions it undoes. So
`tutorialConfig` plus `actions` replays the run, as long as no lesson `setup` step had to change the state. A lesson
`setup` (for example, the advanced ambush making sure you hold both shields) edits state outside the action log. It
leaves a run that arrives as planned unchanged.

Not to be confused with the 3D board's *instant replays* of key moments during a match: those re-play effects
from the current view in slow motion and use no stored data ([rendering-3d.md](rendering-3d.md#camera)).
