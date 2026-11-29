# Threat model (STRIDE)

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
  subgraph build[Build time]
    art[Art PC, NAS] --> repo[(Git repo)] --> image[Docker image]
  end
  browser -- B1: HTTPS/WSS --> caddy -- B2: HTTP, X-Forwarded-For --> node
  node -- B3: files --> disk
  replayfile -- B4: loaded in browser --> browser
  image -- B5: deploy --> node
```

## STRIDE

| # | Threat | Boundary | Mitigation (code / test) | Status |
|---|---|---|---|---|
| S1 | Steal or guess a guest token to act as that player | B1 | Random UUID tokens; TLS via Caddy; token only sent over the socket | Open: no expiry or revocation ([wiz-war-aiv](#open-risks)) |
| S2 | Act as another seat | B1 | Seat derived from the authenticated guest, never from the message (`MatchManager.action`) | Mitigated |
| S3 | Cross-site WebSocket from another origin | B1 | `originAllowed` (same host or `ALLOWED_ORIGINS`); `security.test.ts` "origin policy", "rejects foreign origins" | Mitigated |
| S4 | Spoof client IP to dodge limits | B2 | `X-Forwarded-For` trusted only with `TRUST_PROXY=1` (set behind Caddy) | Mitigated in compose; must not be set when exposed directly |
| T1 | Forged or illegal actions | B1 | `validateAction` shape checks, then `applyActionMut` legality with rollback on `RuleError`; `security.test.ts` "rejects malformed actions", "accepts every action the engine lists" | Mitigated |
| T2 | Oversized or deeply nested params | B1 | `params` ≤ 2000 bytes, depth ≤ 4; `maxPayload` 16 KiB | Mitigated |
| T3 | Tampered replay file | B4 | Loaded only in the viewer's browser; `isReplayRecord` shape check; `replayMatch` stops at the first illegal action | Accepted (affects only the viewer) |
| T4 | Tampered store files | B3 | Only the server writes `/data` (container `USER node`); unreadable files skipped; match ids checked before writing | Mitigated (host access out of scope) |
| R1 | Deny having taken an action | — | Every accepted action is in the match's action log and replay | Partly: no audit log of host/admin/abuse events ([wiz-war-269](#open-risks)) |
| I1 | See hidden hands, deck order, RNG, others' choices, traps | B1 | `viewFor` per recipient (`engine/src/view.ts`); deck and RNG never sent | Mitigated |
| I2 | Learn the seed of a live match | B1 | Replay endpoint refuses unfinished matches (`replayFor`, `replay.test.ts`) | Mitigated |
| I3 | Enumerate players | B1 | — | Open: `/api/matches` and `lobby` list guest ids and names ([wiz-war-qw5](#open-risks)) |
| I4 | Clickjacking, content sniffing, referrer leaks | B1 | `SECURITY_HEADERS` (CSP, frame-ancestors none, nosniff, no-referrer); `security.test.ts` "sends security headers" | Mitigated |
| I5 | Path traversal via static files | B1 | `serveFile` normalizes and checks the path stays under its root | Mitigated |
| D1 | Message floods | B1 | Token bucket 20/s burst 40, close after 100 drops; `security.test.ts` "rate limits floods" | Mitigated |
| D2 | Connection and identity floods | B1 | ≤ 20 connections per IP, ≤ 10 new guests per IP per minute, heartbeat cleanup | Mitigated |
| D3 | CPU exhaustion via many AI matches | B1 | Max 500 open matches (`maxOpenMatches`, "caps open matches" test); AI candidate cap 70 | Open: one IP can still start many AI matches ([wiz-war-39c](#open-risks)) |
| D4 | Disk growth | B3 | Retention purge of finished matches and stale guests on load | Partly: purge only on restart |
| E1 | Non-host changes seats or starts | B1 | Host checks in `configure` and `start`; "guards seat configuration" test | Mitigated |
| E2 | Code execution through card params or names | B1 | No eval; params are data passed to card implementations; names cleaned | Mitigated |
| E3 | Supply chain: malicious dependency or asset | B5 | `npm ci` from lockfile; assets are static files (glb, images) served with fixed content types; CI builds and smoke-tests the image | Accepted, standard practice; consider `npm audit` in CI |

## Open risks

| Issue | Risk |
|---|---|
| `wiz-war-aiv` | Guest tokens never expire or rotate (S1) |
| `wiz-war-qw5` | Lobby exposes guest ids and names (I3) |
| `wiz-war-39c` | AI CPU load per IP (D3) |
| `wiz-war-269` | No audit log for security events (R1) |
