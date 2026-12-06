# Feature Specification: Hold play for the table, and catch up on missed moves

**Feature Branch**: `010-table-ready-catch-up` · **Beads**: `wiz-war-19o` (follows `wiz-war-779`) · **Created**: 2026-12-06

## User Scenarios

### Story 1 - Single player waits for my table (P1)

Playing alone against computer wizards (or a tutorial), nothing happens while "Preparing the table" shows: no
computer turns, no clocks, no scripted tutorial moves. Play starts when my table is ready, or after 60 s at most.
The same happens after I reconnect.

**Acceptance**: with slow-loading models and a computer player moving first, its first move arrives only after my
client reports its table ready (e2e `solo-wait.mjs`; unit tests in `timer.test.ts`).

### Story 2 - Catching up after loading late or reconnecting (P1)

In a match with other humans, play goes on while my table loads or while I'm away. When my table is ready I see the
moves I missed replayed quickly on the board, with a progress banner and a Skip button; under reduced motion they
are skipped at once. A summary says how many moves I missed, and those entries are marked in the chronicle. My own
turn clock waits until I've caught up (30 s at most).

**Acceptance**: a late joiner gets the catch-up replay, the banner, the summary and marked chronicle entries (e2e
`catch-up.mjs`); the server sends one view per missed move and holds the player's clock until `caughtUp` or the
limit (`timer.test.ts`).

## Requirements

- **FR-001**: With one human seat, AI seats take no step while that human's table loads (`ready`, `LOAD_TIMEOUT_MS`).
- **FR-002**: Tutorials hold their scripted wizards until the board reports ready (60 s at most).
- **FR-003**: Multiplayer: the server keeps the state each human last saw (at start and on disconnect), sends it
  while they load, then a `catchup` message with their view after each missed move (the last 40).
- **FR-004**: The client replays those views through the normal animation path; skippable; reduced motion skips;
  a summary and unseen chronicle marks follow; screen readers hear one announcement, not every step.
- **FR-005**: The catching-up player's own clock is held until `caughtUp` or `CATCH_UP_LIMIT_MS` (30 s).
- **FR-006**: Every new string is localized (`game.catchUp.*`).
