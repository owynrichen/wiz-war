# Tasks: Offline play

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Epic**: `wiz-war-fzgo`. Each phase is a child bead;
keep task ids and beads in sync. Sizes: S ≤ 1 d, M 1-2 d, L 3+ d. **MVP = phases 1-7** (approved 2026-12-12: vs AI and
pass-and-play offline on desktop and phone as an installable PWA), about **29 days**.

## Phase 1: `MatchHost` extraction (`wiz-war-fzgo.2`, ~6 d) — MVP

- [x] **OF-1.1** Inject `Clock`, `AiRunner` and `HostObserver` into `MatchManager`; no behaviour change. (M, 1 d)
- [x] **OF-1.2** New workspace `packages/host` (no `node:` imports, lint rule); move types, settings validation,
  `matchConfig`, spellbook draft, catch-up building. (M, 1.5 d)
- [x] **OF-1.3** Move the match lifecycle class into `MatchHost`; `MatchManager` becomes the server adapter (guests,
  auth, caps, analytics). (L, 2 d)
- [x] **OF-1.4** Parity suite: golden games and restore fixtures through the server adapter and a fake-clock host;
  protocol golden unchanged. (M, 1.5 d)

## Phase 2: in-browser host and transport (`wiz-war-fzgo.3`, ~4 d) — MVP

- [x] **OF-2.1** `Transport` interface in `net.ts`; `WsTransport` from today's code; e2e unchanged. (M, 1 d)
- [x] **OF-2.2** `offline/host.worker.ts` + `LocalTransport` over `MessageChannel`; AI inline in the host worker
  (changed from a second worker: nested workers are unreliable in older Safari). (M, 1.5 d)
- [x] **OF-2.3** Parity suite also through the real worker (vitest web-worker + one Playwright run); bundle budget
  entry for the host chunk. (M, 1.5 d)

## Phase 3: PWA shell (`wiz-war-fzgo.4`, ~4 d) — MVP

- [x] **OF-3.1** `sw.ts` with Workbox `injectManifest`; precache shell; routes per plan D3; `sw.js` `no-cache`.
  (M, 1.5 d)
- [x] **OF-3.2** CSP `worker-src`/`manifest-src`; security headers test; threat-model update. (S, 0.5 d)
- [x] **OF-3.3** Update flow ("New version ready – Reload" on menus only) and version gate interplay. (S, 1 d)
- [x] **OF-3.4** Install prompt (`beforeinstallprompt`), iOS "Add to Home Screen" hint, manifest additions. (S, 1 d)

## Phase 4: packs and offline vs AI (`wiz-war-fzgo.5`, ~6 d) — MVP

- [x] **OF-4.1** `GET /api/offline/packs` (`server/src/offlinePacks.ts`: URLs, bytes, release) from `assets/` and
  the art manifest (a server route: the image has the full `assets/`, the client build doesn't). (M, 1 d)
- [x] **OF-4.2** `wizwar-offline` IndexedDB (saves, replays, packs, settings, outbox) with migrations. (S, 1 d)
- [x] **OF-4.3** "Download for offline play" screen: packs, sizes, estimate, persist(), progress, cancel, quota
  rollback, update-available. (M, 2 d)
- [x] **OF-4.4** Offline menu (Play offline / Play online), vs AI setup, autosave/resume, local replays. Expansions
  stay playable offline (their code is in the shell); their art shows placeholders until their pack is downloaded.
  (M, 1.5 d)
- [x] **OF-4.5** Airplane-mode e2e (Chromium + WebKit, `context.setOffline(true)`): install SW, download Core, go
  offline, play vs AI, reload mid-turn, finish, watch replay. (S, 0.5 d)

- [x] **OF-4.6** Workshop drafts against the AI offline (decision 7): Try it already runs offline from the shell;
  a draft as a match's custom pack in an offline match vs AI (the host's `packs` from the drafts store). (S, 1 d)

## Phase 5: pass-and-play (`wiz-war-fzgo.6`, ~4 d) — MVP

- [x] **OF-5.1** One connection (guest) per player on the device, no host change; seat names; clocks off. (M, 1 d)
- [x] **OF-5.2** Hand-off screen for turns and cross-seat prompts; public view while shown. (M, 1.5 d)
- [x] **OF-5.3** Accessibility (focus, live region, reduced motion, keyboard), RTL and pseudo soak. (S, 1 d)
- [x] **OF-5.4** e2e `hotseat`: 2 players, three hand-offs, each covering the screen with focus, Esc can't skip.
  (S, 0.5 d)

## Phase 6: mobile hardening (`wiz-war-fzgo.7`, ~3 d) — MVP

- [x] **OF-6.1** Missing-pack detection at start (iOS eviction), re-download offer. (S, 0.5 d)
- [x] **OF-6.2** Low-memory defaults: the existing weak-device 2D suggestion and texture tiers apply offline; the AI
  runs in the host worker (one thread). The real-iPhone memory check is a follow-up bead. (M, 1.5 d)
- [x] **OF-6.3** iOS Simulator smoke (czh.23) with the network off: `OFFLINE=1`, `tools/ios-sim-net.sh`, a second
  step in `ios-sim.yml`. (Add to Home Screen itself can't be automated in the simulator.) (S, 1 d)

## Phase 7: online-only UI and queues (`wiz-war-fzgo.8`, ~2 d) — MVP

- [x] **OF-7.1** Offline status chip; online-only features disabled with reasons. (S, 1 d)
- [x] **OF-7.2** Report and telemetry outbox, flush on `online`, size cap and TTL. (S, 1 d)
- [x] **OF-7.3** Opt-in upload of finished offline games when back online (decision 6): "Share this result" on the
  end screen, through the outbox to `POST /api/offline/results`, replayed and added to the statistics only. (S, 1 d)

## Phase 8: later (`wiz-war-fzgo.9`)

- [ ] **OF-8.1** Private Capacitor build (TestFlight / APK), no store listing. (L, 3 d) Open: `wiz-war-fzgo.9` (after `wiz-war-fzgo.12`, the iOS eviction measurement).
- [ ] **OF-8.2** Local Wi-Fi multiplayer spike: WebRTC data channel with QR offer/answer vs native mDNS. (M, 2 d) Open: `wiz-war-fzgo.9`.

## Done for every phase

`npm run format`, typecheck, lint, `npm test`, `npm run build` + `node tools/check-bundle.mjs`, `npm run soak:i18n`
for UI phases, `docs/architecture/offline.md` updated with the `Last reviewed:` date.
