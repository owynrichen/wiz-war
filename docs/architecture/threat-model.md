# Threat model (STRIDE)

Last reviewed: 2026-12-17

Scope: the game server and client in production (Caddy → Node), the store, and the art supply chain. Mitigations
cite the code and tests that cover them; open risks link beads issues. See also [../security.md](../security.md)
and [auth.md](auth.md).

## Trust boundaries

```mermaid
flowchart LR
  subgraph untrusted[Untrusted]
    browser[Browser / any WebSocket client]
    replayfile[Replay files from users]
  end
  subgraph edge[TLS edge]
    caddy[Caddy]
  end
  subgraph trusted[Server]
    node[Node server<br/>MatchManager + engine]
    disk[(DATA_DIR JSON)]
  end
  subgraph obs[Observability, internal network]
    col[OTel Collector] --> backends[Tempo, Prometheus, Grafana]
  end
  subgraph build[Build time]
    art[Art PC, NAS] --> repo[(Git repo)] --> image[Docker image]
  end
  browser -- B1: HTTPS/WSS --> caddy -- B2: HTTP, X-Forwarded-For --> node
  node -- B3: files --> disk
  replayfile -- B4: loaded in browser --> browser
  image -- B5: deploy --> node
  node -- B6: OTLP, own signals + scrubbed client relay --> col
```

## STRIDE

