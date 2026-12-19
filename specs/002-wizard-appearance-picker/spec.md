# Feature Specification: Wizard Appearance Picker

**Feature Branch**: `002-wizard-appearance-picker`
**Created**: 2026-11-21
**Status**: Implemented
**Tracking**: beads `wiz-war-8ew.21` (parent epic `wiz-war-8ew`)
**Input**: User description: "Wizard appearance picker: before a match starts, each player chooses their wizard miniature's body, hat, robe and held prop, with a live 3D preview and a Randomise button"

## Context

The 3D view shows each wizard as a painted tabletop miniature built from interchangeable parts: a body (male or
female), a hat (pointed, floppy or mushroom), a robe (long, cloak or belted) and a held prop (staff, lantern
staff, flame or spellbook). Today every player gets a look derived from their player identity, and nobody can
choose. This feature lets players choose how their own miniature looks, the way they already choose their
display name.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Choose my wizard's look (Priority: P1)

Before joining or creating a match, a player opens an appearance picker next to their name in the lobby. They
pick one option for each part (body, hat, robe, prop) and see their miniature update straight away in a live
3D preview, in their player colour, playing its idle animation. Their choice is remembered for future visits
and matches, like their name.

**Why this priority**: This is the feature. Without it there is nothing to show other players.

**Independent Test**: Open the lobby, change each part, reload the page: the preview and the saved choice
match the last selection.

**Acceptance Scenarios**:

1. **Given** a player in the lobby, **When** they choose "female", "mushroom", "cloak" and "lantern", **Then**
   the preview shows exactly those parts on the miniature within a moment of each click.
2. **Given** a player who chose a look and then closed the browser, **When** they return to the lobby with the
   same identity, **Then** their chosen look is shown and selected.
3. **Given** a player who has never chosen, **When** they open the picker, **Then** it shows the stable default
   look the game already gives them, so nothing changes unless they act.

---

### User Story 2 - Everyone sees each wizard's chosen look in the match (Priority: P1)

When a match starts, each human player's chosen look is fixed for that match. Every participant sees every
wizard with its owner's chosen parts in the 3D view, including in replays of that match.

**Why this priority**: A look nobody else sees has little value; showing it is what makes it worth choosing.

**Independent Test**: Two players with different looks start a match together; each sees the other's
miniature with the other's choices, in their own client.

**Acceptance Scenarios**:

1. **Given** two players with different looks in the same waiting room, **When** the match starts, **Then** both
   clients show each wizard with its owner's parts.
2. **Given** a match in progress, **When** a player changes their look in another tab, **Then** the running
   match keeps the look it started with; the new look applies to their next match.
3. **Given** a finished match, **When** anyone opens its replay, **Then** the wizards appear with the looks they
   had in that match.

---

### User Story 3 - Randomise (Priority: P2)

A player who doesn't want to choose part by part presses a Randomise button and gets a random valid
combination, which they can keep, tweak, or randomise again.

**Why this priority**: Quick to build and makes the picker fun, but the feature works without it.

**Independent Test**: Press Randomise repeatedly; each result is a valid combination, the preview follows it,
and the last one is saved.

**Acceptance Scenarios**:

1. **Given** the picker, **When** the player presses Randomise, **Then** every part is set to a valid option and
   the preview updates.
2. **Given** a randomised look, **When** the player changes one part, **Then** only that part changes.

---

### User Story 4 - Change my look in the waiting room (Priority: P3)

A player who has already joined a match that hasn't started can still open the picker from the waiting room,
and other players in the room see the change.

**Why this priority**: Convenient, but players can already choose in the lobby before joining.

**Independent Test**: Two players in a waiting room; one changes their look; the other sees it update before
the match starts.

**Acceptance Scenarios**:

1. **Given** two players in a waiting room, **When** one changes their hat, **Then** the other player's waiting
   room shows the new look within 2 seconds.

### Edge Cases

- **AI opponents** don't choose: each gets a stable random look, which stays the same for the whole match and
  in its replay.
- **Unknown or invalid parts** (an old saved choice for a part that no longer exists, or a tampered request)
  are rejected or replaced per slot by the default option for that slot; a match never shows a wizard with a
  missing or doubled part.
- **New parts added later** don't change anyone's existing choices; players who never chose keep their stable
  default.
