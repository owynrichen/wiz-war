# Live telemetry, 2026-12-12 (wiz-war-ofx, wiz-war-d4z)

Written 2026-12-12 from `npm run perf:report -- --days 7`, direct Prometheus queries over 12 days split by
`service_version` and `wizwar_device_class`, and a week of `wizwar-client` / `wizwar-server` logs from Loki. Production
is on `0.1.0+719.b53c8ed`, but it went out today: almost all client samples are from `+544` to `+683`. Traffic is still
a handful of players, so read every number as a few sessions.

## What players are experiencing

- **Frames are fine.** In-game frame time p95: phones 22-33 ms (`+527`, `+544`, `+589`; 34 k, 6 k and 270 frames),
  desktop 45 ms on `+665` and 33 ms on `+683` (27 k frames). Long frames (> 50 ms) are 0.6 % on phones and about 2 %
  on desktop. One staging phone on `+679` read 226 ms p95, but over only 154 frames (a start-up).
- **Loads are fast.** Load p75 is 190-440 ms on desktop and older phone builds, 0.9-1.7 s on phones on `+674` to
  `+679` (staging, a few loads each). LCP p75 is 0.9-1.9 s. Essential models p95 about 240 ms on both classes.
- **Click to board** p95 is 300-470 ms for most actions and 750 ms for `cast` (the cast flow's prompts and effects).
  Server side, action p99 is 12 ms and the `action` message p99 38 ms; AI decisions p95 24-89 ms by style.
- **Errors are rare.** 3 client error reports in the week; the only one in production was a stale tab after a deploy
  (`Failed to fetch dynamically imported module .../engine-*.js` on `+665`, wiz-war-ew3u).
- **Problem reports:** 4 in the week (GitHub #47-#50, all phone, all on 2026-12-06/07, all closed since: a small
  report text box, the wizards menu cut off on iPhone, the screenshot toggle closing the dialog, animation speed too
  fast on iPhone). None since.
- **A missing string** showed in every build since at least `+622`: `colour.orange` (the orange portal pair's tooltip
  and the 3D camera label). Fixed here, with the other portal colours (`teal`, `pink`, `white`).
- **Stale tabs.** Tabs left open across a deploy log `Client and server versions differ` and `Reconnecting keeps
  failing` (an old `+683` tab today); see wiz-war-ew3u.

## The WebGL-loss and reconnect counts were wrong (fixed)

`perf:report` showed **936 WebGL context losses and 3,462 successful reconnects** in the week, almost all on `+665`
desktop, with only 3 matching log lines. The raw series showed why: `wizwar_client_reconnects_total{service_version=
"+665"}` moved 1, 2, 3, 4, 2, 6, 3, 8, 4, 9, 5, 12, 6 hour by hour. Browser metrics are exported cumulatively, and
every page load had the same resource (`service.name`, `service.version`), so every open tab on a version wrote one
Prometheus series. Each tab's lower count read as a counter reset, and `increase()` added the whole value back each
time. Every client counter and histogram is overcounted whenever two tabs of one version are open at once; one
player's long-open tabs on `+665` made it look like a reconnect storm.

**Fix:** the browser resource now carries a random per-page `service.instance.id` (16 hex characters, kept by the
relay's scrubber, not stored). Prometheus turns it into `instance`, so each page is its own series and the existing
`sum by (...)` queries add them correctly. Data before this lands still has the problem: treat client counts before
it as upper bounds (single-tab sessions, like the phone action samples below, are unaffected).

## Phone `action.reply` and `action.render` since `permessage-deflate` (wiz-war-ofx)

Phones haven't played in production since `+563`, the first image with `permessage-deflate` (j2g). Same metric,
12 days, p50 / p95 in ms:

| | actions | reply p50 | reply p95 | render p50 | render p95 |
|---|---|---|---|---|---|
| phone `+544` (before deflate) | 8 | 151 | 196 | 25 | 32 |
| phone `+563` (deflate) | 86 | 192 | 289 | 27 | 61 |
| desktop `+683` | 41 | 154 | 232 | 46 | 159 |

- **Deflate didn't show up as a faster reply on phones.** The `+563` session was slower, not faster, but the sessions
  are different networks and the `+544` sample is 8 actions, so this says the reply is dominated by the phone's
  round trip, not by bytes. Phone reply p95 is about 290 ms for every action type (`move` 51 samples, `draw` 14,
  `endMoveCast` 12, `cast` 8).
- **Render stays small on phones** (two frames) except `cast`: p95 420 ms, the spell's effect starting in the same
  frame as the board update.
- **`state` messages grew**: p95 is now 64 KB before deflate (24 KB for 2 players on 2026-12-07), with the
  expansions' cards and objects in the view. Deflate keeps the wire size down, but the JSON still has to be built,
  inflated and parsed on every action (wiz-war-i3m6; since landed in #228 as state patches, p50 27 KB to 0.4 KB).
- **Next read:** once phones play `+719` or later (wiz-war-bms1).

## Slow interactions (wiz-war-d4z)

Four `wizwar.client.inp.slow` logs in production this week, and one from `+544`:

| version | INP | target | where the time went | verdict |
|---|---|---|---|---|
| `+683` | 41.2 s | the 3D canvas | input delay 39.7 s; one long frame, `FrameRequestCallback` in `Board3D` 43 s; `page_hidden=true` | backgrounded tab: the paused frame resumed and was measured. Not jank |
| `+665` | 5.0 s | a selected hand card (3D) | input delay 4.6 s; a 9.4 s `Board3D` animation frame already running when the card was tapped | real: a multi-second 3D frame (wiz-war-tk7o) |
| `+665` | 688 ms | a selected hand card (3D) | input delay 566 ms; a 616 ms `Board3D` frame | the same (wiz-war-tk7o) |
| `+683` | 280 ms | (removed from the page) | processing 120 ms, `DIV#root.onclick` 118 ms in the main bundle | a React click handler re-rendering a lot (wiz-war-tk7o) |
| `+544` | 1.3 s | (removed) | processing 1.3 s, no long frames reported | older build, before the attribution had scripts |

- **Hidden tabs** made `+683`'s INP p75 read 2 s from that one sample. `page_hidden` was also sticky (true for the
  rest of the page's life after any tab switch), so it couldn't separate the two. **Fixed:** the client now records
  when the page was hidden, sets `page_hidden` only when a hidden period overlaps the interaction or the long frame
  before it, and keeps those samples out of the `wizwar.client.inp` histogram (still logged).
- **Long `Board3D` frames while a card is selected in 3D** are the real one. Both `+665` samples are a hand card
  tapped while the 3D board was mid-frame, and the frame (0.6 and 9.4 s) is the 3D render loop itself, not the
  click. Shader warm-up and texture uploads (wiz-war-av3, wiz-war-y38) were already in `+665`, so this is something
  built on demand when a card is selected (target highlights, a card's effect preview or a model arriving). It needs
  a local repro with a profile of what's compiled or uploaded (wiz-war-tk7o).

## Changes

- `packages/client/src/telemetrySdk.ts`: `service.instance.id` on the browser resource; hidden-tab INP kept out of
  the histogram, `page_hidden` per interaction (`hiddenPeriods` in `telemetryCore.ts`).
- `data/locales/en.ui.json`: `colour.orange`, `colour.teal`, `colour.pink`, `colour.white`.
- [observability.md](../architecture/observability.md) updated.
