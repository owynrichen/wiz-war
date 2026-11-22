# Research: Wizard Appearance Picker

## 1. Where the look lives

- **Decision**: on the guest profile (`Guest.look`), copied to the lobby seat on join, and into
  `MatchConfig.players[i].look` at match start.
- **Rationale**: the spec makes the look a profile preference like the name. The engine config is the single
  source for game state, views and replays (`ReplayRecord.config`), so putting the look there gives FR-007
  and FR-009 for free and keeps restores deterministic.
- **Alternatives**: a separate `looks` map on the match summary (needs its own replay field and plumbing);
  client-only localStorage (others can't see it).

## 2. Shared option list and validation

- **Decision**: `data/art/wizard-kit.json` stays the single list; a new engine module `look.ts` imports it
  and exports `LOOK_SLOTS`, `LOOK_OPTIONS`, `isValidLook`, `sanitizeLook`, `defaultLook(seed)` and
  `randomLook(rng)`. The client's `wizardLook.ts` re-exports these and keeps the part-name helpers.
- **Rationale**: the engine already imports data JSON (art manifest), is used by server and client, and is
  covered by tests. `check-models.mjs` already verifies the model has every listed part.
- **Alternatives**: duplicating the list in server and client (drift risk).

## 3. Defaults

- **Decision**: humans: `defaultLook(guestId)`; AI seats: `defaultLook(`${seed}:${seatIndex}`)`. The FNV-1a hash
  from `wizardLook.ts` moves to the engine unchanged.
- **Rationale**: stable per identity (FR-005) and per match for AI (FR-008), deterministic for restores.
  Existing stored matches without looks fall back to the same function client-side.

## 4. Invalid or outdated saved looks

- **Decision**: `setLook` rejects anything not exactly valid (error, previous kept). When a saved look later
  contains an option that no longer exists, `sanitizeLook` replaces just that slot with the default for the
  player's identity, at join and at start.
- **Rationale**: FR-006 and the edge case "unknown parts are replaced per slot".

## 5. Picker preview cost

- **Decision**: `LookPicker` is a lazily imported chunk with its own small `<Canvas>`, reusing `Model`
  (`parts`, `tint`, idle clip). Respects reduced motion (no auto-rotate; the model's idle still shows the end
  pose rule already handled by animation code).
- **Rationale**: lobby bundle budget and SC-005. The wizard model is already cached by the browser after the
  first view thanks to `?v=` revs.

## 6. Waiting-room updates

- **Decision**: when a guest in a lobby-status match changes their look, update their seat and broadcast the
  match summary (the existing `match` message), which carries `seats[].look`.
- **Rationale**: reuses the existing broadcast; FR-010 / SC-004.
