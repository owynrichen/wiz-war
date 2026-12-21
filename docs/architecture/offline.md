# Offline play

Last reviewed: 2026-12-20

**Status: approved 2026-12-12; phases 1 (the shared `MatchHost`), 2 (the in-browser host), 3 (the service worker and install), 4 (packs, saves, replays, vs AI offline), 5 (pass-and-play), 6 (mobile: eviction notice, iOS offline smoke) and 7 (offline UI, outbox, shared results) built, the rest in progress** ([specs/017-offline-play](../../specs/017-offline-play/spec.md), epic `wiz-war-fzgo`).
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

The local host speaks the same `ClientMessage`/`ServerMessage` protocol (`packages/engine/src/protocol.ts`), as the
same JSON text, and runs `checkClientMessage` on every message, so the game, catch-up and replay screens don't know
which transport they use.

- **Client**: `useNet(kind)` in `packages/client/src/net.ts` takes a `TransportKind`
  (`packages/client/src/transport.ts`): `wsTransport` (the server, reconnects with backoff, telemetry and trace
  context) or `localTransport` (`packages/client/src/offline/localHost.ts`: no reconnects, no telemetry, its own
  guest token under `wizwar.offline.token` so the online guest is never replaced). `/?offline` runs the whole app
  against the local host (the offline menu replaces it in phase 4).
- **Worker**: `packages/client/src/offline/host.worker.ts` (a lazy chunk, its own bundle budget) loads every
  expansion school (`offline/hostSchools.ts`: the six expansion schools and the Grimoire, awaited before the host is built and
  any client message, so create, start and resume of saves never lack code: "expansion code not loaded", wiz-war-a06e;
  all are `static/` chunks the service worker precaches; a failed chunk is retried once on a network
  error, then logged with `console.error` and answered to every client message as "Something went wrong: school code
  failed to load: <school> (<chunk URL>…): <cause>", so a report names the chunk), builds one `MatchHost` and gives each connection a `LocalHub` session
  (`packages/host/src/local.ts`): what `server.ts` does for a socket (the auth message, the schema check, `dispatch`,
  error replies) without rate limits, origins or analytics. The page sends `{ type: 'connect' }` with a
  `MessagePort`; the worker answers `{ type: 'open' }`, then JSON text both ways; `{ type: 'close' }` disconnects.
- **AI**: the AI seats search inline in the host worker (the host's `aiPool` is unset), which is already off the
  page's thread; a human's reply waits at most one AI budget (250 ms). This replaces the plan's second AI worker
  (nested workers are not reliable in older Safari).

```mermaid
sequenceDiagram
  participant C as Client
  participant L as LocalTransport
  participant H as host.worker
  C->>L: auth, create, start
  L->>H: postMessage on port
  H-->>C: welcome, match, state
  C->>H: action
  H->>H: applyActionMut, save to IndexedDB
  H->>H: AI seat chooses its action
  H-->>C: state
```

The `offline` e2e suite (Chromium and WebKit) installs the service worker, downloads Core from Settings → Offline
play, turns the network off (`context.setOffline`), reloads, starts a match against the AI, reloads mid-game (the
autosave resumes it) and checks that downloaded art shows. `playOffline` plays a whole game vs AI against the
in-browser host and watches its local replay. `hotseat` plays two players on one device through three hand-offs, checking each covers
the screen, holds focus and survives Esc.

Parity (`packages/host/test/parity.test.ts`): every golden game and restore fixture, and a scripted game with humans,
an AI seat, clocks and timeouts, run through the server's `MatchManager` and the bare `MatchHost` with a fake clock,
counting ids and a still AI clock; every peer's message stream must be identical. A second scripted game runs as JSON
text through `LocalHub` and must match what the server sends. The e2e suites `playOffline` (Chromium, a full game vs
AI) and `playOfflineShort` (WebKit as an iPhone) play through the real worker.

## Service worker and caching

- **Build**: `vite-plugin-pwa` with Workbox `injectManifest` compiles `packages/client/src/sw.ts` (its own
  `tsconfig.sw.json`, WebWorker types) to `dist/sw.js` and injects the shell's file list: `index.html`, the root
  icons and manifest, and every `/static/*` file (about 5.8 MB: scripts, styles, fonts, the UI kit). The server sends
  `/sw.js` with `no-cache` (`cacheControl`), so the browser checks for a new one on every visit.
- **Routes**: the precache answers its own files (hashed `/static/*` are their own revision); page navigations go to
  the network first (4 s timeout) and fall back to the precached `index.html` (the navigation route is registered
  before the precache, whose own match for `/` would otherwise answer every navigation with the old shell, so a
  reload never reached a new build: wiz-war-up9h); `/assets/*` is served from a downloaded
  pack's cache when one has the exact URL (versioned `?v=` art, so it's the same file), else the network, else a
  plain network error; `version.json` network first. `/api/*`, `/ws` and everything else have no route: the network
  only, never cached.
- **Precache and runtime cache** (wiz-war-vu2z): the precache is the shell, first screen, host worker with every school chunk,
  2D board, fonts and locale text (186 entries, 3.5 MB, down from 257 / 6.3 MB; three.js is not in it, and the 2D board never loads it). Rarely used lazy chunks (3D board and
  pieces, Library, rules, Workshop and editors, Sandbox, reports and pack screens; the list is `LAZY_NAMES` in
  `vite.config.ts`) plus the retina and portrait UI art are left out (`globIgnores`) and served cache-first from the
  runtime cache `wizwar-chunks` (offline and not stored yet: a plain network error, never a rejected `respondWith`) (`sw.ts`, at most 200 entries) after their first fetch. The build writes their names to
  `/static/lazy-chunks.json`; downloading the **core** pack also stores them in `wizwar-chunks` (`cacheLazyChunks` in
  `packs.ts`; removing core deletes that cache), so the 3D board and Library work offline after the download. Navigation
  stays network-first (up9h).
- **Models and sounds are not precached**: a
  model or sound is stored once: in the browser's HTTP cache (client URLs carry `?v=<content hash>` from the art
  manifest and are served `public, max-age=31536000, immutable`; voice lines also carry the hash in the file name) or in
  a downloaded pack's cache. A changed file has a new `?v=`, so the old URL is never asked for again, and a pack
  built for another release is out of date and is replaced by the next download (wiz-war-kga7).
