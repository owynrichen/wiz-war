# Authentication and authorization

See also [../security.md](../security.md).

## Identity: anonymous guests

There are no accounts. A guest is created by the server on first contact (`MatchManager.resolveGuest`):

- `id`: `g-` plus 8 hex characters, shown to other clients (host id, seat guest ids).
- `token`: a random UUID, the only credential. Sent to the client in `welcome` and kept in `localStorage`.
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
  known -- no --> rate{new guests from IP<br/>this minute ≤ 10?}
  rate -- no --> err[error: too many new players]
  rate -- yes --> create[create guest, send token] --> bind
```

- Authentication is per connection: every other message before `auth` is rejected (`server.authenticate-first`).
- A guest can have several sockets (tabs); all get the same messages.
- Tokens don't expire or rotate, and are sent over the WebSocket only (TLS in production via Caddy).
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
| Lobby list | Anyone, over HTTP `/api/matches` and the `lobby` message | `server.ts` |
| Look and language | Own guest only; validated against known options / language-tag pattern | `setLook`, `setLang` |

Host rights move to another seated human when the host leaves a lobby (`reassignHost`).

## Input validation and abuse limits

- Every `action` goes through `validateAction` (`security.ts`): known types only, ids match
  `^[A-Za-z0-9_-]{1,64}$`, bounded lists and numbers, `params` ≤ 2000 bytes and depth ≤ 4.
- Names via `cleanName`: control and bidi characters removed, at most 24 characters.
- Per connection: 20 messages/s, burst 40; closed after 100 dropped messages. Max payload 16 KiB. Heartbeat
  every 30 s terminates dead sockets.

## Gaps and future work

- Optional accounts (`wiz-war-s4v.5`) and moving guest tokens to them.
- Token expiry and rotation; a way to revoke a token.
- Admin operations (close a match, ban an IP or guest) — none exist today.
- `/api/matches` exposes guest ids and names of every listed match to anyone.
