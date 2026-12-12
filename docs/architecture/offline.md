# Offline play

Last reviewed: 2026-12-12

**Status: approved 2026-12-12; phase 1 (the shared `MatchHost`) built, the rest in progress** ([specs/017-offline-play](../../specs/017-offline-play/spec.md), epic `wiz-war-fzgo`).
How Wiz-War plays with no network: one match host shared by the server and the browser, a service worker and offline
packs, and the offline modes (vs AI, pass-and-play) on desktop, phones and tablets.

## Components

```mermaid
flowchart LR
  subgraph Browser
    UI["Game.tsx and menus"] --> T{"Transport"}
    T -->|online| WS["WsTransport"]
    T -->|offline| LT["LocalTransport"]
    LT -->|MessageChannel| HW["host.worker: MatchHost"]
    HW --> AIW["AI worker"]
    HW --> IDB[("IndexedDB wizwar-offline")]
    SW["Service worker"] --> CS[("Cache Storage packs")]
  end
  subgraph Server
    WSS["server.ts /ws"] --> MM["MatchManager adapter"]
    MM --> MH["MatchHost"]
    MH --> POOL["aiPool workers"]
    MH --> FS[("JSON file store")]
  end
  WS --> WSS
```

`MatchHost` (`packages/host/src/matchHost.ts`, workspace `@wizwar/host`) holds everything about running a match
that isn't Node-specific: lobby, seats and settings, engine calls, timers, AI seats and take-over, catch-up and replay
building, and guests with their tokens (the in-browser host signs in one local guest per seat). Its environment is
injected through `HostOptions`: `send`, the clock (`now`, `schedule`, `cancel`), an `aiPool`, a `store` (the
`MatchStore` record format), `packs` and an `observer` (`HostObserver`: spans, events, logs, metrics; `noopObserver`
by default). `dispatch` routes a client message to the host. The server's `MatchManager`
(`packages/server/src/match.ts`) is the host with the OpenTelemetry observer; `server.ts` keeps the socket, the auth
message, rate limits, AI-seat caps' addresses and analytics.

## Protocol over a MessageChannel

The local host speaks the same `ClientMessage`/`ServerMessage` protocol (`packages/engine/src/protocol.ts`) and runs
`checkClientMessage` on every message, so the game, catch-up and replay screens don't know which transport they use.

```mermaid
sequenceDiagram
  participant C as Client
  participant L as LocalTransport
  participant H as host.worker
  participant A as AI worker
  C->>L: auth, create, start
  L->>H: postMessage on port
  H-->>C: welcome, match, state
  C->>H: action
  H->>H: applyActionMut, save to IndexedDB
  H->>A: choose action for AI seat
  A-->>H: action
  H-->>C: state
```

Parity is proven by running the golden games and restore fixtures through the server adapter and the worker host
with a fake clock and comparing every peer's message stream.

## Service worker and caching

- Built with Workbox `injectManifest` from our own source; `/sw.js` is served `no-cache`.
- `/static/*` and `?v=` art (already `immutable`, see `cacheControl` in `packages/server/src/server.ts`): cache
  first. `index.html` and `version.json`: network first, cache fallback. `/api/*`, `/ws`, admin, `no-store`: network
  only, never cached.
- CSP (`packages/server/src/security.ts`) gains `worker-src 'self'` and `manifest-src 'self'`; no inline scripts.
- Updates: the new worker waits; the menu offers "Reload"; a running game is saved first and never swapped.

## Offline packs

`packs.json` (built per release) lists each pack's URLs, bytes and release tag: `core`, `voices`, `music`, one per
expansion and `custom:<code>` for card packs opened online. Each pack downloads into its own cache
`wizwar-pack-<id>-<tag>`; the old tag is deleted after the new one completes. The page checks
`navigator.storage.estimate()`, asks for `persist()` and rolls a pack back on a quota error.

## Local storage (IndexedDB `wizwar-offline`)

| Store | Holds |
|---|---|
| `saves` | `StoredMatch` records (the server's format and `STORE_VERSION`), migrated with `migrateStoredMatch` |
| `replays` | `ReplayRecord`s of finished offline games |
| `packs` | pack id, tag, status, bytes |
| `settings` | offline-only preferences |
| `outbox` | queued problem reports and telemetry, size-capped, 7-day TTL |

A save from a rules version the engine can't load is kept as a replay with a message. Nothing secret is stored: the
only credential is the existing guest token, and offline matches need none.

## Modes and offline UI

- **vs AI**: the host's AI seats run in a worker; phones default to 2D and the low texture tier.
- **Pass-and-play**: each human seat is a local peer; a hand-off screen hides hands and private state between turns
  and for prompts to another seat.
- **Unavailable offline** (disabled with a reason): lobby, join, uncached share codes, profile sync, report upload,
  admin. Reports and telemetry queue in the outbox and flush when back online.

## Mobile

Installable PWA first. iOS has no install prompt (a hint explains Add to Home Screen) and can evict a non-installed
site's storage after 7 days without use, so the app checks its packs at start. A private Capacitor build is a later
option only; Wiz-War's trademark and app-store review make a public store listing a risk.

## Later: local Wi-Fi multiplayer

Two options: WebRTC data channels with the offer and answer exchanged by QR code (stays a PWA, one device runs the
`MatchHost`), or native mDNS discovery in the Capacitor build. Neither is planned yet.

## Testing

Parity suite (host vs server), airplane-mode e2e in Chromium and WebKit (`context.setOffline(true)`), and the iOS
Simulator smoke (`tools/ios-sim-smoke.mjs`, [ci.md](ci.md#webkit-and-ios)) with the network off.