- **Registration** (`packages/client/src/offline/pwa.ts`, from `main.tsx`): production builds only, after `load`.
  Browser automation (`navigator.webdriver`) gets no service worker unless the page is opened with `?sw` (kept for the
  session), so the e2e suites that mock requests with `page.route` still see every request.
- **Updates**: a new worker installs in the background and waits. The existing "A new version of Wiz-War is available
  – Reload" banner also shows for a waiting worker, on menus only (never mid-game); Reload sends it `SKIP_WAITING`,
  reloads on `controllerchange` (or after 3 s). Online, a reload always gets the newest `index.html` from the network;
  its hashed files aren't in the old worker's precache, so they come from the network too and builds never mix.
- **Stale tabs** (wiz-war-ew3u, `packages/client/src/appUpdate.ts`): the same update path also covers a tab left open
  across a deploy. A new build is noticed from the `welcome` message's `clientVersion`, a `/api/version` poll (every
  5 min and when the tab comes back into view; not in offline mode) and failed code-chunk loads (`vite:preloadError`,
  dynamic-import rejections; counted only when the server answers that the file is gone, or, where the browser names no
  file, that it is reachable: with the network down it is not a deploy, wiz-war-nhll.5.6). Noticing one also asks the service worker to check for its update. On menus it is the
  banner above; in a match the "Wiz-War was updated" dialog waits for a safe point (not this player's turn, no
  decision of theirs pending; "After this game" hides it until the menus), except a lost chunk, which can't wait.
  Reload goes through `reloadForUpdate`, and the match resumes through the reconnect. Each prompt is logged
  (`app.update` warn with the reason and chunk URL, `app.update_prompt` counter); the reason and build are kept in
  `sessionStorage` across the reload, and if the reloaded page is the same build hitting the same reason (and chunk)
  it logs `app.update-loop` instead of prompting again (wiz-war-up9h).
