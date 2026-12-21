# Offline and PWA adversity harness

Last reviewed: 2026-12-20

Spec 021 WS5 (`wiz-war-nhll.5`). `tools/offline-adversity.mjs` (`npm run adversity:offline`) and the `offline-adversity`
workflow test the service worker, the in-browser host ([offline.md](offline.md)) and the online game under bad
conditions. Results: [docs/perf/adversarial-offline-2026-12-20.md](../perf/adversarial-offline-2026-12-20.md).

It starts its own server on a random localhost port (`packages/server/src/main.ts` with `CLIENT_DIR`, the built client
directory; `PERSIST=0`), and has no `--url`, so it can never touch prod or staging. For the deploy case it also builds
"build B" from `packages/client/dist`: a copy where every hashed `/static/*` file is renamed, the version string and the
service worker's `index.html` revision changed, so the old service worker, old tab and old chunks meet a really
different build; the server is restarted on the same port with each build, as a deploy would.

## Cases

| Case | What it does | Checks |
| --- | --- | --- |
| `flap` | offline vs AI: 10 network flaps of 0.3-2.8 s while taking turns, casting and (15 %) reloading | a board always comes back, a turn or prompt returns, one autosave, no error |
| `flapOnline` | a server match, 8 flaps | the socket reconnects and the match takes a turn |
| `deploy` | server swapped to build B under an offline match, an online menu tab and an old service worker | the stale menu tab is told; a reload is build B's shell (no mixing); the offline match resumes; offline start works after the new worker takes over; no update loop |
| `quota` | Cache Storage refuses writes (`QuotaExceededError`), then a core pack download | "not enough space" message, no partial pack cache or record |
| `oldSaves` | the autosave rewritten as an older rules version, a pre-versions record, a newer build's, a broken one and junk | older resumes; newer is left alone; broken becomes an outdated replay; junk doesn't stop the menu |
| `twoTabs` | two tabs on the offline host, then one online and one offline | no crash, a match resumes; the second tab forking the first's match is reported as `known:` (`wiz-war-nhll.5.4`) |
| `lifecycle` | background (hidden, `pagehide`, network lost), foreground (`pageshow` persisted), back/forward, offline and online | a turn is playable again, nothing crashes |

Any console `error` or page error that isn't a network failure is a finding. A problem starting `known:` is reported
but doesn't fail the run (an open bead owns it). Run n of a case uses `--seed` + n.

IndexedDB commits that abort (a full disk) and the host worker's save path can't be patched from a page, so they are
unit tests: `packages/client/test/offlineAdversity.test.ts` (fake-indexeddb; it also resumes the stored fixtures of
`packages/server/test/fixtures/stored` through the in-browser store).

## Running it

- Locally, short: `npm run build && npm run adversity:offline -- --cases flap --runs 1` (Chromium; `--browser webkit`
  needs an unlocked Mac). A run takes 15-90 s: use the workflow for repetitions.
- CI: `workflow_dispatch` on `offline-adversity` (inputs `runs` (default 20), `seed`, `cases`, `browsers`). One job per
  case and browser; each writes a step summary table and an `offline-adversity-*` artifact (results JSON, screenshots
  of stuck screens).

## Only checkable on a real iPhone

Real bfcache restores (Safari keeps pages with a MessagePort and a closed socket), the home-screen app's separate
storage and its eviction after seven days, iOS quota values and `QuotaExceededError` on Cache Storage and IndexedDB,
background suspension of the host worker with a match running, and two tabs (home-screen app plus Safari) sharing one
origin's storage.
