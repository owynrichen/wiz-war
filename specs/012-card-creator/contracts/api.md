# Contracts: Card Creator API (draft)

HTTP, same origin only (like `/api/client-errors`), guest token in `Authorization: Bearer`.

| Method and path | Body / result | Limits |
|---|---|---|
| `POST /api/packs` | `CustomPack` (no author/code) → `{ code, hash, author }`; same hash returns the existing code | body ≤ 64 KiB; 10/hour and 30/day per guest, 30/hour per IP; server re-validates schema, limits and text filters (`pack.rejected` with a reason key) |
| `GET /api/packs/:code` | → `CustomPack` with `author`, `code`, `createdAt` (404 hidden or unknown) | 120/min per IP; touches `lastUsedAt` at most daily |
| `DELETE /api/packs/:code` | author's own (same guest) → 204, soft delete, logged | matches and replays keep their embedded copy |
| `POST /api/packs/:code/restore` | author (same guest) or moderator → 204 | logged |
| `POST /api/packs/:code/report` | `{ reason: 'offensive' \| 'spam' \| 'broken' \| 'other', comment? ≤ 500 }` | 5/hour per guest; goes to the report store, category `pack`, and on to ntfy/GitHub issues like problem reports |
| `GET /api/admin/packs`; `POST /api/admin/packs/:code/{hide,unhide,delete,restore,promote,unpromote}` | moderator only (reports token); promote keeps the pack indefinitely | logged |

WebSocket: `configure.patch.settings.customCards = { code, mode, replaces? }` (a code, never the pack: socket payload
is 16 KiB). The server fetches the pack from its store, embeds `{ pack, hash, mode }` in the match at configure time,
and includes `customCards: { code, name, count, author, warnings }` in the lobby `matches` list. `GET
/api/matches/:id/cards` returns the embedded pack for the pre-join preview. As built: clients fetch `GET /api/matches/:id/cards` once per match (the pack, ids scoped to the match) and install it
before drawing the table; no pack travels in `state` messages.

Codes: `WW-` + 8 Crockford base32 chars (40 bits) from a random source, not the hash (hashes would let anyone test
whether a given pack was published).
