# Observability and analytics

Last reviewed: 2026-12-21

## What exists today

| Signal | Where |
|---|---|
| Structured logs in the OpenTelemetry log data model (startup, warnings, unhandled errors, security events, match and connection lifecycle events, client errors) | `server/src/telemetry.ts` |
| Health: `GET /api/health` → `{ok, version}`; Docker `HEALTHCHECK` uses it. `?deep=1` with the metrics token: data dir, OTel collector and GitHub reachability as booleans and statuses ([smoke test](change-safety.md#post-deploy-smoke-test)) | `server.ts`, `Dockerfile` |
| Version: `GET /api/version` → server and served client versions; the client shows when a newer build is out | `server.ts`, `client/src/version.ts` |
| Client error reports: `POST /api/client-errors` (rate limited, scrubbed) | `client/src/errorReporting.tsx`, `server/src/clientErrors.ts` |
| Traces: spans for WebSocket messages, match actions, engine apply, AI decisions, timers, store reads/writes, HTTP requests; W3C trace context from the message envelope | `server/src/telemetry.ts`, `server.ts`, `match.ts` |
| Metrics: sockets, guests, matches, actions, latencies, AI time, errors, reconnects, rate limits, client reports, runtime; OTLP and optional Prometheus `/metrics` | `server/src/metrics.ts` |
| Client telemetry relay: `POST /api/telemetry/v1/{traces,metrics,logs}` (OTLP/JSON, scrubbed, forwarded to the collector) | `server/src/telemetryRelay.ts` |
| Browser telemetry: spans (page load, fetches, models, connect/reconnect, click → board updated), metrics (load time, web vitals, frame time/FPS, WebGL context losses, reconnects, action latency) and warn logs, through the relay | `client/src/telemetry.ts`, `telemetryCore.ts`, `telemetrySdk.ts`, `FrameStats.tsx` |
| Collector stack (`--profile otel`): OTel Collector → Tempo + Prometheus → Grafana with a starter dashboard | `deploy/docker-compose.yml`, `deploy/otel-collector.yaml`, `deploy/observability/` |
| The same stack on k3s (Prometheus scrapes `/metrics` with the token; 72 h traces, 30 d metrics) | `deploy/k8s/observability/` ([deploy-selfhosted.md](deploy-selfhosted.md#observability-in-the-cluster)) |
| Match records (config, seed, every action) and replays | `DATA_DIR/matches/*.json`, `/api/matches/:id/replay` |
| Performance and soak scripts (manual or CI): 3D camera smoothness, 3D perf, top-down timing, latency, soak | `packages/client/e2e/*.mjs`, `tools/latency.ts`, `tools/soak.ts`, `tools/ci-timings.mjs` |

| Gameplay analytics: match aggregates from stored records, client UX events, retention, `npm run analytics:report`, `GET /api/analytics` | `server/src/analytics.ts`, `client/src/telemetry.ts` (`uxEvent`) — see [Gameplay analytics](#gameplay-analytics) |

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

`trace_id`, `span_id` and `trace_flags` are added when a **sampled** span is active, i.e. for every record written
while a WebSocket message, HTTP request or timer is handled in a trace that is exported (see [Traces](#traces)). A
record inside an unsampled trace gets no trace ids, since Tempo never receives that trace and the id would be a dead
link (wiz-war-e8u). Attributes use semantic conventions where one exists (`client.address`, `url.path`, `error.type`,
`exception.type`, `exception.message`, `exception.stacktrace`, `service.*`, `server.port`, `file.path`) and the
`wizwar.` namespace otherwise (`wizwar.guest.id`, `wizwar.match.id`, `wizwar.message.type`, `wizwar.limit`,
`wizwar.reason`). Tokens are never logged.

### Pointing it at a collector

| Variable | Effect |
|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` (or `OTEL_EXPORTER_OTLP_{LOGS,TRACES,METRICS}_ENDPOINT`) | Export over OTLP/HTTP (e.g. `http://otel-collector:4318`): logs instead of stdout, plus traces and metrics (not exported without it). The OTLP exporters are only loaded when set |
| `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG` | `always_on`, `always_off`, `traceidratio`, `parentbased_always_on` (default), `parentbased_always_off`, `parentbased_traceidratio`; the ratio (0..1, default 1) |
| `OTEL_METRIC_EXPORT_INTERVAL` | Metric export interval, ms (default 60000) |
| `OTEL_METRICS_EXPORTER` | `none` keeps the server's metrics off OTLP even with a collector set (use when Prometheus scrapes `/metrics`) |
| `PROMETHEUS_METRICS=1`, `PROMETHEUS_METRICS_TOKEN` | Serve `GET /metrics` in the Prometheus text format (see [Metrics](#metrics)) |
| `CLIENT_TELEMETRY=0` | Drop browser telemetry at the relay instead of forwarding it |
| `OTEL_EXPORTER_OTLP_HEADERS` | Auth headers for a hosted backend, e.g. `api-key=...` |
| `OTEL_SERVICE_NAME` | Overrides `service.name` (default `wizwar-server`); `service.version` is the build version |
| `OTEL_BLRP_*` | Batch processor tuning (standard SDK variables) |

`deploy/docker-compose.yml` has an optional stack: set `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318`
and run with `--profile otel` (see [Collector stack](#collector-stack)); logs go to the collector's log (replace the
`debug` exporter with your backend's). Locally: `docker run -p 4318:4318 otel/opentelemetry-collector-contrib` and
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

### Match and connection events

`events.ts` (wiz-war-4wk) logs lifecycle events with `event(name, attributes, severity)`: the body is the event
name, and they carry the active `trace_id`/`span_id` like every record. Guests appear only as `wizwar.guest.hash`, a
16-hex-digit SHA-256 of the guest id with a random per-process salt (correlates one guest within a server run, can't
be matched to a guest id, token or name). No names, tokens or addresses are attached. Security events keep their own
names (`wizwar.security.*`, above) and are not repeated here.

| Event | Severity | When | Main attributes |
|---|---|---|---|
| `wizwar.connection.open` | INFO | WebSocket accepted | `network.protocol.name` |
| `wizwar.connection.authenticated` | INFO | `auth` that issued a new guest (`new`, `unknown`, `expired`) | `wizwar.guest.hash`, `wizwar.auth.status`, `wizwar.guest.in_match` |
| `wizwar.connection.reconnect` | INFO | `auth` with a known token (`ok`, `rotated`) | same |
| `wizwar.connection.closed` | INFO | socket closed (either side) | `websocket.close.code`, `wizwar.close.reason` (`normal`, `going_away`, `no_status`, `abnormal`, `policy`, `too_big`, `server_error`, `application`, `other`), `wizwar.connection.duration` (s), `wizwar.authenticated`, `wizwar.guest.hash` |
| `wizwar.match.created` | INFO | lobby created | `wizwar.match.id`, `wizwar.guest.hash` (host), `wizwar.match.seats`, `wizwar.match.ai_fill`, `wizwar.match.side`, `wizwar.match.victory_points`, `wizwar.match.disconnect_policy`, `wizwar.match.turn_seconds`, `wizwar.match.optional_rules`, `wizwar.match.expansions`, `wizwar.match.custom_spellbook`, `wizwar.match.deck` |
| `wizwar.match.started` | INFO | host started | `wizwar.match.id`, `wizwar.match.players`, `wizwar.match.ai_seats`, `wizwar.match.human_seats`, plus the final settings with the same keys as `wizwar.match.created` (the host can change them in the lobby) |
| `wizwar.match.player_joined` | INFO | a guest took a lobby seat | `wizwar.match.id`, `wizwar.seat.index`, `wizwar.match.status`, `wizwar.guest.hash` |
| `wizwar.match.player_left` | INFO | `leave`, or a lobby seat freed by a disconnect | same + `wizwar.reason` (`left`, `disconnected`) |
| `wizwar.match.player_disconnected` | INFO | a seated player's last socket closed during play | same |
| `wizwar.match.player_reconnected` | INFO | they came back | same + `wizwar.ai.took_over` |
| `wizwar.match.timed_out` | WARN | reconnect window ran out, or a turn/response clock ran out | same + `wizwar.reason` (`reconnect_window`, `turn`, `response`), `wizwar.timeouts`, `wizwar.disconnect.policy` |
| `wizwar.match.ai_takeover` | INFO | the AI plays for a human | same + `wizwar.reason` (`disconnected`, `timeouts`) |
| `wizwar.match.ended` | INFO | the game has a winner | `wizwar.match.id`, `wizwar.match.outcome` (`human_won`, `ai_won`, `none`), `wizwar.reason` (`victory`, `concede`, `forfeit`, `forfeit_timeout`), `wizwar.match.turns`, `wizwar.match.actions`, `wizwar.match.players`, `wizwar.match.duration` (s, absent after a restart) |
| `wizwar.match.abandoned` | WARN (INFO with `wizwar.reason` `no_humans_left`) | the last human left a lobby and it was dropped, or every human is out of a playing match and gone, so the AI seats are conceded | `wizwar.match.id`, `wizwar.match.status`, `wizwar.match.age` (s) |
| `wizwar.match.restored` | INFO | a stored match was rebuilt at startup | `wizwar.match.id`, `wizwar.match.status`, `wizwar.match.actions` |
| `wizwar.match.restore_failed` | WARN | a stored match could not be rebuilt (also counted on `wizwar.matches.restore`) | `wizwar.match.id`, `wizwar.app.version`, `wizwar.rules.version`, `error.type`, `exception.message` |
| `wizwar.match.replay_downloaded` | INFO | `GET /api/matches/:id/replay` served | `wizwar.match.id`, `wizwar.match.actions` |
| `wizwar.match.error` | ERROR (WARN for rule errors in timers) | unhandled error in a message handler, or any error in a match timer or AI decision callback (AI move, timeout); logged in a `wizwar.match.fault` span (trace id), counted in `wizwar.match.faults`, then the host moves only that match on (closing a creature activation, another legal move, else conceding for the stuck seat) or ends it; nothing reaches the process (wiz-war-czh.32) | `exception.*`, `wizwar.match.id`, `wizwar.message.type` or `wizwar.timer.kind`, `wizwar.guest.hash` |

`packages/server/test/events.test.ts` asserts the events, attributes and trace ids and that no guest id, token or name
appears in any record.

### Client errors

`client/src/errorReporting.tsx` (installed in `main.tsx`) reports `window` errors, unhandled rejections and render
errors caught by a top-level React error boundary (which shows a localized reload prompt). At most 5 distinct reports
per page load. The server (`clientErrors.ts`) accepts known fields only, scrubs UUIDs, guest ids, e-mail addresses
and query strings, and logs `wizwar.client.error` (ERROR) with `exception.type`, `exception.message`,
`exception.stacktrace`, `url.path`, `wizwar.client.error.kind`, `wizwar.client.version` and
`wizwar.client.component_stack`. No names, tokens, IPs or user agents are recorded for client errors.

Player problem reports (the in-game **Report a problem** form, `wizwar.problem_report.received` events) are a
separate, consented path with their own store: see [problem-reports.md](problem-reports.md).

## Traces

`telemetry.ts` sets up a `TracerProvider` (`@opentelemetry/sdk-trace`, same resource as the logs) with an
`AsyncLocalStorageContextManager`, so the active span follows timers and promises, and logs pick up its ids. Spans
are created even when nothing is exported (logs still correlate); with an OTLP endpoint a `BatchSpanProcessor` sends
them through the lazily loaded `exporter-trace-otlp-http`. Use `withSpan(name, attributes, fn, opts)`.

| Span | Kind | Where | Main attributes |
|---|---|---|---|
| `ws <type>` (one per message type: `auth`, `create`, `join`, `leave`, `configure`, `start`, `action`, `rename`, `look`, `lang`, `ready`, else `unknown`) | SERVER | `server.ts` | `network.protocol.name=websocket`, `wizwar.message.type`, `client.address`, `wizwar.guest.id`, `wizwar.match.id`, `error.type` |
| `<METHOD> <http.route>` | SERVER | `server.ts` | `http.request.method`, `http.route`, `url.path`, `http.response.status_code`; not for `/api/health` (kubelet probes) and `/metrics` (scrapes), which were over half of Tempo (wiz-war-h9e): `http.server.request.duration` still counts them. Prod keeps every server trace (`OTEL_TRACES_SAMPLER_ARG=1`, wiz-war-e8u); if traffic outgrows Tempo, lower the ratio or add collector-contrib's `tail_sampling` (keep errors, problem reports and slow traces) |
| `wizwar.match.action` | INTERNAL | `MatchManager.apply` (apply, persist, broadcast views) | `wizwar.match.id`, `wizwar.action.type`, `wizwar.action.source` (`human`, `ai`, `timeout`, `system`), `wizwar.player.id` |
| `wizwar.engine.apply` | INTERNAL | around `applyActionMut` | `wizwar.action.type`, `wizwar.state.seq` |
| `wizwar.ai.decide` | INTERNAL | around `chooseAction` | `wizwar.ai.style`, `wizwar.action.type` |
| `wizwar.timer <ai\|timer\|dc>` | INTERNAL | AI moves, turn/response timeouts, disconnect timeouts | `wizwar.timer.kind`, `wizwar.match.id` |
| `wizwar.store <saveMatch\|saveGuests\|load>` | INTERNAL | store reads and writes | `db.system.name=wizwar.json_files`, `db.operation.name`, `db.collection.name` |

Rule and validation errors (the player's mistake) set `error.type` (the exception class, e.g. `RuleError`) without
marking the span as failed; unexpected exceptions and HTTP 5xx record an exception event and an ERROR status.

An AI move scheduled by a player's message continues that message's trace, so one trace covers *click → action →
AI reply*. Timers scheduled from a timer (AI answering AI) and timeouts start a new trace with a span link to the one
that scheduled them, so traces don't grow without bound.

### Trace context in the WebSocket envelope

WebSocket messages carry no headers, so the client puts W3C Trace Context in the message envelope
(`ClientMessage` in `server/src/server.ts`):

```json
{"t":"action","matchId":"…","action":{"type":"draw","count":1},
 "traceparent":"00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01","tracestate":"vendor=value"}
```

Both fields are optional; malformed or overlong values are ignored (the span becomes a root). HTTP requests use the
standard `traceparent`/`tracestate` headers. Sampling follows `OTEL_TRACES_SAMPLER`: with the default
`parentbased_always_on` a client's sampled flag is honoured.

**Trace ids in logs and reports only name exported traces (wiz-war-e8u).** A trace id is only useful as a link if
Tempo has the trace, so: the server's `log()` emits records with no span context when the active span is not sampled
(and keeps no `traceId` for problem reports), `wizwar.report.server_trace_id` is set only for sampled traces, the
browser emits its logs with a span context only when that span is sampled, and `noteTrace` (the trace ids a problem
report lists) skips traceparents whose sampled flag is clear. As a backstop for older builds, the collector's
`transform/unsampled_trace_ids` processor (collector-contrib) blanks `trace_id`/`span_id` on any log record whose
flags lack the sampled bit, and Loki doesn't store an empty trace id, so the Loki *Open trace* link only appears on
lines whose trace exists. Before this, prod sampled 25% of server traces while every log carried its trace id, so
about three quarters of the links 404ed in Tempo.

## Metrics

`telemetry.ts` adds a `MeterProvider` (same resource) with a `PeriodicExportingMetricReader` over the lazily loaded
`exporter-metrics-otlp-http` when an endpoint is set. Instruments live in `metrics.ts`:

| Instrument | Type | Unit | Attributes |
|---|---|---|---|
| `wizwar.websocket.open` | observable up-down counter | `{connection}` | |
| `wizwar.guests.online` | observable up-down counter | `{guest}` | |
| `wizwar.matches` | observable up-down counter | `{match}` | `wizwar.match.status` (`lobby`, `playing`, `finished`) |
| `wizwar.matches.restore` | observable gauge | `{match}` | `wizwar.restore.outcome` (`restored`, `failed`, `quarantined`): what the last startup restore did |
| `wizwar.ai.pool.workers` | observable up-down counter | `{thread}` | `wizwar.ai.pool.state` (`idle`, `busy`) |
| `wizwar.ai.pool.queued` | observable up-down counter | `{decision}` | |
| `wizwar.actions` | counter | `{action}` | `wizwar.match.id`, `wizwar.action.type`, `wizwar.action.source` |
| `wizwar.action.duration` | histogram | s | `wizwar.action.type`, `wizwar.action.source` (apply + persist + `viewFor`/`listActions` per recipient) |
| `wizwar.message.duration` | histogram | s | `wizwar.message.type` |
| `wizwar.message.sent.size` | histogram | By | `wizwar.message.type` (uncompressed JSON; the socket sends it `permessage-deflate` compressed, wiz-war-j2g) |
| `wizwar.ai.decision.duration` | histogram | s | `wizwar.ai.style` |
| `wizwar.errors` | counter | `{error}` | `error.type` (unhandled errors in message or HTTP handling) |
| `wizwar.reconnects` | counter | `{connection}` | sign-ins with a known token |
| `wizwar.matches.started` | counter | `{match}` | `wizwar.match.has_ai` |
| `wizwar.matches.ended` | counter | `{match}` | `wizwar.match.outcome`, `wizwar.reason` (`fault`: ended by the host after a fault it couldn't recover) |
| `wizwar.match.faults` | counter | `{fault}` | `wizwar.fault.kind` (timer kind, or `ai` for a worker decision), `error.type`; alert `WizwarMatchFaults` |
| `wizwar.connection.closes` | counter | `{connection}` | `wizwar.close.reason` |
| `wizwar.rate_limit.hits` | counter | `{request}` | `wizwar.limit` (every `rate_limited` security event) |
| `wizwar.client.errors` | counter | `{report}` | `wizwar.client.error.kind` |
| `wizwar.problem_reports` | counter | `{report}` | `wizwar.report.category`; Prometheus `wizwar_problem_reports_total` ([problem-reports.md](problem-reports.md)) |
| `wizwar.analytics.seats` | counter | `{seat}` | `wizwar.seat.style` (`human` or the AI style), `wizwar.seat.won` ([Analytics metrics](#analytics-metrics)) |
| `wizwar.analytics.school_seats` | counter | `{seat}` | `wizwar.card.school`, `wizwar.seat.won` |
| `wizwar.analytics.card_plays` | counter | `{play}` | `wizwar.card.def` (known card definitions only) |
| `wizwar.analytics.match.turns`, `wizwar.analytics.match.duration` | histograms | `{turn}`, s | |
| `wizwar.analytics.tutorial` | counter | `{event}` | `wizwar.tutorial.id`, `wizwar.tutorial.step` (`NN-<step id>`), `wizwar.tutorial.outcome` |
| `wizwar.client.telemetry` | counter | `{batch}` | `wizwar.telemetry.signal`, `wizwar.telemetry.outcome` (`forwarded`, `dropped`, `opted_out`) |
| `http.server.request.duration` | histogram | s | `http.request.method`, `http.route`, `http.response.status_code` |
| `nodejs.eventloop.delay.{p50,p99,max}` (over the last 15 s window), `process.memory.usage`, `v8js.memory.heap.used`, `process.uptime` | gauges | s, By | |
| `process.cpu.time` (user plus system, every thread) | counter | s | the staging load test's CPU figure |

`wizwar.actions` carries the match id, which has unbounded cardinality in Prometheus; drop it in the collector if
the series count matters.

**Prometheus endpoint.** `PROMETHEUS_METRICS=1` adds a pull reader and serves `GET /metrics` (text format 0.0.4;
dots become underscores, `s` adds `_seconds`, `By` `_bytes`, counters `_total`). It is refused (404) for requests
that came through the reverse proxy (`X-Forwarded-For`/`Forwarded`), so only scrapes inside the compose network
work; set `PROMETHEUS_METRICS_TOKEN` to require `Authorization: Bearer <token>` instead. Use either this or OTLP
into Prometheus, not both.

## Client telemetry relay

The browser cannot reach the collector (it is never exposed), so it posts OTLP/JSON to the server, which forwards it:

```mermaid
flowchart LR
  browser[Browser OTel SDK] -- POST /api/telemetry/v1/traces, metrics, logs<br/>OTLP/JSON, same origin --> relay[telemetryRelay.ts<br/>limits, scrub, service.name=wizwar-client]
  relay -- OTEL_EXPORTER_OTLP_ENDPOINT/v1/signal --> col[OTel Collector]
  relay -- no endpoint, CLIENT_TELEMETRY=0 or opt-out --> drop[200, dropped]
```

- Same origin only (as for WebSockets), `Content-Type: application/json` (415 otherwise), at most 64 KiB (413) and
  16 resources per batch, 30 batches per minute per address and 1200 in total (429, `rate_limited` with
  `wizwar.limit=client_telemetry`); malformed bodies get 400 and an `input_rejected` event.
- **Opt-out:** requests with `Sec-GPC: 1`, `DNT: 1` or `X-Wizwar-Telemetry: off` are answered 200 and dropped. The
  client sends nothing when the player has opted out (see [Opt-out and settings](#opt-out-and-settings)).
- **Scrubbing:** attributes named `client.*`, `user.*`, `enduser.*`, `session.*`, `user_agent.*`,
  `http.{request,response}.header.*`, `network.{peer,local}.*`, `host.*`, `geo.*`, `url.query`, `wizwar.guest.*`,
  `browser.language(s)` or containing `token` are removed at every level (resource, scope, span, event, link, log,
  data point); all remaining strings, span/event names, log bodies and status messages are scrubbed of UUIDs, guest
  ids, e-mail addresses and query strings. `service.name` is forced to `wizwar-client`.
- Forwarding uses `OTEL_EXPORTER_OTLP_<SIGNAL>_ENDPOINT` or `OTEL_EXPORTER_OTLP_ENDPOINT` + `/v1/<signal>` and
  `OTEL_EXPORTER_OTLP_HEADERS`; it is fire-and-forget (the client gets 200 once the batch is accepted).

## Browser telemetry

The browser sends traces, metrics and logs as OTLP/JSON to the [relay](#client-telemetry-relay) (wiz-war-hml,
wiz-war-ydz). Three modules keep the cost down:

| Module | Bundle | Role |
|---|---|---|
| `client/src/telemetry.ts` | main (≈1 KB gzipped) | Facade: opt-out check, `span()`, `histogram()`, `count()`, `warn()`, `debug()`, `wsEvent()`, `traceSend()`. Until the SDK has loaded, calls are queued (at most 500) and replayed with their original times; with telemetry off they do nothing |
| `client/src/telemetrySdk.ts` (+ `telemetryCore.ts`) | lazy chunk `telemetrySdk-*.js` (≈42 KB gzipped, budget 50 KB in `tools/check-bundle.mjs`) | `@opentelemetry/sdk-trace` (the browser build of the 3.x SDK, which replaces the deprecated `sdk-trace-web`), `sdk-metrics`, `sdk-logs`, OTLP/JSON serializers, the document-load and fetch instrumentations, `web-vitals` |
| `client/src/FrameStats.tsx` | 3D board chunk | Frame-time and FPS samples inside the 3D canvas; WebGL fallback and quality-downgrade hooks |

`installTelemetry()` (`main.tsx`) imports the SDK after the `load` event, when the browser is idle; it is never
fetched when the player opted out. `window.__wizwarTelemetry.ready` is set once it has loaded (the e2e waits on it).

### Opt-out and settings

| Setting | Effect |
|---|---|
| `navigator.globalPrivacyControl` or `navigator.doNotTrack === '1'` | Off: the SDK is not loaded, nothing is sent (the relay also drops requests with `Sec-GPC`/`DNT`) |
| Settings → Privacy (`privacy.telemetry` in the settings store, [settings.md](settings.md); the old `localStorage['wizwar.telemetry'] = 'off'` key is migrated into it) | Off for this browser |
| `privacy.telemetrySample` (migrated from `localStorage['wizwar.telemetry.sample']`), else `VITE_TELEMETRY_SAMPLE_RATIO` at build time, else 0.25 | Share of traces sampled (`ParentBased(TraceIdRatioBased)`); metrics and logs are not sampled |
| `?debug` | Debug-level client logs are exported too (otherwise they stay in the console) |

Export: spans in batches of up to 64 every 10 s, logs every 10 s, metrics every 60 s (cumulative, so the resource
carries a random per-page `service.instance.id`, 16 hex characters, which Prometheus turns into `instance`: without
it every open tab wrote the same series and their counts read as counter resets, wiz-war-d4z; sum over `instance`); bodies over
60 KiB are dropped. On `pagehide` or when the tab is hidden everything batched is flushed with `navigator.sendBeacon`
(`postJson` in `errorReporting.tsx`, shared with error reports; `fetch` with `keepalive` otherwise, sent again
without `keepalive` if the browser refuses it: keepalive bodies share a 64 KiB in-flight quota, so two near-60 KiB
trace batches used to drop the metrics flushed with them, wiz-war-tf97). The fetch
instrumentation ignores `/api/telemetry/` and `/api/client-errors`.

### Client spans

| Span | Kind | Where | Attributes, events |
|---|---|---|---|
| `documentLoad`, `documentFetch`, `resourceFetch` | INTERNAL | document-load instrumentation (page load) | standard |
| `HTTP GET` … | CLIENT | fetch instrumentation (model files, `/api/*`); same-origin requests carry `traceparent`, so the server's HTTP spans join | standard |
| `wizwar.connect`, `wizwar.reconnect` | CLIENT | `net.ts`: socket created → `welcome`; the `auth` message carries its `traceparent` | `wizwar.connect.attempt`; event `open`; `error.type` `connect_failed` or `closed_before_welcome` |
| `wizwar.ui <type>`, `wizwar.ui action <action type>` | CLIENT | every message the player sends (`traceSend` in `net.ts`); `traceparent`/`tracestate` go into the envelope | `wizwar.message.type`, `wizwar.action.type`, `wizwar.outcome` (`ok`, `error`, `timeout`); events `sent`, `reply`, `board.updated` |
| `wizwar.models.essential` | INTERNAL | `matchModels.ts`: the match's essential model files fetched | `wizwar.models.count` |

`action`, `start` end when the next `state` has arrived *and* the following frame has painted (click → send →
server reply → board updated); `create`, `join`, `configure` end at `match`, `look` at `welcome`; any of them ends
at an `error` (failed) or after 15 s (`timeout`). Other messages end once sent. The server's `ws <type>` span is a
child of the client span, and its `wizwar.match.action`, engine and AI spans follow, so one trace runs from the
click to the AI's reply.

### Client metrics

| Instrument | Type | Unit | Attributes |
|---|---|---|---|
| `wizwar.client.load.duration` | histogram | s | (navigation start → load event end) |
| `wizwar.client.lcp`, `wizwar.client.inp`, `wizwar.client.cls` | histogram | s, s, 1 | `wizwar.vital.rating` (`good`, `needs-improvement`, `poor`) |
| `wizwar.client.frame.duration` | histogram | s | `wizwar.quality.tier` (`high`, `low`), `wizwar.paint` (the Look drawn: `off`, `kuwahara`, `paper`, `toon`, `watercolour`, `hybrid`, `hybrid-cheap`; wiz-war-sie0) |
| `wizwar.client.fps` | histogram (one value a second) | `{frame}/s` | `wizwar.quality.tier`, `wizwar.paint` |
| `wizwar.client.webgl.context_lost` | counter | `{event}` | `wizwar.device.class` (absorbs wiz-war-gz1) |
| `wizwar.client.webgl.context_restored` | counter | `{event}` | (the board returns to 3D) |
| `wizwar.client.quality.downgrades` | counter | `{event}` | `wizwar.reason` (`decline`, `fallback`, `paint`: with Hybrid on, the first sustained sag only drops Hybrid to its cheap tuning, half resolution and radius 3, uniforms only, before the board's other steps; wiz-war-sie0). The dashboard's "Frame time p95 by paint setting, device class and version" panel reads both |
| `wizwar.client.reconnects` | counter | `{attempt}` | `wizwar.outcome` (`success`, `failure`) |
| `wizwar.client.connect.duration` | histogram | s | `wizwar.reconnect` |
| `wizwar.client.action.duration` | histogram | s | `wizwar.action.type`, `wizwar.outcome` (click → board updated) |
| `wizwar.client.action.reply`, `wizwar.client.action.render` | histogram | s | as above: its two halves, sent → reply (network and server) and reply → next painted frame (this browser; `ok` only). `e2e/action-latency.mjs` measures the same split under CPU throttle and a simulated round trip (wiz-war-35n) |
| `wizwar.client.models.duration` | histogram | s | (essential models fetched: the `wizwar.models.essential` span's length, `endTimed` in `matchModels.ts`) |
| `wizwar.client.hangs` | counter | `{event}` | `wizwar.hang.kind` (`no_reply`, `frozen`): see [problem-reports.md](problem-reports.md#where-players-find-it) |
| `wizwar.client.view_hint` | counter | `{event}` | `wizwar.view_hint.action` (`shown`, `offered`, `2d`, `3d`), `wizwar.device.class`, `wizwar.view_hint.trigger` (`slow_frames`, `frozen`, `offer`): the one-time 2D suggestion (`viewHint.ts`, wiz-war-egf), and its toast offer after a slow 3D board (wiz-war-iyf) |
| `wizwar.client.menu_tour` | counter | `{event}` | `wizwar.menu_tour.action` (`shown`, `skip`, `done`): the first-visit main menu tour (`menuTourState.ts`, `MenuTour.tsx`, wiz-war-hmf) |

The frame, FPS, web-vitals, load, model and action histograms also carry three context attributes (wiz-war-nyu,
`metricContext` in `telemetryCore.ts`): `wizwar.device.class` (`phone`, `tablet`, `desktop`), `wizwar.browser`
(`chrome`, `safari`, `firefox`, `edge`, `opera`, `other`; no version) and `wizwar.phase` (`startup` before the first
screen, `menu`, `game` (game, waiting room, tutorial), `replay`). All are fixed enumerations, so a histogram has at
most 3 × 6 × 4 times its other attributes' series. The **real-gameplay performance** dashboard breaks frame time,
long frames, LCP/INP and click-to-board down by them (click-to-board also as its `reply` and `render` halves, p50/p95
over time and a whole-range p95 by device and action, next to the server's message size), and `npm run perf:report` ranks them weekly
([docs/perf/README.md](../perf/README.md)).

### Client logs

Warn-level OTel log records (`warn()` in `telemetry.ts`) also go to the console; with telemetry on they are exported
with the `trace_id`/`span_id` of the newest open client span (e.g. the connect span for a version mismatch).
`debug()` stays in the console unless `?debug`. Safeguards as for error reports: at most 50 records a page and 3 of
each event + body (the third is marked `wizwar.log.suppressed`), bodies and string attributes scrubbed of UUIDs,
guest ids, e-mails and query strings, the relay's limits and scrubbing, and the opt-out.

| Event | When |
|---|---|
| `wizwar.client.asset.failed` | a model file fails to download (the stand-in stays) |
| `wizwar.client.model.fallback` | a 3D model fails to load or a top-down render fails (stand-in or 2D shape shown) |
| `wizwar.client.webgl.fallback` | WebGL fails to start or the context is lost (`wizwar.reason`, device class, tier, pixel ratio, buffer, live textures and geometries); the 2D board is shown |
| `wizwar.client.webgl.restored` | the lost context came back; the 3D board is shown again |
| `wizwar.client.audio.blocked` | the autoplay policy refused audio; it resumes on the next tap or key (once per block) |
| `wizwar.client.version_mismatch` | the welcome reports a server or served-client version other than this build's |
| `wizwar.client.reconnect.failed` | 3 failed connection attempts in a row, then every 5 more |
| `wizwar.client.i18n.missing_key` | an interface key missing from every bundle (once per key) |
| `wizwar.client.message.unknown` | a server message type the client doesn't know |
| `wizwar.client.quality.downgrade` | the 3D board dropped to low quality on its own |
| `wizwar.client.inp.slow` | the page's INP is 200 ms or more (wiz-war-4be), from the `web-vitals/attribution` build, inside a `wizwar.inp` span over the interaction (so it has a trace id): `wizwar.inp.target` (CSS selector), `.event` (e.g. `pointerup`), `.interaction`, `.input_delay_ms`, `.processing_ms`, `.presentation_ms`, `.load_state`, `.page_hidden` (the page was hidden during the interaction or the long frame before it: a backgrounded tab, whose value is kept out of the `wizwar.client.inp` histogram, wiz-war-d4z), the long-animation-frame totals (`.loaf_count`, `.script_ms`, `.style_layout_ms`, `.paint_ms`) and the three longest scripts as `.script.0..2` (`<ms> <invoker> <function> @ <path>`, no query) |

Sound load failures use `warn('wizwar.client.asset.failed', …)` with `wizwar.asset.kind = audio` (docs/architecture/audio.md).

Tests: `packages/client/test/telemetry.test.ts` (opt-out, configuration, queue and replay, interaction and
connection spans, log caps and scrubbing, OTLP/JSON export with matching log and span ids, sampling) and
`packages/client/e2e/telemetry.mjs` (a fake collector behind a real server: the client's `wizwar.ui start` span
arrives through the relay and the server's `ws start` span is its child; client metrics arrive; with GPC the SDK is
never fetched and nothing is sent).

## Collector stack

`docker compose --profile otel up -d` (with `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318`) starts:

| Service | Config | Role |
|---|---|---|
| `otel-collector` | `deploy/otel-collector.yaml` | OTLP/HTTP in; traces → Tempo (OTLP gRPC), metrics → Prometheus (`/api/v1/otlp`), logs → Loki (`/otlp`) |
| `tempo` | `deploy/observability/tempo.yaml` | Trace store, 7-day retention, local disk |
| `loki` | `deploy/observability/loki.yaml` | Log store (Loki 3, OTLP ingest), 14-day retention, local disk ([Log store](#log-store)) |
| `prometheus` | `deploy/observability/prometheus.yaml` | Metrics store with `--web.enable-otlp-receiver`, `METRICS_RETENTION` (default 30d); an optional direct scrape job is commented out |
| `grafana` | `deploy/observability/grafana/` | Provisioned Prometheus, Tempo and Loki data sources and the **Wiz-War overview** (`dashboards/wizwar-overview.json`) and **Wiz-War real-gameplay performance** (`dashboards/wizwar-client-perf.json`, browser frame times, load times and web vitals), **Wiz-War gameplay analytics** (`wizwar-gameplay.json`), **Wiz-War SLOs** (`wizwar-slo.json`) and **Wiz-War logs** (`wizwar-logs.json`) dashboards; listens on `127.0.0.1:3300` only, reach it with `ssh -L 3300:localhost:3300`; **always set `GRAFANA_ADMIN_PASSWORD` before starting the profile**: if it is empty Grafana keeps its default admin login |

None of these ports are published to the internet; Caddy only proxies the game server.

### Log store

wiz-war-s4v.21.3. The collector sends every log record (the server's own and the relayed browser ones) to **Loki 3**
over its native OTLP endpoint (`otlphttp/loki` → `http://loki:3100/otlp`). Why a Loki of our own rather than the
cluster's existing Loki 2.9 (`loki-stack` in `default`): 2.9 has no OTLP ingest, so it would need the contrib
collector's deprecated `loki` exporter, and sharing it would put the game's logs under someone else's retention and
access. Loki 3 single binary on a 5 Gi Longhorn volume (2 replicas), filesystem chunks and TSDB index, 14-day
retention (compactor), ingestion capped at 4 MB/s. Resource attributes become labels (`service_name` is
`wizwar-server` or `wizwar-client`); log attributes, `severity_text`, `trace_id` and `span_id` are structured metadata,
so queries filter with `| trace_id="..."` without high-cardinality labels.

- **What is in it:** the same records as the server's stdout and the relay already scrubs (pseudonymous ids such as
  `wizwar.guest.hash` and `wizwar.match.id`, client addresses in security events, never tokens or names); nothing new
  is collected. Logs expire after 14 days, sooner than the 30-day analytics raw data.
- **Grafana:** the Loki data source (uid `loki`) has a derived field that turns `trace_id` into an *Open trace* link
  to Tempo (only sampled traces carry a `trace_id`, see [Traces](#traces)), and Tempo's `tracesToLogsV2` opens a span's log records in Loki. The **Wiz-War logs** dashboard holds
  the saved searches: log volume by service and severity, security events, server errors (including browser error
  reports), match events, and browser warnings. The problem-report viewer links a report's trace to its logs when
  `GRAFANA_LOGS_UID=loki` is set (prod overlay).

In production (k3s) the same stack runs in the `observability` namespace, and alerts are evaluated by the cluster's
existing kube-prometheus-stack Prometheus and sent to its Alertmanager: see
[deploy-selfhosted.md#alerting](deploy-selfhosted.md#alerting) and the runbook
[../runbooks/alerts.md](../runbooks/alerts.md). The `wizwar.ai.pool.*` gauges and the windowed event-loop gauges
exist for those alerts.

The cluster Prometheus also scrapes our own Prometheus (`wizwar-prometheus` ServiceMonitor, plus a `/federate` of
`wizwar_client_frame_duration_seconds_count`; the `prometheus` NetworkPolicy admits it from `default`) so it can alert
when ours cannot store data: `WizwarPrometheusStorageFailing`, `WizwarPrometheusStorageNotAppending` and `WizwarClientMetricsMissing`
([runbook](../runbooks/alerts.md#wizwarprometheusstoragefailing)). Cause of the 2026-12-15 incident: the volume returned EIO
while Longhorn looked healthy; fix is to restart the pod (remount) and check Longhorn.

## Gameplay analytics

Matches played with a custom card pack stay in the analytics (decision 8 of specs/012-card-creator): their raw match
rows carry `customPack` (the pack's hash), and `wizwar.match.started` / `wizwar.match.ended` carry
`wizwar.match.custom_cards` and `wizwar.match.custom_pack`, so they can be filtered out. Pack events:
`wizwar.pack.published`, `.deleted`, `.restored`, `.moderated`, `.retention` (expired and purged counts) and
`wizwar.pack.reported` (WARN). Metrics: `wizwar.packs` (by `wizwar.pack.state`), `wizwar.packs.size` (bytes),
`wizwar.pack.reports` (by reason), `wizwar.packs.expired` (by outcome); alerts `WizwarPackReported` and
`WizwarPackStoreLarge`.

wiz-war-zkq, made pseudonymous in wiz-war-qvk. On by default. The raw day files are **pseudonymous**: a stable
HMAC player id, a random device id, an approximate location (at most country, region and city) and a coarse device
class, but never guest ids, names, tokens, IP addresses, postal codes, coordinates or metro codes. What survives
retention is **anonymous** (counts only, no ids). Nothing is shown to players.

```mermaid
flowchart LR
  mm[MatchManager<br/>match ended] -- StoredMatch --> sum[summarizeMatch<br/>replay through the engine]
  sum --> mfile[(analytics/matches-DAY.jsonl)]
  browser[Browser uxEvent<br/>on by default, not GPC/DNT] -- OTLP/JSON logs --> relay[telemetry relay<br/>scrub, opt-out headers]
  relay -- allowlisted wizwar.ux.* --> efile[(analytics/events-DAY.jsonl)]
  relay -- collector set --> col[OTel Collector]
  mfile & efile -- older than ANALYTICS_RETENTION_DAYS: fold, delete --> agg[(analytics/aggregates.json)]
  agg & mfile & efile & matches[(matches/*.json finished, inside the window)] --> report[npm run analytics:report<br/>GET /api/analytics + token]
```

### Match aggregates

When a match ends, `MatchManager` hands its record (config, seed, actions) to `AnalyticsStore.recordMatch`, which
replays it through the engine (`summarizeMatch` in `server/src/analytics.ts`) and appends one summary line to
`DATA_DIR/analytics/matches-<day>.jsonl`. Finished matches already in `DATA_DIR/matches/` that were never summarized
(older servers) are summarized by the report itself, once, when they fall inside the retention window. Counted:

| Aggregate | How |
|---|---|
| `outcomes` | `victory`, `concede` (the last action was a concede, including forfeits) or `none` |
| `turns`, `minutes` | final turn number; start (or creation) to end, with totals and histograms |
| `cards[defId]` | `plays` (cast or item use actions), `players` (player-matches it was played in), `wins` (of those) |
| `schools[school]` | the same per school: a player counts once per school they played a card of |
| `seats[human \| ai:<style>]` | seats and wins: win rate per AI style and for humans |
| `deaths[cause]` | `concede`, a death message (`deadlyTreasures`), `cast:<defId>`, `item:<defId>`, `punch`, else the last damage message in that action (`wallOfFire`, `tacks`, ...) |
| `treasureCaptures` | treasures newly lying in a home base other than their owner's after an action |
| `counters[defId]`, `boosts` | `counter` and `boost` log events |

### Analytics metrics

wiz-war-s4v.21.7. So Grafana can chart the headline numbers without reading `/api/analytics`, `recordMatch` and
`ingest` also add each summary and tutorial event to the `wizwar.analytics.*` instruments ([Metrics](#metrics)):
seats and wins per human/AI style, seats and wins per school played, card plays, game length in turns and time,
and the tutorial funnel. Every attribute comes from a fixed set (styles, schools, card definitions, the tutorial
ids, step ids and outcomes in `data/tutorial/`); tutorial events with any other value are not counted (they come
from the browser), and no player, device or match id is ever a label. The **Wiz-War gameplay analytics** Grafana
dashboard (`wizwar-gameplay.json`) shows them over the selected range (`increase(...[$__range])`). Counts restart
with the pod (`increase` handles that) and start from the deploy that added them; history before that, deaths,
counters and activity stay in the report.

### Pseudonymous IDs

| ID | What | Where |
|---|---|---|
| Player id (`p` + 24 hex) | `HMAC-SHA256(secret, guestId)`: the same guest maps to the same id across sessions and restarts; it can't be reversed to the guest id or joined to the token without the secret | `players[].id` in match summaries; `player` on UX events from a signed-in client (the client sends `wizwar.guest.id`, the server keeps only the HMAC) |
| Device id (32 hex) | random, in `localStorage` `wizwar.analytics.id`; removed by Settings → Privacy → Reset guest and Clear local data | `device` on UX events, also before sign-in |

The secret is `ANALYTICS_ID_SECRET`, else one generated once into `DATA_DIR/analytics-id.secret` (mode 0600,
`analyticsSecret`). **Rotating** it (set a new `ANALYTICS_ID_SECRET`, or stop the server, delete the file and start
it) breaks linkage on purpose: every player gets a new id, so daily and monthly counts and returns straddling the
rotation count them twice. Rotate if the secret may have leaked. The security log and other server logs keep their
per-run salted `wizwar.guest.hash` (`events.ts`); only analytics uses the stable id. The relay drops
`wizwar.guest.*` and `wizwar.analytics.*` before forwarding to a collector, so neither id leaves the server.

### Approximate location

At most country, region and city, from Cloudflare's headers (`geoFromHeaders`): `CF-IPCountry` always, and
`CF-IPContinent`, `CF-Region-Code` (or `CF-Region`) and `CF-IPCity` when **Add visitor location headers** is turned
on under Rules → Transform Rules → Managed Transforms in the Cloudflare dashboard. `CF-Postal-Code`,
`CF-IPLatitude`, `CF-IPLongitude`, `CF-Metro-Code` and the address are never read; place names must be letters,
spaces, dots, apostrophes and hyphens (no digits). `XX` and `T1` (Tor) are unknown. Without Cloudflare there is no
lookup and the location is unknown (an offline GeoLite2-City database would need a MaxMind licence key and
attribution, so it isn't used). The headers are trusted as sent: outside Cloudflare a client could claim any place,
which only skews the counts. UX events take the location of the relay request; match summaries take each human
seat's last WebSocket connection (`AnalyticsStore.noteGuest`, in memory only).

### Device context

Every UX event carries `wizwar.device.class` (`phone`, `tablet`, `desktop`, from touch support, the user agent's
mobile markers and the short screen side under 600 px), `wizwar.browser` (`chrome`, `safari`, `firefox`, `edge`,
`opera`, `other`; no version), `wizwar.locale` (the page language), `wizwar.quality` (`graphics.quality`) and
`wizwar.view` (`2d`, `3d`) (`deviceContext` in `client/src/telemetry.ts`), stored as `ctx` and not counted in `ux`.
No user agent, resolution or anything finer.

### UX events

Client UX events are OpenTelemetry log records with an event name (INFO, body = the name), sent through the
[relay](#client-telemetry-relay) with `uxEvent(name, attrs)` from `client/src/telemetry.ts`. Capped at 300 a page
and 30 of one event with the same attributes (`cappedEvents` in `telemetryCore.ts`); strings are scrubbed and cut to
64 characters. The relay keeps only these events and attributes (`UX_EVENTS`; string values must match
`^[\w.:-]{0,64}$`), with or without a collector, and forwards the batch as usual when one is set:

| Event | Attributes | When |
|---|---|---|
| `wizwar.ux.screen` | `wizwar.screen` (`menu`, `game`, `waiting`, `library`, `rules`, `tutorial`, `replay`) | a screen is shown (`App.tsx`); the Rules over a match count as `rules` |
| `wizwar.ux.tutorial` | `wizwar.tutorial.id`, `wizwar.tutorial.step` (step id), `wizwar.tutorial.outcome` (`reached`, `completed`, `skipped`, `left`) | `TutorialGame.tsx`: each step reached, the run finished, a step skipped, the tutorial left before the end |
| `wizwar.ux.camera` | `wizwar.camera.mode` (preset or `player`) | 3D camera view changed (`Camera3D.tsx`) |
| `wizwar.ux.view` | `wizwar.view.mode` (`2d`, `3d`) | board view toggled (`viewMode.ts`) |
| `wizwar.ux.viewHint` | `wizwar.viewHint.action` (`shown`, `offered`, `dismissed`, `2d`, `3d`), `wizwar.viewHint.trigger` | the one-time "try 2D" dialog shown on a weak device or offered by a toast after a slow 3D board, and the answer (`App.tsx`, `viewHint.ts`) |
| `wizwar.ux.menuTour` | `wizwar.menuTour.action` (`shown`, `skip`, `done`), `wizwar.menuTour.step` | the first-visit main menu tour, and where it was skipped (`MenuTour.tsx`) |
| `wizwar.ux.setting` | `wizwar.setting.key`, `wizwar.setting.value` (only flags, numbers and short words) | any setting changed (`watchSettings`, `main.tsx`) |

Events are stored as `{t, name, attrs, player?, device?, country?, continent?, region?, city?, ctx?}` lines in `DATA_DIR/analytics/events-<day>.jsonl` and counted per name and
attribute set (`ux[name]["k=v|..."]`); the tutorial funnel is `ux["wizwar.ux.tutorial"]`.

### Consent

`uxEvent` sends only when telemetry is on and **Settings → Privacy → Share gameplay statistics**
(`privacy.analytics`, default on; its note says what is collected: gameplay events, a device and player id,
approximate location down to city, device type, browser, language and graphics setting, and that it can be turned off) is on, and never with Global Privacy Control or Do Not Track (`analyticsEnabled`).
It is checked on every event, so turning it off stops events at once. The relay drops whole batches with `Sec-GPC`,
`DNT` or `X-Wizwar-Telemetry: off`. Match summaries use records the server already keeps for replays and restores, plus each
human seat's pseudonymous id and location; `ANALYTICS=0` turns the whole feature off (as does `PERSIST=0`).

### Retention

| Variable | Effect |
|---|---|
| `ANALYTICS=0` | No analytics store: no summaries, no UX events kept |
| `ANALYTICS_RETENTION_DAYS` (default 30) | Day files older than this are folded into `aggregates.json` and deleted (at start and every 6 hours, `AnalyticsStore.purge`); the aggregates are kept |
| `ANALYTICS_ID_SECRET` | The HMAC secret for player ids; else `DATA_DIR/analytics-id.secret` (see [Pseudonymous IDs](#pseudonymous-ids)) |

Before a day is folded, the ids are turned into anonymous counts (`computeActivity`, stored as `activity` in
`aggregates.json`): distinct players and devices that day and that month (from every raw day still kept, so a lower
bound once part of a month has been folded), the day's returning cohort (players active that day, and how many were
active again the next day and 7 days later), and player-days per country, `country/region` and
`country/region/city`, and device-days per device class, browser and view. No id survives retention.
| `ANALYTICS_TOKEN` | Serves `GET /api/analytics` (the report as JSON) to `Authorization: Bearer <token>`; 404 for everyone without it |

`npm run analytics:report` (`tools/analytics-report.ts`; `-- --json`, `-- --data <dir>`, else `DATA_DIR` or
`<repo>/var`) prints the aggregates: active players and devices per day and month, returning cohorts (day 1, day 7), players
per country, region and city, device class, browser and view splits, outcomes, length, win rate per seat type and AI style, per school and per card,
causes of death, treasure captures, counters and boosts, the tutorial funnel and the other UX counts. It reads the
files directly and is for operators only; there is no player-facing UI.

Tests: `packages/server/test/analytics.test.ts` (aggregates against a plain replay of a played match, concede,
merging, the event allowlist, retention folding without double counting, backfill, the relay storing events and
dropping them on opt-out, the token-guarded endpoint; stable ids across restarts with one secret and different ones with another, the
location from the headers with no address, postal code or coordinates stored, the activity report) and the consent
and device context tests in `packages/client/test/telemetry.test.ts`.

## Proposal

```mermaid
flowchart LR
  server[Node server] -- OTel logs: OTLP or JSON lines --> collector[OTel Collector]
  server -- OTLP metrics --> collector --> prom[Prometheus] --> graf[Grafana<br/>dashboards, alerts]
  server -- OTLP traces --> collector --> tempo[Tempo] --> graf
  client[Browser] -- POST /api/client-errors<br/>rate limited --> server
  client -- OTLP/JSON via /api/telemetry relay --> server
  store[(match records)] -- summarized at match end --> stats[gameplay stats<br/>aggregates only]
```

1. **Structured logs** (`wiz-war-5uj`, done — see [Logs](#logs-opentelemetry); match and connection lifecycle events done in wiz-war-4wk, see [Match and connection events](#match-and-connection-events)): one JSON line per event with `level`, `event`, `matchId`, `guestId`
   (never tokens), duration. Events: connect/disconnect, auth (new vs returning), match create/start/finish,
   rule errors (rate only), rate-limit closes, AI takeovers, timeouts.
2. **Metrics** (`wiz-war-ydz`, done — see [Metrics](#metrics) and [Client metrics](#client-metrics)): open WebSockets, matches by status, guests online, actions/s, action handling
   latency (`apply` incl. `viewFor` + `listActions` per recipient), AI decision time per style, timeouts, AI
   takeovers, reconnects, errors by type, event-loop lag, heap.
3. **Client error reporting** (`wiz-war-lmu`, done; WebGL context loss and frame-rate samples are now browser
   telemetry metrics, see [Browser telemetry](#browser-telemetry)): `window.onerror` / unhandled rejections, with
   version and path; no names or tokens.
4. **Gameplay analytics** (`wiz-war-zkq`, done — see [Gameplay analytics](#gameplay-analytics)): match aggregates
   from finished match records, client UX events with consent, raw data folded and deleted after
   `ANALYTICS_RETENTION_DAYS`.
5. **Dashboards and alerts** on the VM: health check failing, error rate, event-loop lag, AI decision time p95,
   disk usage of `/data`.
