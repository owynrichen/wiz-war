# Data Model: Wizard Appearance Picker

## WizardLook

| Field | Type | Rule |
|---|---|---|
| `body` | string | one of `wizard-kit.json` `slots.body` |
| `hat` | string | one of `slots.hat` |
| `robe` | string | one of `slots.robe` |
| `prop` | string | one of `slots.prop` |

Exactly these four keys; no others. Serialized size ≈ 60 bytes.

## Where it appears

| Holder | Field | Lifetime |
|---|---|---|
| Guest profile (server, persisted with guests) | `look?: WizardLook` | until changed; absent = never chosen |
| Lobby seat (human) | `look: WizardLook` | copied from the guest on join; updated while the match is in the lobby |
| `MatchConfig.players[i]` | `look?: WizardLook` | fixed at match start; stored with the match and in replays |
| `PlayerState` / `GameView` player | `look?: WizardLook` | copied from config at setup; read-only for the game |

## Rules

- Valid look: all four slots present, each value in that slot's option list (`isValidLook`).
- Default for an identity: `defaultLook(seed)`: stable hash of the seed picks one option per slot.
- Sanitize: each invalid or missing slot is replaced by that slot of `defaultLook(seed)`.
- Human seat at start: `sanitizeLook(guest.look ?? defaultLook(guestId), guestId)`.
- AI seat at start: `defaultLook(`${seed}:${index}`)`.
- The look never influences rules, legal actions, hidden information or the 2D view.

## State transitions

```text
profile: none --choose--> chosen --choose--> chosen'
seat (lobby): copy of profile --profile changes--> updated copy
seat (start): copy --frozen into MatchConfig--> immutable for that match
```
