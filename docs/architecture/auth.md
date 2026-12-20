# Authentication and authorization

Last reviewed: 2026-12-20

See also [../security.md](../security.md).

## Identity: anonymous guests

There are no accounts. A guest is created by the server on first contact (`MatchManager.resolveGuest`):

- `id`: `g-` plus 8 hex characters, shown to other clients (host id, seat guest ids).
- `token`: a random UUID, the only credential. Sent to the client in `welcome` and kept in `localStorage`.
  `tokenIssuedAt` records when it was issued (see [Token lifetime](#token-lifetime)).
- `name`, `look`, `lang`: profile fields, saved with the guest in `guests.json`.

Guests are purged by `FileStore.load` when not seen for `RETENTION_DAYS` (default 30) and not in a live match.

## Authentication

```mermaid
flowchart LR
  ws[WebSocket opened] --> origin{Origin same host<br/>or in ALLOWED_ORIGINS?}
  origin -- no --> r403[403]
  origin -- yes --> conns{connections from IP<br/>< CONNECTIONS_PER_IP?}
  conns -- no --> r429[429]
  conns -- yes --> auth[first message must be auth]
  auth --> known{token known?}
  known -- yes --> bind[bind socket to guest]
  known -- "yes, issued > 1 day ago" --> rotate[issue a new token<br/>old one valid 10 min] --> bind
  known -- "no / expired" --> rate{new guests from IP<br/>this minute ≤ 10?}
  rate -- no --> err[error: too many new players]
  rate -- yes --> create[create guest, send token] --> bind
```

- Authentication is per connection: every other message before `auth` is rejected (`server.authenticate-first`).
- A guest can have several sockets (tabs); all get the same messages.
- Settings → Privacy → **Reset guest** (`forgetGuest` in `net.ts`) forgets the stored token, name and analytics
  device id, so the next connection is a new guest; **Clear this site's data** empties local and session storage. The
  old guest is left to expire on the server.
- Analytics never sees the guest id or token: it keys players by an HMAC of the guest id with a server secret
  ([observability.md](observability.md#pseudonymous-ids)).
- Tokens are sent over the WebSocket only (TLS in production via Caddy) and never logged.
- Failed sign-ins (unknown or expired token, messages before `auth`) are logged as security events (see
  [observability.md](observability.md#security-events)).

### Token lifetime

`MatchManager.authenticate` (wiz-war-aiv):

| Rule | Default | Option |
|---|---|---|
| Sliding expiry: a token not used for this long stops working (each sign-in and disconnect renews `lastSeen`) | 30 days | `tokenTtlMs` |
| Rotation: a token older than this is replaced at the next sign-in; the new one arrives in `welcome` | 1 day | `tokenRotateMs` |
| Grace: after a rotation the previous token still works (other tabs, reconnect races) | 10 minutes | `tokenGraceMs` |
| Revocation: `MatchManager.revoke(guestId)` replaces the token with no grace | — | — |

Re-login is graceful and needs no client code: the client always stores the token from the latest `welcome`, and an
expired or unknown token simply gets a new guest (keeping the name the client sends). The new guest counts against
the new-guests-per-IP limit.

A resume with a known token writes nothing (the guest list is rewritten whole on every save, and resumes are not
rate limited); only a new guest, a rename, a rotation and `lastSeen` (at most once a minute) save it
(wiz-war-nhll.3.2). When a new guest arrives, at most every 10 minutes, guests that are offline and in no live match
are dropped from memory and the file: those whose token expired, and those never set up (no look, no language) unseen
for a week (wiz-war-nhll.3.4). A socket that signs in as a second guest takes the first one offline (wiz-war-nhll.3.1). The last view sent to a guest
(for `state` patches) is dropped when it disconnects, leaves, or its match is forgotten (wiz-war-nhll.3.7; it was
about 13 KB per guest, kept for ever).
- Non-browser clients send no `Origin` and are allowed (`originAllowed`); the token is still required for anything
  beyond the lobby list.

## Authorization

The server is authoritative. Clients send intents; the engine decides.

| Operation | Rule | Enforced in |
|---|---|---|
| Game action | Only the guest seated at `s<i>` acts as `s<i>`; the engine then checks it's that player's decision and legal | `MatchManager.action`, `applyActionMut` |
| Configure seats and settings | Host only, lobby only; settings clamped by `sanitize` | `MatchManager.configure` |
| Start | Host only, lobby only, ≥ 2 players | `MatchManager.start` |
| Spectate | Anyone joining a started or full match; read-only (`viewFor(state, null)`, no actions) | `join`, `broadcast` |
| Hidden information | Each recipient gets `viewFor(state, seat)`: no other hands, deck, RNG, others' choices, trap contents | `engine/src/view.ts` |
| Replay download | Anyone, finished matches only (an unfinished one would reveal the seed) | `replayFor` |
| Lobby list | Anyone, over HTTP `/api/matches` and the `lobby` message. Seat names, kinds and looks only: no guest ids (except the viewer's own seat) and no host id | `MatchManager.summary`, `list(viewer)` |
| Match details (`match` message) | Seated players get guest ids and the host id; spectators get the lobby view | `summary(m, viewer)` |
| Look and language | Own guest only; validated against known options / language-tag pattern | `setLook`, `setLang` |

Host rights move to another seated human when the host leaves a lobby (`reassignHost`).

## Input validation and abuse limits

- Every `action` goes through `validateAction` (`security.ts`): known types only, ids match
  `^[A-Za-z0-9_-]{1,64}$`, bounded lists and numbers, `params` ≤ 2000 bytes and depth ≤ 4.
- Names via `cleanName`: control and bidi characters removed, at most 24 characters.
- Per connection: 20 messages/s, burst 40; closed after 100 dropped messages. Max payload 16 KiB. Heartbeat
  every 30 s terminates dead sockets.
- Matches (wiz-war-39c): at most 10 created per minute per address and per guest (`MATCH_CREATES_PER_MINUTE`,
  `server.creating-matches-too-fast`); a match with AI seats can't start while its host already has 3 AI matches
  running (matches the host left count: the AIs play them out) (`AI_MATCHES_PER_GUEST`, `server.too-many-ai-matches`) or its creating address has 6
  (`AI_MATCHES_PER_IP`, `server.too-many-ai-matches-from-your-address`). The global cap of 500 open matches stays.
- Spectators: at most 40 per match (`MAX_SPECTATORS`, `server.this-match-has-too-many-spectators`); each is sent its own
  view of every move (wiz-war-nhll.3.5).
- Free text from clients (client errors, problem reports, relayed telemetry) is scrubbed by `scrub()` with bounded
  patterns and a 16 KiB input cap: the earlier patterns were quadratic and one long field froze the server
  (wiz-war-nhll.3.6).
- Client error reports (`POST /api/client-errors`): same-origin only, 8 KiB, 10 per address and 300 in total per
  minute.
- Card packs (specs/012-card-creator, `packRoutes.ts`): `POST /api/packs` needs the guest token and the same origin,
  ≤ 68 KiB body (64 KiB pack), 10 an hour and 30 a day per guest and 30 an hour per address; reads (`GET
  /api/packs/:code`, `/api/matches/:id/cards`) 120 a minute per address; pack reports 5 an hour per guest. The server
  validates the pack again (schema, limits, text filter: no links, handles, addresses or blocked words) and answers
  422 with the issues. Moderation (`/api/admin/packs*`) uses the reports token (404 without it). See
  [card-creator.md](card-creator.md).
- Every rejection above is a security event ([observability.md](observability.md#security-events)).

## Gaps and future work

- Optional accounts (`wiz-war-s4v.5`) and moving guest tokens to them.
- Admin operations (close a match, ban an IP or guest, call `revoke`) — no admin surface exists today.
- Seat names stay public in the lobby list (they are the display names players chose for the table).
