# Spec: Offline play (installable app, in-browser match host, vs AI and pass-and-play)

**Bead**: `wiz-war-fzgo.1` (epic `wiz-war-fzgo`) · **Status**: approved (2026-12-12), in progress ·
**Plan**: [plan.md](plan.md) · **Tasks**: [tasks.md](tasks.md) · **Architecture**:
[docs/architecture/offline.md](../../docs/architecture/offline.md)

## Decisions (Owyn, 2026-12-12)

The spec was approved with these answers to its open questions:

1. **MVP scope**: pass-and-play is in the MVP (phases 1-7).
2. **Service worker tooling**: Workbox, at build time (`injectManifest`, our own SW source).
3. **Default packs**: Core is preselected on phones, everything on desktop; players can always pick any packs.
4. **Offline saves**: one autosave per mode (vs AI, pass-and-play), to start.
5. **AI styles**: all three on phones, Competitive capped at a 1.5 s budget.
6. **Uploading offline games**: opt-in upload of finished offline games when back online.
7. **Workshop drafts**: playable against the AI offline.
8. **Capacitor**: wait and measure iOS eviction first.
9. **Local Wi-Fi multiplayer**: WebRTC with a QR handshake is the direction.

## Summary

Wiz-War today needs the server for every match: the Node `MatchManager` runs the rules, the timers, the AI seats and
the catch-up replay, and the client only renders. The tutorial and the Workshop sandbox already run the engine in the
browser, so the rules themselves are portable; what isn't is the **match hosting** around them.

This feature:

- **extracts a transport-agnostic `MatchHost`** from `packages/server/src/match.ts` that both the server and an
  in-browser host use, so there is one implementation of timers, AI seats, catch-up and protocol validation;
- runs that host **in a Web Worker** speaking the same protocol (`packages/engine/src/protocol.ts`) over a
  `MessageChannel`, behind a client **transport abstraction** (WebSocket or local);
- turns the site into an **installable PWA** with a service worker, a "Download for offline play" screen with
  selectable packs, an update flow and IndexedDB storage for saves, replays, packs and settings;
- adds two **offline modes**: vs AI and pass-and-play (hot-seat, hand hidden between turns);
- targets **phones and tablets** (iOS and Android PWA) as well as desktop, with a later private Capacitor wrapper.

## User scenarios

### US1: Play the AI with no network (P1, MVP)

A player who has opened the site once and chosen "Download for offline play" puts the phone in airplane mode, opens
the home-screen app, chooses **Play offline → vs AI**, sets up a match (players, AI style, schools, expansions they
downloaded, optional rules) and plays it to the end in 2D or 3D. Closing the app mid-game and reopening it resumes
the game. The replay is saved locally and can be watched offline.

**Acceptance**: in Chromium and WebKit with the network off, a full 2-player game vs Casual AI starts, plays, is
killed and reloaded mid-turn, resumes at the same state, and finishes; the replay plays back.

### US2: Install the app (P1, MVP)

On Android/desktop Chrome and Edge the menu shows **Install** (the `beforeinstallprompt` event). On iOS Safari, where
there is no prompt, a one-time hint shows "Share → Add to Home Screen" with a picture, and explains that offline
packs are only kept reliably for the installed app.

### US3: Download for offline play (P1, MVP)

A **Download for offline play** screen (Settings and the offline menu) lists packs with sizes: Core (required),
Voices, Music, Malefic Curses, Bestial Forces, plus the custom card packs already opened. It shows the storage
estimate (`navigator.storage.estimate()`), a progress bar per pack, pause/cancel, and asks for persistent storage
(`navigator.storage.persist()`). Packs are versioned by release tag; a pack from an older release is marked
"Update available".

### US4: Pass-and-play (P2)

Two to four people share one device. Each seat is a human named by the players. Between turns a full-screen
**hand-off screen** ("Pass to Morgana") hides the board's private information and the hand; the next player taps
"I'm Morgana, show my hand". Prompts aimed at another player (counter spells, discards, choices) interrupt with the
same hand-off screen for that player, then return. Timers are off by default.

### US5: Clear offline UI (P1)

Online-only features (lobby, joining, share codes not yet cached, problem-report upload, profile sync, the admin
screens) are disabled offline with a short reason, not hidden silently and not left to fail. A small status chip
shows "Offline". Problem reports and telemetry are **queued** and sent when back online.

### US6: Updates (P1)

When a new release is deployed, an installed app gets the new shell in the background and shows "A new version is
ready – Reload". It never swaps code under a running game: the update applies at the next menu visit or on reload.
A saved offline game from an older rules version is migrated or, if it can't be, kept as a replay with a message.

### Edge cases

- Storage full or quota denied mid-download: the pack stops, the partial pack is removed, the player is told how much
  space is needed.
- iOS evicts a non-installed site's storage after 7 days without use: the app detects the missing packs at start and
  offers to re-download (online) or says which packs are missing (offline).
- The online game is in progress when the network drops: that stays the existing reconnect flow; it never silently
  becomes an offline game.
- Old service worker + new server: the version gate (`version.json`, `PROTOCOL_VERSION`) keeps online play on the
  existing `reload` path.

## Requirements

- **FR-001** One `MatchHost` implementation is used by the server and the browser; no rules or hosting logic is
  duplicated.
- **FR-002** The in-browser host implements the same `ClientMessage` / `ServerMessage` protocol, so `Game.tsx`, the
  catch-up and the replay screens run unchanged on either transport.
- **FR-003** The golden games and restore fixtures pass through the in-browser host with identical outputs.
- **FR-004** The app shell, the downloaded packs and all offline modes work with no network in Chromium and WebKit.
- **FR-005** The service worker obeys the existing CSP (no inline scripts, `worker-src 'self'`), and never caches
  `/api/*`, `/ws`, admin routes or `no-store` responses.
- **FR-006** Packs are versioned by release tag and the update never breaks a running game.
- **FR-007** Offline saves, replays, packs metadata and settings live in a versioned IndexedDB database with
  migrations.
- **FR-008** Pass-and-play hides each player's private information between turns, keyboard and screen-reader
  accessible.
- **FR-009** Online-only features show why they are unavailable offline; reports and telemetry queue and flush later.
- **FR-010** Every new string is localized (constitution III); RTL layouts work.
- **FR-011** No secrets in the client; offline data holds no tokens beyond the existing guest token.
- **FR-012** The first-screen bundle budget doesn't grow by more than 2 KB gz (SW registration only); the host and
  the offline UI are lazy chunks.

## Success criteria

- **SC-001** Airplane-mode e2e (Chromium, WebKit) passes for vs AI and pass-and-play.
- **SC-002** The iOS Simulator smoke (czh.23) passes with the network off after install.
- **SC-003** A 2-player 3D game on an iPhone 13-class device stays under 400 MB of memory and 30 fps median.
- **SC-004** Parity suite: 100 % of golden games and restore fixtures identical between server and worker host.

## Out of scope (for now)

Online play over a flaky network (unchanged), local Wi-Fi multiplayer (later, see the architecture doc), App Store
or Play Store publishing, offline account features.
