# Observability and analytics

## What exists today

| Signal | Where |
|---|---|
| Structured logs in the OpenTelemetry log data model (startup, warnings, unhandled errors, security events, client errors) | `server/src/telemetry.ts` |
| Health: `GET /api/health` → `{ok, version}`; Docker `HEALTHCHECK` uses it | `server.ts`, `Dockerfile` |
| Version: `GET /api/version` → server and served client versions; the client shows when a newer build is out | `server.ts`, `client/src/version.ts` |
| Client error reports: `POST /api/client-errors` (rate limited, scrubbed) | `client/src/errorReporting.tsx`, `server/src/clientErrors.ts` |
| Match records (config, seed, every action) and replays | `DATA_DIR/matches/*.json`, `/api/matches/:id/replay` |
| Performance and soak scripts (manual or CI): 3D camera smoothness, 3D perf, top-down timing, latency, soak | `packages/client/e2e/*.mjs`, `tools/latency.ts`, `tools/soak.ts`, `tools/ci-timings.mjs` |

There are no metrics, traces or analytics yet.

## Logs (OpenTelemetry)

The server logs through the OpenTelemetry Logs SDK (`@opentelemetry/api`, `sdk-logs`, `resources`,
`semantic-conventions`, `exporter-logs-otlp-http`). Use `log(severity, body, attributes, eventName?)` and
`securityEvent(name, attributes)` from `telemetry.ts`; don't call `console.*` in server code.

```mermaid
flowchart LR
  code[server code<br/>log / securityEvent] --> sdk[OTel LoggerProvider<br/>resource: service.name, service.version]
  sdk -- OTEL_EXPORTER_OTLP_ENDPOINT set --> otlp[BatchLogRecordProcessor<br/>OTLP/HTTP exporter] --> col[OTel Collector] --> backend[Loki, Elastic, vendor...]
  sdk -- not set --> console[JSON line per record on stdout<br/>docker logs]
```