- **CSP** (`SECURITY_HEADERS`): `worker-src 'self'` and `manifest-src 'self'` added; no inline scripts.
- **Install** (`OfflineSettings.tsx`, Settings → Offline play): Chrome, Edge and Android get the browser's prompt
  (`beforeinstallprompt`, kept from page load); iOS gets the "Share, then Add to Home Screen" hint and why it matters
  (Safari may clear a site's data after a week unused; the home-screen app keeps it). `site.webmanifest` has `id`,
  `orientation: any` and `categories`; `index.html` already carries the Apple meta tags and touch icon.

## Offline packs

- **List**: `GET /api/offline/packs` (`packages/server/src/offlinePacks.ts`, built once per server run from `assets/`
  and `data/`, `no-cache`) returns the release (the server's version) and the packs: `core` (UI, boards, base card
  art, icons, models, effects, tokens, rules pictures, sound effects and ambience, about 33 MB with one sound
  format), `malefic-curses` and `bestial-forces` (card art only their cards use; a pack with no such files is left
  out), `music` and `voices`. Each file is listed with its URL exactly as the client asks for it (`assetUrl`: `?v=`
  from the art manifest) and its size; sounds come as webm and m4a, and the device downloads only the format its
  browser plays (the audio engine's order).
- **Download** (`packages/client/src/offline/packs.ts`): checks `navigator.storage.estimate()`, asks for
  `navigator.storage.persist()`, fetches four files at a time into the Cache Storage cache
  `wizwar-pack-<id>-<release>` with progress, keeps files already there (a stopped download resumes), and on any
  failure, a quota error or Cancel deletes the partial pack. On success the pack's older releases are deleted; on failure the record of the release that was there stays. Its
  `packs` record says `partial` or `complete` and which release; a complete pack of another release shows "Update
  available".
- **Serving**: the service worker answers `/assets/*` from any pack cache with the exact URL; offline, a file of the
  same path from another release beats nothing (`ignoreSearch`). Byte-range requests (audio elements, Safari) get a
  `206` cut from the cached file (`workbox-range-requests`).
- **UI**: Settings → Offline play (`OfflineSettings.tsx`, its own chunk, the shared `<Loading>` while the list
  loads): a checkbox per pack with its size and state, the storage used and free, one Download button with the total,
  a progress bar per pack, Cancel, and Remove per downloaded pack. Phones start with Core only, other devices with
  every pack; Core is always included. `missingPacks()` notices packs whose cache was cleared (iOS eviction) and
  forgets them, so they are offered again.

## Local storage (IndexedDB `wizwar-offline`)

`packages/client/src/offline/db.ts`, version 1 (an `onupgradeneeded` ladder: each later version adds its own step).
The page and the host worker both use it.

| Store | Key | Holds |
|---|---|---|
| `saves` | match id | `StoredMatch` (the server's record format and `STORE_VERSION`) plus `mode` (`ai` or `hotseat`): one autosave per mode, written after every action |
| `replays` | match id | the `ReplayRecord` of every finished offline match (plus `mode`, `savedAt`) |
| `packs` | pack id | release, `partial` or `complete`, bytes, file count |
| `settings` | key | `guests` (the local host's guest records); offline-only preferences |
| `outbox` | auto | queued problem reports and telemetry (phase 7) |

The host worker (`host.worker.ts`; the store is `saveStore.ts`) loads the saves and guests before it starts the `MatchHost`, whose `store`
writes them back in order. A write is done when its IndexedDB transaction commits (a full disk aborts it after the request
succeeded); a failed write is logged with `console.error` (`offline save failed`) and the match goes on in memory. A save
written by a newer build (higher store or rules version) is neither replayed nor deleted by an older worker. Restoring replays the action log with the current engine (`migrateStoredMatch` for older
store formats), exactly as the server restores; a save this build can't continue (a rules change) becomes a replay
marked `outdated` and its save is dropped. The page's offline guest token is `wizwar.offline.token` in
`localStorage`. Nothing secret is stored: offline guests only exist on this device.

## Modes and offline UI

- **vs AI**: Play offline (main menu) opens `/?offline`: the same lobby, match setup and game screens against the
  in-browser host; Play online goes back. A match closed mid-game comes back on the next start (the autosave and the
  guest's reconnect). The end screen's Watch replay and Download replay read the local replay
  (`offline/replays.ts`).
- **Pass-and-play** (`packages/client/src/offline/hotseat.ts`, `HandOff.tsx`): in the offline match setup, "Taking
  turns on this device" (2-4) and the other players' names (kept in `localStorage` `wizwar.offline.hotseat`). Each
  other player is a guest of their own with their own connection to the host (`useNet` slots 1-3, tokens
  `wizwar.offline.seat<n>.token`), so the host's hidden information works exactly as online and no host change was
  needed; they join the first player's match by themselves. The clocks are off (`turnSeconds` and `responseSeconds`
  0). `useHotseat` shows the seated player who has something to decide (the one shown keeps the screen while still
  deciding; AI turns keep the last player's view); between two different people the hand-off screen (an opaque
  modal `<dialog>`: focus on its button, Esc can't skip it, announced by its title and text) covers everything until
  "I'm <name>: show my turn". `ready` and `caughtUp` go out for every player here at once (one shared table), and
  leaving leaves for everyone. A reload brings every player back to the match (each connection reconnects).
- **Offline UI**: the top bar says "Playing offline"; online with no network and no connection, a "No connection:
  play offline" chip switches over. Offline, the waiting room says only players on this device and the AI can take
  seats (no invite link); published card packs need a connection, so the pack field is replaced by "Add my Card
  Workshop drafts to the deck" (decision 7): the host worker reads the Workshop's drafts (`wizwar-workshop`) when a
  page connects, keeps those that pass the published-pack checks (`validatePack`, at most 40) and offers them as a
  pack under the fixed code `WW-DRFT-0000` (`DRAFTS_CODE`); the client installs the match's scoped cards from the
  view's `config.customCards` instead of `/api/matches/:id/cards`. The other screens
  work offline from the shell: Library, Rules, tutorials, Workshop and its Try it, replays.
- **Outbox** (`packages/client/src/offline/outbox.ts`, IndexedDB `outbox`): a problem report that can't be sent is
  kept ("saved on this device, sent automatically the next time you're online"; the guest token is added when it
  goes out, never stored), and telemetry batches that fail while `navigator.onLine` is false are kept too. Capped at
  8 MB and 300 items, oldest telemetry dropped first, 7-day TTL; flushed at page load and on the `online` event,
  oldest first, stopping at the first network failure (a 4xx other than 429 drops the item).
- **Shared results** (decision 6, opt-in per game): offline, the end screen offers "Share this result" when the
  player allows analytics (`privacy.analytics`). The finished save goes to the outbox without names or guest ids;
  `POST /api/offline/results` (`packages/server/src/offlineResults.ts`, same-origin, 30 a minute per address, 256 KB; replayed in a worker thread under a server-wide cap, a bounded queue, two in flight per address and a 5 s budget, `offlineReplay.ts`, wiz-war-vpct)
  refuses other rules versions (409), custom packs and malformed records, replays the actions with the server's
  engine (each through `validateAction`), requires a winner, and records it in the gameplay statistics only
  (`analytics.recordMatch`, id `off-…`; the same game counts once: a hash of its seed and actions is remembered, 20,000 in memory, and a repeat answers `202 {duplicate: true}`, wiz-war-nhll.5.9); it is never a server match or replay.

Seats and faults (GH #315): nobody else can sit at an open seat in the in-browser host, so the waiting room offers no
"Open for a human", and a seat still open at the start is played by the AI (`openSeatsAreAi`, Casual unless "Empty
seats at start" says otherwise). Blank or non-numeric numeric settings fall back to their defaults. A bug inside the
host replies `server.local-fault` with its reason and is logged with `console.error`, so it reaches telemetry and
reports instead of a bare "Something went wrong".

## Mobile

- **Install**: an installable PWA first (Settings → Offline play: the browser's prompt, or the iOS hint). On iOS a
  site's storage can be cleared after seven days without a visit unless it is on the home screen, so at every start
  with the service worker active the app runs `missingPacks()`: packs recorded as downloaded whose cache is gone are
  forgotten, and a toast says so (offline: their pictures and sounds are missing; online: download them again, and
  the home-screen app keeps them).
- **Memory and speed**: offline play uses the same board, view and texture choices as online: the one-time "try 2D"
  suggestion on weak devices (`viewHint.ts`: memory, cores, GPU), the 2D board on phones by choice, and the texture
  budget's tiers (`textureBudget.ts`). The host worker adds about 87 KB of script and one match's state; every AI
  style plays offline with the server's 250 ms search budget (under the 1.5 s cap agreed for Competitive on phones).
  A real-device memory measurement on an iPhone is a follow-up (`wiz-war-fzgo` children).
- **iOS Simulator smoke offline**: `tools/ios-sim-smoke.mjs` with `OFFLINE=1` installs the service worker (`?sw`),
  runs `OFFLINE_ON` (`tools/ios-sim-net.sh on <host>`: the macOS packet filter drops traffic to the site; safaridriver
  on localhost keeps working), checks the server is unreachable, and plays the smoke against `?offline`; the
  `ios-sim` workflow runs it after the online smoke and always restores the network.
- **Capacitor** (later, decision 8): only after iOS eviction has been measured, and only as a private build;
  Wiz-War's trademark and app-store review make a public store listing a risk.

## Later: local Wi-Fi multiplayer

Two options: WebRTC data channels with the offer and answer exchanged by QR code (stays a PWA, one device runs the
`MatchHost`), or native mDNS discovery in the Capacitor build. Neither is planned yet.

## Testing

Adversity (flaps, deploy mid-session, full disk, old saves, two tabs, lifecycle): [offline-adversity.md](offline-adversity.md).

Parity suite (host vs server), airplane-mode e2e in Chromium and WebKit (`context.setOffline(true)`), and the iOS
Simulator smoke (`tools/ios-sim-smoke.mjs`, [ci.md](ci.md#webkit-and-ios)) with the network off.
