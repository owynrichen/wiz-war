# Observability and analytics

## What exists today

| Signal | Where |
|---|---|
| Startup line with version, port, data dir, restored matches | `server/src/main.ts` |
| Warnings: WebSocket errors per IP, unreadable match files, matches that fail to restore | `server.ts`, `store.ts`, `match.ts` (`console.warn`) |
| Unhandled errors while handling a message (logged with the message type; the client gets a generic error) | `server.ts` (`console.error`) |
| Health: `GET /api/health` → `{ok, version}`; Docker `HEALTHCHECK` uses it | `server.ts`, `Dockerfile` |
| Version: `GET /api/version` → server and served client versions; the client shows when a newer build is out | `server.ts`, `client/src/version.ts` |
| Match records (config, seed, every action) and replays | `DATA_DIR/matches/*.json`, `/api/matches/:id/replay` |
| Performance and soak scripts (manual or CI): 3D camera smoothness, 3D perf, top-down timing, latency, soak | `packages/client/e2e/*.mjs`, `tools/latency.ts`, `tools/soak.ts`, `tools/ci-timings.mjs` |

Logs go to stdout/stderr (`docker logs`). There are no metrics, traces, client error reports or analytics.

## Proposal

```mermaid
flowchart LR
  server[Node server] -- JSON logs --> stdout --> collector[log shipper<br/>e.g. Vector/Loki]
  server -- /api/metrics --> prom[Prometheus] --> graf[Grafana<br/>dashboards, alerts]
  client[Browser] -- POST /api/client-errors<br/>rate limited --> server
  store[(match records)] -- offline job --> stats[gameplay stats<br/>aggregates only]
```

1. **Structured logs** (`wiz-war-5uj`): one JSON line per event with `level`, `event`, `matchId`, `guestId`
   (never tokens), duration. Events: connect/disconnect, auth (new vs returning), match create/start/finish,
   rule errors (rate only), rate-limit closes, AI takeovers, timeouts.
2. **Metrics** (`wiz-war-ydz`): open WebSockets, matches by status, guests online, actions/s, action handling
   latency (`apply` incl. `viewFor` + `listActions` per recipient), AI decision time per style, timeouts, AI
   takeovers, reconnects, errors by type, event-loop lag, heap.
3. **Client error reporting** (`wiz-war-lmu`): `window.onerror` / unhandled rejections and WebGL context loss,
   with version, view mode and browser; no names or tokens. Opt-in frame-rate samples from the 3D board.
4. **Gameplay analytics** (`wiz-war-zkq`): computed offline from finished match records (already stored), so no
   new tracking: card usage, win rate per school and AI style, game length, concessions. Aggregates only, kept
   within `RETENTION_DAYS`; any client-side telemetry is opt-in with a clear setting.
5. **Dashboards and alerts** on the VM: health check failing, error rate, event-loop lag, AI decision time p95,
   disk usage of `/data`.
