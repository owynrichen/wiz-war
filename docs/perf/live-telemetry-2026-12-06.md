# Live telemetry findings, first day of production (wiz-war-s4v.21.4)

Written 2026-12-06 from the observability Prometheus (30 d), Tempo (72 h) and the cluster Prometheus, about a day
after cutover (images `0.1.0+496.4783122` and `0.1.0+501.3c33c4e`).

**How much data there is: very little.** One finished match (a human beat one `tactical` AI), two or three browser
sessions on one client version, about 17,800 measured frames, one sample each of LCP and INP per version, 83 AI
decisions and about 120 game actions. Treat every number below as one person's session, not a distribution: they
point at what to measure better and at two clear configuration problems, not at statistically sound percentiles.
Gameplay analytics in Grafana start with the next image (the `wizwar.analytics.*` counters, wiz-war-s4v.21.7).

## Findings

| # | Area | What the data shows | Bead |
|---|---|---|---|
| 1 | Asset caching | Cloudflare appends `no-store` to every response (`/static/*.js` arrives as `public, max-age=31536000, immutable, no-store`, `cf-cache-status: MISS`); the pod and Traefik send the right headers. Every visit re-downloads every model through the tunnel: client `GET *.glb` spans take 1.0–1.9 s each (`form-slime.glb` 1.7 s), essential models 0.6 s. Biggest win for load time, and it's a dashboard setting. | wiz-war-on7 (Owyn) |
| 2 | Telemetry gaps | Browser metrics carry only `service_version` and `wizwar_quality_tier`: no device class, browser or phase, so "slowest devices" and "long frames by phase" can't be answered. | wiz-war-nyu |
| 3 | Telemetry gaps | `wizwar.client.models.duration` is declared but never recorded (the model-load panel is empty); the `wizwar.models.essential` span exists. | wiz-war-5xd |
| 4 | Responsiveness | One INP of **28.7 s** (poor) on `+496`; the `+501` session had 56 ms. Almost certainly a long main-thread block; there is no attribution to say which. | wiz-war-4be |
| 5 | Responsiveness | Click → board updated (`wizwar.client.action.duration`): mean 0.31 s for a move, 0.79 s `endMoveCast`, 1.24 s `useItem`, p95 1.1 s. The server applies, persists and broadcasts in 2 ms on average (p99 10 ms) and the connect round trip is ~0.15 s, so most of it is in the browser. | wiz-war-35n |
| 6 | Frame pacing | Low tier: mean 21 ms (~46 fps), 33% of frames ≤ 16.7 ms, 2.8% over 50 ms. High tier: mean 24.6 ms, 7.3% over 50 ms. The session dropped to low quality on its own (`decline`) and lost its WebGL context once. | wiz-war-gg6 |
| 7 | Tracing cost | ~455 of ~1000 traces in Tempo are kubelet `GET /api/health` probes and 133 are `/metrics` scrapes; real traffic is the minority. | wiz-war-h9e |
| 8 | Reliability | One session had 3 failed reconnect attempts before a success, one abnormal WebSocket close and one `unhandledrejection` error report. Too few to act on; the new Loki logs (wiz-war-s4v.21.3) will show the records next time. | (watch) |

## What is healthy

- **Server:** event-loop delay p99 ≤ 21 ms (max 104 ms in a 15 s window) all week; RSS ≤ 184 MB; every HTTP route
  p95 under 5 ms; no 5xx; `up` never dropped.
- **AI:** 83 `tactical` decisions, mean 9 ms, p95 35 ms, none over 50 ms, against a 250 ms budget and the 2.5 s SLO;
  the one-worker pool was never saturated.
- **Page load:** LCP 1.4–1.6 s (good), load 0.5–0.8 s, connect 0.14–0.18 s.

## Capacity (local load test)

`tools/load-test.ts` against an in-process server with one AI worker (like production) on a MacBook; production's
2-CPU pod on a homelab node will be slower, so treat these as an upper bound. Each player has 3 `tactical` AI
opponents and acts every 1.5 s. See [deploy-selfhosted.md](../architecture/deploy-selfhosted.md#load-test-results-2026-12-06).

| Players (AI seats) | Actions in 3 min | Errors | Round trip p50 / p95 / max | Wait for the other seats p50 / p95 |
|---|---|---|---|---|
| 4 (12) | 142 | 0 | 5 / 11 / 62 ms | 3.2 / 17.0 s |
| 8 (24) | 252 | 0 | 6 / 20 / 70 ms | 7.6 / 18.7 s |
| 16 (48) | 447 | 0 | 6 / 24 / 82 ms | 9.7 / 21.6 s |

The server's own work stays fast (round trip p95 under 25 ms at 16 players); what grows is the wait for AI turns,
because one worker thread serialises every AI decision (each AI turn is several actions, each with the 600 ms
pacing delay). Doubling from 4 to 8 players more than doubles the median wait, so with `AI_WORKERS=1` about 4–8
concurrent AI matches feel responsive; beyond that, raise `AI_WORKERS` (the pod has 2 CPUs).

## Next

Fix #1 (Cloudflare) first: it is a setting, and it affects every visit. Then #2 and #3, so the next report can rank
devices and phases; `tools/perf-report.ts` (wiz-war-3ot) makes this report weekly. Production load test: only with
Owyn's go-ahead (plan in the hand-off).

## Follow-up: click-to-board latency (wiz-war-35n)

`packages/client/e2e/action-latency.mjs` (suite `actionLatency`) plays actions at 4x CPU throttle with a simulated
round trip and splits each one into input → sent, sent → reply, reply → painted. Locally (390x844, 80 ms RTT) a move
is p50 ~130-240 ms end to end in 2D and 3D: the round trip plus two to four frames; the input handler is 10-40 ms and
the message handler ~1 ms. Runs on a shared machine vary by ±50%, so before/after medians were within noise. What
the trace did show: 2D top-down model renders (`topDown.ts`) ran as 50-200 ms main-thread tasks back to back, in
the window where an action's reply and repaint land, and every state broadcast's unchanged match summary
re-rendered the game first. Renders now wait for idle time and 0.8 s of quiet after input, and an unchanged summary
is skipped. The live metric gained its two halves, `wizwar.client.action.reply` and `wizwar.client.action.render`,
so the next telemetry pass shows whether phones spend the time on the tunnel or in the browser.
