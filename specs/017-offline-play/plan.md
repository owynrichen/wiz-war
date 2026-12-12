# Plan: Offline play

**Spec**: [spec.md](spec.md) · **Tasks**: [tasks.md](tasks.md) · **Architecture**:
[docs/architecture/offline.md](../../docs/architecture/offline.md) · **Bead**: `wiz-war-fzgo.1`

## Technical context

- **Today**: `MatchManager` (`packages/server/src/match.ts`, ~1.5 k lines) owns lobby, seats, settings validation,
  the engine calls (`newGame`, `applyActionMut`, `viewFor`, `listActions`), the response/turn/reconnect/load timers
  (already injectable through `ManagerOptions.schedule`, `cancel`, `now`), AI seats (`chooseAction` inline or via
  `aiPool.ts` worker_threads), the catch-up replay (spec 010), persistence through `MatchStore`
  (`packages/server/src/store.ts`), analytics, OpenTelemetry spans and guest auth. `server.ts` owns HTTP, static
  files and caching (`cacheControl`), `/ws`, rate limits and `SECURITY_HEADERS`.
- **Already in the browser**: the engine (tutorial, `TutorialGame.tsx`), the AI in a module worker
  (`packages/client/src/workshop/sandbox.worker.ts`), IndexedDB (`workshop/drafts.ts`, `topDownCache.ts`).
- **Client networking**: `packages/client/src/net.ts` opens `new WebSocket('/ws')`, does auth, reconnect with
  backoff, the version gate and telemetry trace propagation.
- **Assets**: `assets/` is ~56 MB (cards 14, audio 27 incl. voice 12, models 7, boards 5.5); versioned `?v=` art and
  `/static/*` hashed chunks are `immutable`; `index.html`, `version.json` are `no-cache`.
- **CSP**: `script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob: ws: wss:` — no `worker-src`, so it
  falls back to `script-src 'self'`, which allows a same-origin SW and module workers.

## Design decisions

### D1. `MatchHost` extraction (phase 1)

Split `match.ts` into:

| Moves to `packages/host` (new workspace, no Node imports) | Stays in `packages/server` |
|---|---|
| `Match`, `Seat`, `MatchSettings`, settings validation and defaults, `matchConfig`, spellbook draft | Guest auth, tokens, rotation, rate and AI-seat caps |
| create / join / configure / start / action / ready / caughtUp handling | WebSocket I/O, `checkClientMessage` at the socket edge (also re-run inside the host) |
| Timers (response, turn, reconnect, load, catch-up limit) via injected `Clock` | `aiPool.ts` (Node workers) as one `AiRunner` |
| AI seats and take-over via injected `AiRunner` | JSON file store as one `HostStore` |
| Catch-up building (`CATCH_UP_MAX_VIEWS`) | OpenTelemetry spans, metrics, events (via a `HostObserver`) |
| Replay record building, `RULES_VERSION`/`PROTOCOL_VERSION` stamping | Analytics, pack store HTTP, open-match limits |

Interface sketch:

```ts
interface MatchHost {
  receive(from: PeerId, msg: ClientMessage): void; // validated with checkClientMessage
  connect(peer: PeerId, info: PeerInfo): void; disconnect(peer: PeerId): void;
  restore(records: StoredMatch[]): void; dispose(): void;
}
interface HostDeps {
  send(to: PeerId, msg: ServerMessage): void;
  clock: { now(): number; schedule(fn: () => void, ms: number): TimerHandle; cancel(h: TimerHandle): void };
  ai: AiRunner;            // chooseAction(state, player, style, seed, budgetMs): Promise<Action>
  store: HostStore;        // saveMatch(rec), load()  (JSON files on the server, IndexedDB in the browser)
  random: () => string;    // ids (crypto.randomUUID on both)
  observer?: HostObserver; // spans/metrics/events; no-op in the browser
  packs?: PackSource;      // custom cards by share code (HTTP on the server, cache in the browser)
}
```

`MatchManager` becomes a thin adapter that owns guests and builds a `MatchHost`. Done in small PRs behind the existing
tests: first inject `Clock`/`AiRunner`/observer, then move pure functions, then the class.

**Parity proof**: a new `packages/host/test/parity.test.ts` runs every golden game (`packages/engine/test/golden`,
`packages/server/test/fixtures/golden`) and restore fixture (`fixtures/stored`) through (a) the server adapter and
(b) the browser host in a worker (`@vitest/web-worker` in vitest, plus a Playwright run of the real worker), with a
fake clock, comparing the full `ServerMessage` stream per peer byte-for-byte after stripping trace fields. The protocol
golden (`__golden__/protocol-server.json`) covers both.

### D2. In-browser host and transport (phase 2)

- `packages/client/src/offline/host.worker.ts`: imports `@wizwar/host`, the engine and the AI; AI decisions run in a
  second worker (the sandbox worker, generalised) so the host stays responsive. Clock = `setTimeout` in the worker.
- `Transport` interface in `net.ts`: `send(msg)`, `onMessage`, `onState('connecting'|'open'|'closed')`, `close()`.
  `WsTransport` is today's code; `LocalTransport` posts to a `MessageChannel` port of the host worker. Messages are
  structured-cloned (no JSON) but pass the same `checkClientMessage`.
- Local identity: a fixed local guest per device; pass-and-play seats are local peers on the same port, with the
  host told which seat is "in front" (see D5).
