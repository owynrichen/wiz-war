# Spec: Offline play (installable app, in-browser match host, vs AI and pass-and-play)

**Bead**: `wiz-war-fzgo.1` (epic `wiz-war-fzgo`) · **Status**: draft for Owyn's approval (2026-12-12) ·
**Plan**: [plan.md](plan.md) · **Tasks**: [tasks.md](tasks.md) · **Architecture**:
[docs/architecture/offline.md](../../docs/architecture/offline.md)

## Open questions (for Owyn)

1. **MVP scope.** The MVP is "vs AI, offline, on desktop and phone, as an installable PWA" (phases 1-4 and 6, about 23 days). Pass-and-play
   is phase 5. Ship pass-and-play in the MVP instead of after it?
2. **Service worker tooling.** The plan uses **Workbox (`workbox-build` `injectManifest`) with our own SW source**:
   precache manifest from the Vite build, hand-written routing and pack logic. The alternative is a fully hand-written
   SW (no dependency, ~300 lines). OK with Workbox as a build-time dependency (~5 KB gz in the SW, nothing in the app
   bundle)?
3. **Default pack.** "Download for offline play" preselects **Core** (app shell, base cards, base models, boards,
   sfx, ~35 MB) and leaves **Voices** (~12 MB), **Music** (~4 MB) and each expansion unchecked. Or preselect
   everything (~60 MB) on desktop?
4. **Offline saves.** An offline game is saved after every action to IndexedDB so it survives the app being killed.
   Keep one autosave per mode (vs AI, pass-and-play) or a list of named saves (cap 10)?
5. **Offline AI styles.** All three styles offline, with Competitive given a 1.5 s budget on phones (it is slower in a
   worker on an iPhone). Or Casual and Tactical only on phones?
6. **Uploading offline games.** Should finished offline games (replays) be offered for upload to the server's replay
   store and analytics when back online (opt-in, per game), or stay local-only?
7. **Custom card packs offline.** Packs already opened online are cached and playable offline. Should the Workshop's
   own drafts (already in IndexedDB) be playable vs AI offline too? (Assumed yes, they already run in the sandbox.)
8. **Capacitor.** Do you want the private Capacitor build (TestFlight / sideloaded APK for friends) planned now as
   phase 8, or parked until the PWA has shipped and iOS eviction has been measured?
9. **Local Wi-Fi multiplayer.** Parked as "later" with two options (WebRTC with a QR handshake vs native mDNS). Is
   WebRTC-in-the-PWA acceptable as the direction, given it still needs a STUN-less same-LAN path?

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
