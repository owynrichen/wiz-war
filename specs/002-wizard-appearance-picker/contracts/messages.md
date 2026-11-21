# Contracts: WebSocket messages

All messages are JSON over the existing WebSocket. Only additions are listed.

## Client → server

### `look`

```json
{ "t": "look", "look": { "body": "female", "hat": "mushroom", "robe": "cloak", "prop": "lantern" } }
```

- Requires an authenticated guest.
- Valid: exactly the four slots, each a known option. The guest's look is saved and persisted.
- If the guest sits in a match that is still in the lobby, their seat's look updates and the match summary
  is re-broadcast to everyone in it.
- Invalid: `{ "t": "error", "message": "Unknown appearance option" }`; the stored look is unchanged.

## Server → client

### `welcome` (extended)

```json
{ "t": "welcome", "guestId": "…", "token": "…", "name": "Owyn", "look": { "body": "male", "hat": "pointed", "robe": "long", "prop": "staff" } }
```

`look` is the guest's chosen look, or their default when they never chose (`chosen: false` is implied by the
absent `lookChosen` flag). Sent on connect and after `rename` / `look`.

### `match` / `lobby` (extended)

`seats[]` entries for humans and AI gain `look` (lobby: the current choice; playing/finished: the look frozen
at start).

### Game views

`view.players[i].look` carries each wizard's look for the match (from the engine config). Older matches and
replays without it: clients fall back to `defaultLook(playerId)`.