| # | Threat | Boundary | Mitigation (code / test) | Status |
|---|---|---|---|---|
| S1 | Steal or guess a guest token to act as that player | B1 | Random UUID tokens; TLS via Caddy; token only sent over the socket, never logged; 30-day sliding expiry, daily rotation with a 10-minute grace, `revoke` (`MatchManager.authenticate`, `observability.test.ts` "guest tokens") | Mitigated (wiz-war-aiv) |
| S2 | Act as another seat | B1 | Seat derived from the authenticated guest, never from the message (`MatchManager.action`) | Mitigated |
| S3 | Cross-site WebSocket from another origin | B1 | `originAllowed` (same host or `ALLOWED_ORIGINS`); `security.test.ts` "origin policy", "rejects foreign origins" | Mitigated |
| S4 | Spoof client IP to dodge limits | B2 | `X-Forwarded-For` trusted only with `TRUST_PROXY=1` (set behind Caddy); `Cf-Connecting-Ip` only from cloudflared (`TRUSTED_PROXY_CIDRS`/`CF_EDGE_SECRET`), and the staging LAN ingress strips it | Mitigated in compose; must not be set when exposed directly |
| T1 | Forged or illegal actions | B1 | `validateAction` shape checks, then `applyActionMut` legality with rollback on `RuleError`; `security.test.ts` "rejects malformed actions", "accepts every action the engine lists" | Mitigated |
| T2 | Oversized or deeply nested params | B1 | `params` ≤ 2000 bytes, depth ≤ 4; `maxPayload` 16 KiB (applies to the inflated size, so `permessage-deflate` can't smuggle a bigger message) | Mitigated |
| T3 | Tampered replay file | B4 | Loaded only in the viewer's browser; `isReplayRecord` shape check; `replayMatch` stops at the first illegal action | Accepted (affects only the viewer) |
| T4 | Tampered store files | B3 | Only the server writes `/data` (container `USER node`); unreadable files skipped; match ids checked before writing | Mitigated (host access out of scope) |
| R1 | Deny having taken an action | — | Every accepted action is in the match's action log and replay; security events (auth failures, rate limits, rejected input, closures, token rotation) logged as OTel log records (`securityEvent`, "security events" tests) | Mitigated (wiz-war-269); logs are only as durable as their destination |
| I1 | See hidden hands, deck order, RNG, others' choices, traps | B1 | `viewFor` per recipient (`engine/src/view.ts`); deck and RNG never sent | Mitigated |
| I2 | Learn the seed of a live match | B1 | Replay endpoint refuses unfinished matches (`replayFor`, `replay.test.ts`); it is limited to 30 a minute per address and 5 misses a minute, so the 24-bit match ids (also invite codes) can't be enumerated in practice (wiz-war-niyy); unknown `/static/*` and file-like paths are 404, never the app shell (wiz-war-sfg0) | Mitigated |
| I3 | Enumerate players | B1 | Lobby list and `/api/matches` carry no guest or host ids (only the viewer's own seat id); seated players alone see ids (`summary(m, viewer)`, "lobby privacy" test) | Mitigated (wiz-war-qw5); seat display names stay public |
| I4 | Clickjacking, content sniffing, referrer leaks | B1 | `SECURITY_HEADERS` (CSP, frame-ancestors none, nosniff, no-referrer); `security.test.ts` "sends security headers" | Mitigated |
| I5 | Path traversal via static files | B1 | `serveFile` normalizes and checks the path stays under its root | Mitigated |
| D1 | Message floods | B1 | Token bucket 20/s burst 40, close after 100 drops; `security.test.ts` "rate limits floods" | Mitigated |
| D2 | Connection and identity floods | B1 | ≤ 20 connections per IP, ≤ 10 new guests per IP per minute, heartbeat cleanup | Mitigated |
| D3 | CPU exhaustion via many AI matches | B1 | Max 500 open matches (`maxOpenMatches`, "caps open matches" test); AI candidate cap 70; ≤ 10 match creations per minute per IP and per guest; ≤ 3 AI matches running per host and ≤ 6 per IP ("AI match limits" tests); AI searches have a 250 ms budget and run in a worker-thread pool (`aiPool.ts`, `AI_WORKERS`), so AI load can't stall the event loop for other players (8 four-player AI matches: event-loop delay p99 18 ms, was 336 ms; [ai.md](ai.md#performance)) | Mitigated (wiz-war-39c, wiz-war-x0f.5); many IPs could still add up to the global cap, which then slows AI moves (decisions queue for the pool) rather than the server |
| D5 | Flood of client error reports | B1 | `POST /api/client-errors`: same origin, 8 KiB, 10/min per IP and 300/min total; reports scrubbed of ids, e-mails and query strings (`clientErrors.ts`) | Mitigated (wiz-war-lmu) |
| D6 | Flood or poison the collector through the client telemetry relay | B1, B6 | `POST /api/telemetry/v1/{traces,metrics,logs}`: same origin, `application/json` only, 64 KiB, ≤ 16 resources per batch, 30/min per IP and 1200/min total; dropped (200, not forwarded) when no collector is set or `CLIENT_TELEMETRY=0`; the collector is never exposed, only reached by the server (`telemetryRelay.ts`, "client telemetry relay" tests) | Mitigated (wiz-war-hml); within the limits a client can still send misleading data, labelled `service.name: wizwar-client` |
| S5 | Browser data posing as server telemetry | B1, B6 | The relay overwrites `service.name` with `wizwar-client` on every resource | Mitigated (wiz-war-hml) |
| D7 | Forced trace sampling via a client `traceparent` | B1 | The default `parentbased_*` samplers follow a sampled client parent, so one client can make its own messages traced; bounded by the message rate limit (D1). Set `OTEL_TRACES_SAMPLER=traceidratio` to ignore client sampling decisions | Accepted |
| I7 | Server internals exposed via `/metrics` | B1 | Off unless `PROMETHEUS_METRICS=1`; then refused (404) for requests that came through the proxy (`X-Forwarded-For`/`Forwarded`) unless `PROMETHEUS_METRICS_TOKEN` is set and sent as a bearer token (compared in constant time); metrics carry no guest ids or addresses | Mitigated (wiz-war-ydz) |
| I6 | Personal data in logs | — | Tokens never logged; client reports scrubbed; security events carry `client.address` and guest ids only; match and connection lifecycle events carry no addresses, names or guest ids, only a per-process salted hash (`wizwar.guest.hash`, "match lifecycle events" tests) | Accepted: IP addresses are kept for abuse handling, retention set by the log destination. Spans carry `client.address` and the guest id on WebSocket message spans (never tokens or names); relayed browser telemetry is stripped of `client.*`, `user.*`, `enduser.*`, `session.*`, `user_agent.*`, header, host, geo and `wizwar.guest.*` attributes and anything named like a token, its strings are scrubbed of UUIDs, guest ids, e-mails and query strings, and GPC, DNT or `X-Wizwar-Telemetry: off` drop it entirely |
| I8 | Browser telemetry leaking player data | B1, B6 | The browser half (`client/src/telemetry*.ts`) only loads its SDK when the player hasn't opted out (GPC, DNT, or Settings → Privacy, `privacy.telemetry`): opted-out browsers download and send nothing. Before export, log bodies and string attributes are scrubbed with the relay's rules, at most 50 log records a page (3 of each), traces sampled (default 25%); no names, tokens, guest ids, user agents or query strings are set as attributes, `auth` messages get no interaction span, and the fetch instrumentation never traces the telemetry or error-report endpoints. The relay scrubs again (I6) | Mitigated (wiz-war-hml, wiz-war-ydz) |
| I10 | Gameplay analytics revealing players or their behaviour | B1, B3 | On by default but pseudonymous, not anonymous: `privacy.analytics` (off with telemetry off, GPC or DNT, its note says what is collected) checked per event; the relay drops opted-out batches; only allowlisted `wizwar.ux.*` events and attributes are stored (`uxEventsFromOtlp`); players appear only as `HMAC(ANALYTICS_ID_SECRET, guestId)` and a random device id (reset with Reset guest / Clear local data), never guest ids, names or tokens; location at most country, region and city from Cloudflare headers, never the IP, postal code, coordinates or metro code; device class and browser family only; raw day files deleted after `ANALYTICS_RETENTION_DAYS`, leaving anonymous counts; the relay strips both ids before a collector (`analytics.test.ts`) | Mitigated (wiz-war-zkq, wiz-war-qvk) |
| I11 | Analytics report or id secret exposed | B1 | `GET /api/analytics` is 404 unless `ANALYTICS_TOKEN` is set and sent as a bearer token (constant-time compare), and returns anonymous counts only; `npm run analytics:report` reads the files on the server only; the id secret is `ANALYTICS_ID_SECRET` or `DATA_DIR/analytics-id.secret` (0600), never logged; a leaked secret lets ids be matched to known guest ids, so rotate it (observability.md#pseudonymous-ids), which breaks linkage on purpose | Mitigated (wiz-war-zkq, wiz-war-qvk) |
| D8 | Flooding the analytics files through the relay | B1, B3 | The relay's limits (D6) apply; at most 500 events kept per batch, 300 sent per page; files are deleted after the retention period | Mitigated (wiz-war-zkq) |
| T5 | Client trace context in WebSocket messages | B1 | `traceparent`/`tracestate` are optional and only read by the server's propagator (malformed or overlong values start a root span); they never change game behaviour. See D7 for sampling | Mitigated (wiz-war-hml) |
| I12 | Problem reports revealing players or leaking match secrets | B1, B3 | Sent only when the player writes one, sees the preview of everything sent and ticks consent; the screenshot can be removed; contact only if typed in. Client and server scrub ids, e-mails, query strings and token-like strings; keys named like tokens, secrets or names are dropped; seat names in the attached replay become Wizard 1, 2…; the reporter is a store-salted hash, never the guest id; no IPs, user agents or tokens are stored. A live match's seed and actions are attached only when the reporter is seated in it and are never returned to a player. `GET /api/reports*` is 404 unless `REPORTS_TOKEN` is set and sent (constant-time compare). Kept `REPORTS_RETENTION_DAYS` (90), at most `REPORTS_MAX` (500) and `REPORTS_MAX_MB` (200) ([problem-reports.md](problem-reports.md), `reports.test.ts`) | Mitigated (wiz-war-3e3.16) |
| I13 | Public GitHub issues from problem reports disclosing players | B1, B3 | Every report files an issue on the public repo (`githubIssues.ts`, off until `GITHUB_ISSUES=1` and a real `GITHUB_ISSUES_TOKEN`). Built on the server when the report is saved: the description, log lines and settings are anonymised again (`anonymizeText`: the reporter's and seated players' names, e-mails, phone numbers, every link and domain, IPs, UUIDs, guest ids, token-like strings, `@` mentions defused, bidi/zero-width controls removed) and fenced so it can't render HTML or links; the contact, reporter hash, server logs and report id (it holds the exact time) are never published, times are to the minute or relative. By default only a summary and a private viewer link (token-protected) go out; logs, errors, frames, traces, settings and links to the screenshots and replay only when the player chose "Publish full details". Those are served from `/api/report-files/<key>` (HMAC of the report id with the store salt, 128 bits; 404 unless published), not committed to the repo, gone when the report is purged. Screenshots block names out on the client (names drawn in the 3D scene and portrait initials are not). Golden tests (`githubIssues.test.ts`) | Mitigated (wiz-war-a6k) |
| E5 | The GitHub issues token misused | B3 | A fine-grained token for `owynrichen/wiz-war` only with Issues read/write (no code, no other repos), in the SOPS secret; the server only POSTs issues and comments; at most `GITHUB_ISSUES_PER_HOUR` (20) new issues an hour, identical descriptions within 7 days become a comment, failures retry with backoff and never block saving the report. A leak allows issue spam and edits on this repo only: revoke it on GitHub | Mitigated (wiz-war-a6k) |
| D9 | Report floods or oversized reports | B1, B3 | `POST /api/reports`: same origin, 4 MiB body (screenshot ≤ 900 KB of base64 JPEG, 2 attachments ≤ 1 MiB each, checked by magic bytes), 5 per hour per address and per guest, 60 per hour in total; the store deletes the oldest beyond its count and size caps | Mitigated (wiz-war-3e3.16) |
| D4 | Disk growth | B3 | Retention purge of finished matches and stale guests on load | Partly: purge only on restart |
| E1 | Non-host changes seats or starts | B1 | Host checks in `configure` and `start`; "guards seat configuration" test | Mitigated |
| E2 | Code execution through card params or names | B1 | No eval; params are data passed to card implementations; names cleaned | Mitigated |
| T6 | `E2E_SCENARIO` left set in production would fix every match's seed and start | B5 | Read only from the server's environment, set only by CI and `tools/e2e-all.mjs` ([ci.md](ci.md#no-win-servers-and-e2e_scenario)); not in the Dockerfile or compose file; with `NODE_ENV=production` (the image default) or `WIZWAR_ENV=production` the server refuses to start when it is set (`startupGuards.ts`, [deploy-selfhosted.md](deploy-selfhosted.md#production-startup-guards); the CI `docker` job checks it) | Mitigated (enforced, wiz-war-s4v.12) |
| I9 | Client-only state (settings, tutorials, instant replays) | — | Kept in the browser (settings in `localStorage`), never sent to the server; tutorials run a local engine and cannot affect online matches ([settings.md](settings.md), [tutorial.md](tutorial.md)) | Accepted |
| T7 | A tampered or oversized custom card pack in a match | B1 | Clients never send packs over the socket: the host sends a share code and the server embeds its own stored copy, validated again (schema, limits, text filter), with card ids scoped to the match (`scopePack`), so a pack can't overwrite base cards or another match's cards; block cards run a closed step set with a per-resolve step budget (no code, `script` refused); packs ≤ 64 KiB, 40 cards ([card-creator.md](card-creator.md)) | Mitigated (wiz-war-830.7.11.4) |
| I15 | Client-supplied report fields and pack storage abused | B1 | Issue Context cells go through `anonymizeText` and are markdown-escaped; the CSP `connect-src` is `'self'` plus `wss`/`ws` on the page's own host only; the pack store refuses new packs past 50 MiB in total (`storeFull`) | Mitigated (wiz-war-pch1, wiz-war-vvzd) |
| I14 | Card pack authors identified | B1, B3 | Authors are shown by display name and an HMAC of the guest id (pack store secret); the store keeps a separately salted guest hash, never ids, tokens or addresses; share codes are random, not content hashes | Mitigated (wiz-war-830.7.11.4) |
| D10 | Pack store growth and abuse content | B1, B3 | Publish limits per guest and address, identical packs deduplicated, 180 days after last use unless a stored match uses the pack or a moderator promoted it; reports go to the report viewer; moderators hide, delete (soft, logged, restorable) and promote | Mitigated (wiz-war-830.7.11.4) |
| T8 | A stale or tampered service worker keeps serving old or foreign code (offline play) | B1, B4 | `/sw.js` is same-origin only (`worker-src 'self'`), served `no-cache` so the browser checks it on every visit; its precache is the build's own file list with revisions; an update waits and is applied by the player's Reload, never mid-game; `/api/*` and `/ws` are never cached ([offline.md](offline.md#service-worker-and-caching)) | Mitigated (wiz-war-fzgo.4) |
| T9 | Forged or flooding offline results skew the statistics | B1 | `POST /api/offline/results` is same-origin and limited to 30 a minute per address and 256 KB; every record is replayed in a worker thread (`offlineReplay.ts`: `OFFLINE_REPLAY_WORKERS` concurrent, a queue of `OFFLINE_REPLAY_QUEUE`, 2 in flight per address, 5 s budget, else 503) with the server's engine (actions through `validateAction`, a winner required, the current rules only, no custom packs) and only feeds the aggregates, never a match, list or replay; names and guest ids are dropped by the client and again by the server ([offline.md](offline.md#modes-and-offline-ui)) | Mitigated (legal but invented games remain possible: statistics only) |
| T10 | A malformed JSON body (pack, report, result) crashing the process | B1 | Pack validation that throws is refused as `notAPack`; `readJson` catches any throw from its handler and answers 500 (`packs.test.ts` "malformed JSON bodies"; [security review 2026-12-17](../security/review-2026-12-17.md) H1) | Mitigated (wiz-war-kjfj) |
| D11 | Lobby broadcast amplification (join/leave floods) | B1 | Lobby lists only to online guests, coalesced over 100 ms (`lobbyCoalesceMs`, `lobby.test.ts` "lobby broadcasts"; review H2) | Mitigated (wiz-war-xw6b) |
| E3 | Supply chain: malicious dependency or asset | B5 | `npm ci` from lockfile; assets are static files (glb, images) served with fixed content types; CI builds and smoke-tests the image | Accepted, standard practice; consider `npm audit` in CI |

## Open risks

| Issue | Risk |
|---|---|
| — | None of the original four remain open: wiz-war-aiv, wiz-war-qw5, wiz-war-39c and wiz-war-269 are mitigated above |
| wiz-war-vpct, wiz-war-9d7k, wiz-war-lteu, wiz-war-dct1, wiz-war-sou6 | Medium findings of the [2026-12-17 review](../security/review-2026-12-17.md): offline replays on the event loop, Actions pinned by tag, the Argo root app's project, a spoofable `Cf-Connecting-Ip`, no HSTS, and tag deploys |
