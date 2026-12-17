# Security: game server

Later reviews: [security/review-2026-12-17.md](security/review-2026-12-17.md). The living STRIDE table is
[architecture/threat-model.md](architecture/threat-model.md).

This covers the game server in `packages/server`.

## Data classification

| Data | Classification | Notes |
|------|----------------|-------|
| Guest display names | Public within a match | User-chosen and up to 24 printable characters. Control and bidi characters are stripped. |
| Guest tokens | Secret (bearer) | Random UUIDs kept in the browser's `localStorage`. A token lets you resume as that guest. |
| Match settings, seats, and action logs | Internal | Stored under `DATA_DIR`. Hidden information (hands, deck order, RNG) never goes to clients. |

There are no accounts, emails, or passwords. Retention: finished matches and
guests not seen for `RETENTION_DAYS` (default 30) are deleted on startup.

## Threats and controls

| Threat | Control | Where |
|--------|---------|-------|
| Cheating by reading hidden state | Server-authoritative engine. Clients receive `viewFor(state, seat)`: opponents' hands, the deck, the RNG state, and opponents' choice options are removed. | `engine/view.ts` |
| Illegal or forged moves | Every action is validated twice: first by schema (`validateAction`), then by the engine against the current state. A rejected action leaves the state unchanged. | `server/security.ts`, `match.ts` |
| Malformed input reaching internals | Messages are strictly validated and normalized: IDs match `^[A-Za-z0-9_-]{1,64}$`, numbers are bounded, card params are limited to 2 KB and depth 4. Unexpected errors return a generic message and are logged on the server. | `security.ts`, `server.ts` |
| Prototype pollution through seat edits | Seat indexes must be integers in range, and seat values come from an allowlist. | `match.ts` (`configure`) |
| Cross-site WebSocket hijacking | The `Origin` must match the server host or be in `ALLOWED_ORIGINS`. | `server.ts` (`verifyClient`) |
| Memory exhaustion from large frames | WebSocket `maxPayload` is 16 KB; larger frames close the socket (1009). | `server.ts` |
| Message flooding | Per-connection token bucket (20 messages/s, burst 40). After 100 dropped messages the socket is closed (1008). | `server.ts` |
| Connection flooding | At most 20 concurrent connections per IP (HTTP 429 on the WebSocket upgrade). | `server.ts` |
| Disk/memory growth from fake guests | At most 10 new guest identities per IP per minute. Returning tokens are always allowed. Retention purge on startup. | `server.ts`, `store.ts` |
| Match spam | At most 500 open (lobby or playing) matches per server. Each guest is in one match at a time. | `match.ts` |
| Dead sockets holding seats | Ping/pong heartbeat every 30 s. Unresponsive sockets are terminated, which starts the reconnect window. | `server.ts` |
| Path traversal on static files | Paths are normalized and must stay inside `assets/` or the client build. | `server.ts` (`serveFile`) |
| Storage path injection | Match IDs are checked against `^[a-zA-Z0-9-]+$` before writing files; writes are atomic. | `store.ts` |
| Browser attacks (XSS, clickjacking, MIME sniffing) | React escapes all rendered text. Responses set a CSP (`default-src 'self'`, `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and COOP. | `server.ts`, `security.ts` |
| Crash from unhandled socket errors | Socket `error` events are handled and logged. | `server.ts` |

## Configuration

| Variable | Default | Purpose |
|----------|---------|---------|
| `ALLOWED_ORIGINS` | *(none)* | Comma-separated extra origins allowed to open WebSockets |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy to use `X-Forwarded-For` for per-IP limits |
| `DATA_DIR`, `PERSIST`, `RETENTION_DAYS` | see README | Persistence and retention |

## Deployment notes

- Terminate TLS at a reverse proxy, so the client connects with `wss://`, and
  set `TRUST_PROXY=1`.
- Run as an unprivileged user, with `DATA_DIR` on a volume writable only by
  that user.
- Guest tokens are bearer secrets. Serving over HTTPS keeps them off the wire in
  clear text.

## Not yet covered

These need a review before public release:

- **Accounts and authentication:** none yet; guest play only (wiz-war-s4v.5).
- **Chat moderation:** chat doesn't exist yet (wiz-war-s4v.4).
- **Rights to the art and rules text:** a licensing question rather than a
  security one (wiz-war-830.3).

## Test-server overrides

Browser test runs open many sessions from one address at once. The server
reads `NEW_GUESTS_PER_MINUTE` and `CONNECTIONS_PER_IP` to raise those two
limits for test servers (CI and `npm run e2e:all` set both to 200).
Production leaves them unset, so the defaults above apply.