- The worker is a lazy chunk; nothing new on the first screen.

### D3. Service worker (phase 3)

- **Workbox `injectManifest`** with our own `sw.ts` built by Vite to `/sw.js` (served `no-cache`, scope `/`).
  Precache: `index.html`, the entry and lazy `/static/*` chunks, fonts, the UI kit, locale JSON. Revision = release tag.
- Routes: `/static/*` and `?v=` art → cache-first (immutable, so never stale); `index.html`, `version.json` →
  network-first with a 3 s timeout, cache fallback; `/api/*`, `/ws`, `/admin*`, anything `no-store` → network only.
- CSP: add `worker-src 'self'` and `manifest-src 'self'` explicitly; no inline registration script (registration is in
  `main.tsx`). `connect-src` unchanged. COOP unchanged.
- Update flow: new SW installs and waits; the client shows "New version ready – Reload" (localized) only on menus;
  `skipWaiting` on the user's tap; a running offline game is saved first.

### D4. Packs (phase 3-4)

- `tools/offline-packs.mjs` (build step) writes `dist/offline/packs.json`: per pack the URL list, bytes and release
  tag, built from the art manifest (`data/art/manifest.json`), the per-school chunks (#179), `data/audio/sounds.json`
  and voice manifests.
- Packs: `core` (shell, base schools, models, boards, sfx, UI), `voices`, `music`, `malefic-curses`,
  `bestial-forces`, `custom:<code>` (pack JSON from `/api/packs/:code`, cached when opened online).
- One Cache Storage cache per pack and tag (`wizwar-pack-core-v1.42.0`); the SW serves from any pack cache.
  Download runs in the page (fetch with progress, 4 at a time), resumable by URL list, then flips the pack's IndexedDB
  record to `complete`. Old tags are deleted after the new one completes.
- Quota: check `estimate()` before starting; request `persist()`; on `QuotaExceededError` roll back that pack.

### D5. Offline modes (phases 4-5)

- **Offline menu** (`Play offline`): vs AI, pass-and-play, continue saved game, replays, Download packs. Settings and
  expansions limited to downloaded packs.
- **Saves**: the host's `HostStore` in the browser writes the `StoredMatch` record (same format, `STORE_VERSION`) to
  IndexedDB after every action, so restore uses the same `migrateStoredMatch` path as the server.
- **Pass-and-play**: each human seat is a peer; the client shows a hand-off screen between any two different seats
  acting (turn change or a prompt for another seat). The board renders from the "public" view while the hand-off
  screen is up (no hand, no hidden info). Focus moves to the hand-off button; it is announced through the live
  region; reduced-motion respected; optional "skip hand-off when the only other players are AI".
- **Unavailable offline**: lobby, join, share code fetch (uncached), profile sync, report upload, admin, Library
  voice lines not downloaded. Disabled with a reason tooltip and `aria-disabled`.
- **Queues**: problem reports (`report/capture.ts`) and telemetry (`telemetrySdk.ts`) write to an IndexedDB outbox
  (size-capped, 7-day TTL); flushed on `online` events and app start. Background Sync where supported.

### D6. IndexedDB (`wizwar-offline`, v1)

| Store | Key | Value |
|---|---|---|
| `saves` | `matchId` | `StoredMatch` + `mode`, `updatedAt`, `rulesVersion`, `protocol` |
| `replays` | `matchId` | `ReplayRecord` + summary for the list |
| `packs` | `packId` | `{ tag, status, bytes, urls, completedAt }` |
| `settings` | key | offline-only preferences (install hint dismissed, last setup) |
| `outbox` | auto | `{ kind: 'report'|'telemetry', body, createdAt }` |

The existing `settings.ts` store and Workshop drafts DB are untouched. Migrations: an `upgradeneeded` ladder like
`settings.ts`; saves run the server's `migrateStoredMatch`; a save whose `rulesVersion` the engine can't load becomes
a replay-only entry with a message.

### D7. Mobile (phase 6)

- Manifest: add `id`, `screenshots`, `orientation: any`, iOS `apple-touch-icon` and `apple-mobile-web-app-*` meta.
- iOS: no install prompt (custom hint); storage for a non-installed site can be evicted after 7 days of no use, the
  home-screen app gets its own persistent-ish storage; Cache Storage ~ quota shared with IndexedDB. Detect missing
  packs at start.
- Memory: offline mode defaults to 2D on phones under 4 GB (`navigator.deviceMemory` where available, else iPhone
  model heuristics already in `usePhone.ts`), texture budget (`textureBudget.ts`) at the low tier, one AI worker.
- Capacitor (later, private only): wraps the same build; TestFlight / sideloaded APK for friends. Trademark (Wiz-War is
  a published game) and app-store review risk mean no public store listing.

## Constitution check

Localization (all strings via `t()`), accessibility (hand-off screen, disabled reasons), architecture docs
(`docs/architecture/offline.md`), bundle budgets (lazy chunks), tests first (parity before UI).

## Risks

| Risk | Mitigation |
|---|---|
| Host/server drift | One `MatchHost`; parity suite in CI |
| iOS eviction | Push install; detect and re-download; persist() |
| iPhone memory in 3D | 2D default on small devices; low texture tier |
| Cache size on phones | Selectable packs; Core ≈ 35 MB |
| SW serving stale code | Revisioned precache; network-first index; update prompt |
| Big refactor of `match.ts` | Stepwise PRs behind existing server tests |
