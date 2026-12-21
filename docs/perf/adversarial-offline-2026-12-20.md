# Adversarial offline and PWA, 2026-12-20

Spec 021 WS5 (`wiz-war-nhll.5`). Harness: [offline-adversity.md](../architecture/offline-adversity.md)
(`tools/offline-adversity.mjs`, workflow `offline-adversity.yml`, unit tests in
`packages/client/test/offlineAdversity.test.ts`).

## What was run

Reading the offline code first (service worker, `db.ts`, `packs.ts`, the host worker's store, outbox), then unit tests
against fake-indexeddb and the real `MatchHost`, then the browser harness: 1 local Chromium run per case while writing
it, and the CI budget below.

| Run | Config | Result |
| --- | --- | --- |
| local | 1 run of every case, Chromium | all clean after the fixes below (the harness's own bugs fixed on the way) |
| 50746042854 | all 7 cases, 20 runs each, Chromium and WebKit (Linux) | Chromium 140/140 clean; WebKit clean except `flap` (0/20: `respondWith` console errors, 5.7) and `flapOnline` (0/20: the false update dialog, 5.6); `twoTabs` reported the open fork finding (5.4) in every run |
| 50756525162 | the same, on the fixes for 5.6 and 5.7 | see Budget below: three runs failed, all harness gaps |
| 50765786890 | `flap`, `flapOnline`, `lifecycle`, 20 runs each, Chromium and WebKit, after the harness fixes | 120/120 clean |

## Findings

| Bead | Sev | Class | Finding | State |
| --- | --- | --- | --- | --- |
| `wiz-war-nhll.5.1` | P1 | Resource, lost saves | `dbPut`/`dbDelete` resolved when the request succeeded; a full disk aborts the transaction later, so the host worker's autosave vanished silently | fixed (waits for commit; failures logged), unit test; a visible "not saved" notice is still open as a P3 |
| `wiz-war-nhll.5.2` | P1 | Lost state | an older build's host worker (a stale tab) replayed a newer build's save, turned it into an "outdated" replay and deleted it | fixed, unit test |
| `wiz-war-nhll.5.3` | P2 | Resource | a failed or cancelled pack update dropped the record of the older complete release (orphaning its cache), and a failed record write left an empty cache | fixed, unit tests |
| `wiz-war-nhll.5.4` | P2 | Desync | two tabs on the offline host each run their own copy of one match | open: needs a Web Locks single-host rule and a screen for the second tab (new localized text) |
| `wiz-war-nhll.5.5` | P3 | UX | `settings.offline.pack.classic-grimoire` had no text | fixed |
| `wiz-war-nhll.5.6` | P1 | Stuck/UX | a lazy chunk failing because the network is down marked the build stale, and the blocking "Wiz-War was updated" dialog covered a match during a flap (WebKit 20/20 in CI) | fixed: a chunk failure is a deploy only if the server says the file is gone; unit tests |
| `wiz-war-nhll.5.7` | P3 | Noise | offline, the chunk cache route rejected `respondWith`, which WebKit logs as a console error per chunk | fixed (answers a network error) |
| `wiz-war-nhll.5.9` | P2 | Integrity | a shared offline result counted every time it was posted (an outbox resend after a lost answer double-counted; one address could post one record 30 times a minute) | fixed: a game counts once (in-memory hash of seed and actions), unit test |
| `wiz-war-nhll.5.8` | P2 | UX | without the Core pack, the 2D board can't render modelled pieces offline: `topDown`, `three.module`, `modelPrep` and `RoomEnvironment` are lazy chunks outside the precache (pieces already rendered are kept in IndexedDB) | open: owner decision (precache them, or ask for the Core download first) |

## What held up

- GH #315/#324: starting offline with expansions on, with the network cut, stays covered by `offline` e2e; the old-save
  tests resume every stored fixture (rules 1 and 3, Malefic Curses, Bestial Forces, a custom pack, a v1 record) through
  the in-browser store and host, with expansion code loaded.
- Precache trim and `wizwar-chunks` (#362/#363): a reload after a deploy is the new build's shell (no old-shell/new-chunk
  mixing); a missing `/static` file is a 404 (`no-store`), never cached as the app shell.
- Stale-tab update loop (`up9h`): a tab on the newest build never asks to update again; a stale menu tab is told within
  40 s of coming back into view.
- Flapping network, 10 flaps during turns and casts, offline host and server match: boards come back, turns and prompts
  return, one autosave, no console errors beyond network failures.
- Old, newer, broken and junk saves never crash the menu; a broken save becomes an outdated replay.

## Needs a real iPhone (for Owyn)

Real bfcache restores with the host worker and a closed socket, the home-screen app's storage and its eviction,
quota values and `QuotaExceededError` on Cache Storage and IndexedDB, suspension of the host worker mid-match, and Safari
tab plus home-screen app sharing storage (the two-tab finding). The harness only simulates `pagehide`/`pageshow`.

## Budget

20 runs per case in Chromium and WebKit through the `offline-adversity` workflow (7 cases x 2 browsers x 20 = 280
runs). The first run found the two WebKit problems above. The re-run on those fixes (run 50756525162) was Chromium 140/140
clean except `lifecycle` 19/20 and WebKit clean except `flapOnline` 18/20; all three failures were the harness (a match that
ended in a loss, and a board question it didn't answer: fixed in the harness). The offline-result upload was checked at the
server (replay, size and rate limits already covered by M1's tests; duplicates found and fixed, 5.9).