Each record follows the [log data model](https://opentelemetry.io/docs/specs/otel/logs/data-model/):

```json
{"timestamp":"2026-11-29T17:00:00.000Z","observedTimestamp":"2026-11-29T17:00:00.000Z","severityText":"WARN","severityNumber":13,
 "body":"security: rate_limited","eventName":"wizwar.security.rate_limited",
 "attributes":{"client.address":"203.0.113.5","wizwar.limit":"match_creates","wizwar.guest.id":"g-1a2b3c4d"},
 "resource":{"service.name":"wizwar-server","service.version":"1.2.3"},"scope":{"name":"wizwar-server"}}
```

`trace_id`, `span_id` and `trace_flags` are added when a span is active (none today; they appear once tracing is
added). Attributes use semantic conventions where one exists (`client.address`, `url.path`, `error.type`,
`exception.type`, `exception.message`, `exception.stacktrace`, `service.*`, `server.port`, `file.path`) and the
`wizwar.` namespace otherwise (`wizwar.guest.id`, `wizwar.match.id`, `wizwar.message.type`, `wizwar.limit`,
`wizwar.reason`). Tokens are never logged.

### Pointing it at a collector

| Variable | Effect |
|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` (or `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`) | Export over OTLP/HTTP (e.g. `http://otel-collector:4318`) instead of stdout |
| `OTEL_EXPORTER_OTLP_HEADERS` | Auth headers for a hosted backend, e.g. `api-key=...` |
| `OTEL_SERVICE_NAME` | Overrides `service.name` (default `wizwar-server`); `service.version` is the build version |
| `OTEL_BLRP_*` | Batch processor tuning (standard SDK variables) |

`deploy/docker-compose.yml` has an optional collector: set `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318`
and run with `--profile otel`; `deploy/otel-collector.yaml` receives OTLP and prints to the collector's log (replace
the `debug` exporter with your backend's). Locally: `docker run -p 4318:4318 otel/opentelemetry-collector` and
`OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 npm start`. Records are flushed on SIGTERM/SIGINT.

### Security events

Event names are `wizwar.security.<name>` (severity WARN unless noted), wiz-war-269:

| Event | When | Main attributes |
|---|---|---|
| `auth_failed` (INFO for unknown/expired tokens) | unknown or expired token (a new guest is issued), message before `auth` | `client.address`, `wizwar.reason` (`token_unknown`, `token_expired`, `unauthenticated`) |
| `token_rotated` (INFO) | a token was replaced at sign-in | `wizwar.guest.id` |
| `rate_limited` | `connections_per_ip`, `new_guests`, `messages` (first drop), `match_creates`, `ai_matches`, `client_errors` | `client.address`, `wizwar.limit`, `wizwar.guest.id` |
| `connection_closed` | the server closed a socket (kick), e.g. after too many dropped messages | `client.address`, `wizwar.reason` |
| `input_rejected` | bad JSON or message shape, `ValidationError` (actions, look, language), malformed or oversized client error report | `wizwar.reason`, `wizwar.message.type` |
| `origin_rejected` | WebSocket or client error report from a foreign origin | `client.address`, `url.path` |

### Client errors

`client/src/errorReporting.tsx` (installed in `main.tsx`) reports `window` errors, unhandled rejections and render
errors caught by a top-level React error boundary (which shows a localized reload prompt). At most 5 distinct reports
per page load. The server (`clientErrors.ts`) accepts known fields only, scrubs UUIDs, guest ids, e-mail addresses
and query strings, and logs `wizwar.client.error` (ERROR) with `exception.type`, `exception.message`,
`exception.stacktrace`, `url.path`, `wizwar.client.error.kind`, `wizwar.client.version` and
`wizwar.client.component_stack`. No names, tokens, IPs or user agents are recorded for client errors.

### Metrics and analytics later

- **Metrics** (`wiz-war-ydz`): add `@opentelemetry/sdk-metrics` and `exporter-metrics-otlp-http` beside the logger
  provider in `telemetry.ts` (same resource), with a `PeriodicExportingMetricReader`; the same collector then sends
  them to Prometheus (or a `/metrics` endpoint via the Prometheus exporter). Use semantic-convention names where they
  exist, e.g. `nodejs.eventloop.delay.*`, `process.memory.usage`, plus `wizwar.*` instruments (open sockets, matches
  by status, action latency histogram, AI decision time by style).
- **Analytics** (`wiz-war-zkq`): stays an offline job over stored match records. If live gameplay events are wanted,
  emit them as OTel events (`eventName: wizwar.game.*`, aggregates-friendly attributes, no guest ids) through the same
  logger, and route them to a separate pipeline in the collector.
- **Traces**: adding `@opentelemetry/sdk-trace-node` and spans around message handling fills in `trace_id`/`span_id`
  on log records automatically (they are read from the active context).

## Proposal

```mermaid
flowchart LR
  server[Node server] -- OTel logs: OTLP or JSON lines --> collector[OTel Collector]
  server -- OTLP metrics --> collector --> prom[Prometheus] --> graf[Grafana<br/>dashboards, alerts]
  client[Browser] -- POST /api/client-errors<br/>rate limited --> server
  store[(match records)] -- offline job --> stats[gameplay stats<br/>aggregates only]
```

1. **Structured logs** (`wiz-war-5uj`, done — see [Logs](#logs-opentelemetry); match lifecycle events are still to add): one JSON line per event with `level`, `event`, `matchId`, `guestId`
   (never tokens), duration. Events: connect/disconnect, auth (new vs returning), match create/start/finish,
   rule errors (rate only), rate-limit closes, AI takeovers, timeouts.
2. **Metrics** (`wiz-war-ydz`): open WebSockets, matches by status, guests online, actions/s, action handling
   latency (`apply` incl. `viewFor` + `listActions` per recipient), AI decision time per style, timeouts, AI
   takeovers, reconnects, errors by type, event-loop lag, heap.
3. **Client error reporting** (`wiz-war-lmu`, done except WebGL context loss and frame-rate samples): `window.onerror` / unhandled rejections and WebGL context loss,
   with version, view mode and browser; no names or tokens. Opt-in frame-rate samples from the 3D board.
4. **Gameplay analytics** (`wiz-war-zkq`): computed offline from finished match records (already stored), so no
   new tracking: card usage, win rate per school and AI style, game length, concessions. Aggregates only, kept
   within `RETENTION_DAYS`; any client-side telemetry is opt-in with a clear setting.
5. **Dashboards and alerts** on the VM: health check failing, error rate, event-loop lag, AI decision time p95,
   disk usage of `/data`.