- **Two players with the same look** are allowed; player colours still tell them apart.
- **Players without 3D** (2D view, reduced motion): looks are purely cosmetic and change nothing in the 2D
  view or the rules. The picker preview respects reduced motion (no animation).
- **Transformed forms** (Golem, Slime, Mist and so on) replace the wizard model while active; the chosen look
  returns when the form ends.
- **The 3D preview can't load** (old device, WebGL unavailable): the picker still works as a list of options
  with text labels, without the preview.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Players MUST be able to choose exactly one option for each appearance part: body, hat, robe and
  held prop. The available options are the ones the wizard model provides.
  *Test*: picker lists every option per part; selecting each updates the choice.
- **FR-002**: The picker MUST show a live 3D preview of the player's miniature in their player colour that
  updates when any part changes, and MUST be usable by keyboard and screen reader (labelled groups of options,
  current choice announced).
  *Test*: automated UI test changes each part via keyboard and checks the selected state and preview label.
- **FR-003**: The picker MUST offer a Randomise action producing a valid combination.
  *Test*: 50 randomisations all produce valid combinations.
- **FR-004**: A player's choice MUST be remembered for their identity across sessions, like their display name.
  *Test*: choose, reconnect, choice restored.
- **FR-005**: Until a player chooses, they MUST get a stable default look derived from their identity (the
  look the game shows today).
  *Test*: same identity gives the same default across reloads.
- **FR-006**: The server MUST validate every choice against the available options and MUST reject invalid
  choices with a clear message, leaving the previous choice unchanged.
  *Test*: sending an unknown hat returns an error and the stored look is unchanged.
- **FR-007**: When a match starts, each seat's look MUST be fixed for that match and sent to every participant;
  changes made afterwards MUST NOT affect that match.
  *Test*: change look mid-match; other clients keep the start-of-match look.
- **FR-008**: AI seats MUST get a stable random look per match.
  *Test*: AI seat looks are identical on every client and in the replay.
- **FR-009**: Replays MUST show the looks each wizard had in the recorded match.
  *Test*: replay of a match with chosen looks shows them.
- **FR-010**: Players in a waiting room MUST be able to change their look until the match starts, and others in
  the room MUST see the change.
  *Test*: change in waiting room propagates to another client before start.
- **FR-011**: Looks MUST NOT affect rules, the 2D view, or hidden information.
  *Test*: game state and legal actions are identical with any looks.

*Constitution-driven requirements*:

- **Testing**: every requirement above names its test; engine/server tests and an end-to-end picker test must
  run locally and in CI.
- **Security**: a look is low-sensitivity cosmetic player data stored with the player's profile. Controls:
  server-side validation against a fixed list (FR-006), size limits on the message, the existing per-connection
  rate limiting, and no free text. Security review step: confirm the new message type is covered by the
  existing message validation and rate limits before merge.
- **Performance**: choosing a look must not add noticeable delay: the preview updates within 200 ms of a click
  on a typical laptop (p95), and the look adds under 100 bytes per seat to match state.

### Key Entities

- **Wizard look**: one chosen option per appearance part (body, hat, robe, prop). Belongs to a player identity
  (their saved preference) and is copied onto each seat of a match when it starts.
- **Appearance options**: the list of parts and their options the wizard model provides; shared by the picker,
  the server's validation and the 3D view.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A player can choose a complete look in under 30 seconds from opening the picker.
- **SC-002**: 100% of wizards in a started match show their owner's chosen look on every participant's 3D view
  and in the replay.
- **SC-003**: No invalid combination ever appears in a match (0 occurrences across the automated test suite and
  soak tests).
- **SC-004**: A change made in a waiting room reaches the other players in the room within 2 seconds.
- **SC-005**: Pages load no slower than before the feature for players who never open the picker (lobby
  load time within 5% of today).

## Assumptions

- Looks are part of a player's profile (like the display name), not chosen per match; the profile look is
  copied into a match at start.
- The picker lives in the lobby beside the name field, with a shortcut from the waiting room.
- Player colour is still assigned by seat, not chosen in this picker.
- Hair colour and further parts are out of scope; adding new options later needs no change to the picker.
- Transformed forms are separate models and out of scope for the picker.

## Dependencies

- The wizard model kit with named parts and the client support for showing one option per part (done:
  `wiz-war-8ew.18`, `.19`, `.20`).
