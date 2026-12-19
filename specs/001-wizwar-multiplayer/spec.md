# Feature Specification: WizWar - Multiplayer Web

**Feature Branch**: `001-wizwar-multiplayer`  
**Created**: 2026-02-22  
**Status**: Implemented  
**Input**: User description: "I want to build a web-based, multiplayer version of the board game WizWar, 8th edition.  I want to have the art match the style from the board game and the rules should match them too.  The game is 2-4 players, and if there aren't other remote players I want various styles of computer player to play instead."

## User Scenarios & Testing *(mandatory)*

<!--
  IMPORTANT: User stories should be PRIORITIZED as user journeys ordered by importance.
  Each user story/journey must be INDEPENDENTLY TESTABLE - meaning if you implement just ONE of them,
  you should still have a viable MVP (Minimum Viable Product) that delivers value.
  
  Assign priorities (P1, P2, P3, etc.) to each story, where P1 is the most critical.
  Think of each story as a standalone slice of functionality that can be:
  - Developed independently
  - Tested independently
  - Deployed independently
  - Demonstrated to users independently
-->

### User Story 1 - Create & Play Match (Priority: P1)

As a player, I can create or join a 2-4 player match, play turns according to WizWar
8th edition rules, and finish a game so that I can play the full board-game experience
online with remote players or AI opponents.

**Why this priority**: Core product value — a playable match is the minimal viable
experience and proves rules fidelity, networking, and turn resolution.

**Independent Test**: Start or join a match with 2-4 participants (mix of humans
and AI). Execute a complete game session driven by test scripts that exercise the
full rule set; verify final game state matches expected outcome for the scripted
scenario.

**Acceptance Scenarios**:

1. **Given** a player creates a public match, **When** 1–3 other players join,
   **Then** the match starts when the host (or auto-start rule) triggers and turn
   order is established.
2. **Given** insufficient human players, **When** the creator requests AI fill,
   **Then** AI players join and follow configured difficulty/style until humans join.
3. **Given** a complete scripted scenario of moves, **When** the game runs to
   completion, **Then** the final board and player states match the authoritative
   rule-based expected result.

---

### User Story 2 - Art & Theming (Priority: P2)

As a product owner, I want the game's visual style and assets to match the
original board game's aesthetic so the online adaptation feels authentic and
respects the original experience.

**Why this priority**: Important for player adoption and product fidelity; art is
visible and affects perceived quality.

**Independent Test**: Provide an art review checklist and have stakeholders
approve a representative set of screens (lobby, board, cards, avatars). Passes
when art review sign-off is recorded.

**Acceptance Scenarios**:

1. **Given** a set of approved art assets, **When** they are applied to the lobby
   and board, **Then** the art review checklist is completed and signed off by a
   stakeholder.
2. **Given** an artist delivers sprite/asset variants, **When** responsive
   breakpoints are tested, **Then** assets render correctly on common desktop
   viewport sizes without visual regression.

---

### User Story 3 - AI Opponents & Matchmaking (Priority: P3)

As a player who cannot find remote opponents, I can select AI opponents of
different styles (for example: Casual/Random, Tactical, Competitive) so that I
can still play a convincing solo or local multiplayer game.

**Why this priority**: Ensures availability and single-player enjoyment while
providing varying difficulty and playstyles.

**Independent Test**: Launch a match with 1 human and 1–3 AI players and run
automated scenarios verifying AI decision-making patterns match the declared
style (e.g., randomness for Casual; heuristics for Tactical).

**Acceptance Scenarios**:

1. **Given** AI style = Casual, **When** AI takes actions, **Then** its moves show
   non-optimal/random selection and occasional suboptimal play.
2. **Given** AI style = Tactical, **When** AI takes actions, **Then** it follows a
   heuristic prioritizing survival and resource control.
3. **Given** AI style = Competitive, **When** AI plays, **Then** it seeks optimal
   plays using deeper search heuristics (within performance limits).

---

[Add more user stories as needed, each with an assigned priority]

### Edge Cases

- What happens when a player disconnects mid-turn? The game MUST pause and
  allow a reconnect window; if reconnect does not occur, AI takeover or forfeit
  policies apply (documented per-match setting).
- What happens if two players submit conflicting simultaneous actions? The
  authoritative server resolves actions according to WizWar turn resolution rules
  and logs a replay for audit.
- How does the system handle network partitions? Clients detect partition and
  switch to observers-only view until connectivity restores or AI takeover occurs.

## Requirements *(mandatory)*

## Requirements *(mandatory)*

<!--
  ACTION REQUIRED: The content in this section represents placeholders.
  Fill them out with the right functional requirements.
-->


### Functional Requirements

- **FR-001**: System MUST allow a user to create or join a 2–4 player match and
  play to completion following WizWar 8th edition rules.
- **FR-002**: System MUST allow a match to be populated with AI opponents when
  insufficient human players are available; AI styles MUST be selectable by the
  match creator.
- **FR-003**: System MUST present game state to all connected players in a
  consistent, authoritative manner; the server is the source of truth for game
  state and rule enforcement.
- **FR-004**: System MUST provide an art review/approval workflow where art
  assets are reviewed and approved prior to release (art sign-off recorded).
- **FR-005**: System MUST support reconnection and AI takeover policies for
  disconnected players; these policies MUST be configurable per match.
- **FR-006**: System MUST include automated test suites that validate rules
  fidelity against a representative set of canonical game scenarios.
- **FR-007**: System MUST log game actions and produce a replayable transcript
  for dispute resolution and QA test validation.

*Constitution-driven requirements*:

- Testing: Each functional requirement MUST include an associated test case in
  the spec. Tests should be runnable locally and documented under the "Independent
  Test" sections of user stories.
- Security: Any requirement that deals with authentication, data storage, or
  external integrations MUST list security controls, data classification, and a
  required security review step.
- Performance: For the primary interactive flows, server-side p95 action latency
  MUST be documented (target: p95 < 300ms) and load/benchmarking expectations
  included in the plan.

*Example of marking unclear requirements:*

- **FR-006**: System MUST authenticate users via [NEEDS CLARIFICATION: auth method not specified - email/password, SSO, OAuth?]
- **FR-007**: System MUST retain user data for [NEEDS CLARIFICATION: retention period not specified]


### Key Entities *(include if feature involves data)*

- **Player**: Represents a participant (human or AI). Key attributes: display
  name, optional account id, AI style (if AI), connection status.
- **Match**: Lobby and configuration for a single game instance. Key attributes:
  match id, max players (2-4), rules variant, art/theme id, AI fill policy, status.
- **GameState**: Authoritative snapshot of board, player pieces, spells, turn
  order, timers, and logs of prior actions.
- **Asset**: Visual assets used for board, cards, avatars; includes metadata for
  art review approval and licensing notes.
- **ReplayLog**: Sequential record of moves and events for the match used for
  QA and dispute resolution.

## Success Criteria *(mandatory)*

<!--
  ACTION REQUIRED: Define measurable success criteria.
  These must be technology-agnostic and measurable.
-->

### Measurable Outcomes

- **SC-001**: A full game (2–4 players) can be played from start to finish using
  the implemented rule engine in an unattended test script; scripted scenario
  outputs must match expected canonical results for at least 10 representative
  scenarios (pass rate 100%).
- **SC-002**: When hosting a standard match, interactive action latency (time
  between player action and authoritative state update observed by other players)
  has p95 < 300ms under a simulated baseline load (single match with up to 4
  connected clients on typical cloud instance used in plan).
- **SC-003**: AI players demonstrate distinct behavior profiles (Casual,
  Tactical, Competitive) as measured by a small behavior test suite (e.g., move
  selection distribution matches expected heuristics) with >= 80% classification
  accuracy against expected labels.
- **SC-004**: Art review: the initial art pass is approved by product/art
  stakeholders using an explicit checklist; approval captured in the asset
  metadata for release.
- **SC-005**: Match availability: when no remote human players are found within
  2 minutes of match creation, AI fill is available and match starts automatically
  if configured by creator.

## Assumptions

- This project has rights to use or adapt the original WizWar 8th edition rules
  and art. If not, legal/licensing steps will be required (see Clarifications).
- Initial scope focuses on desktop web browsers; mobile support is optional and
  will be handled in subsequent iterations.
- Authentication and persistent accounts are optional for MVP; guest play is
  supported. (See Clarifications for account model decision.)

## Rules Engine: Scope & Objectives

Objective: Implement a canonical rules engine that enforces WizWar 8th edition
gameplay for server-authoritative matches. The engine MUST be deterministic,
loggable, and fully covered by automated tests (unit, integration, and
scenario/regression). The engine will consume card/board/asset metadata (from
the public repository) and expose a programmatic interface for match lifecycle
management: lobby creation, turn sequencing, action resolution, AI hooks,
replay generation, and rule validation.

Core responsibilities:

- Parse and validate card and board definitions (metadata derived from the
  downloaded assets at `https://wizwar.net/public/wizwar/`) into canonical
  JSON contract files used by the engine.
- Enforce turn structure and rule priorities (interrupts, counters, reactions).
- Resolve spells, movement, collisions, and other game effects according to
  authoritative rule definitions; all state transitions MUST be fully logged.
- Provide deterministic AI interfaces so AI agents can query legal moves and
  propose actions; AI modules are separate from the rule engine but will use
  the engine's legal-move API for correctness.
- Support reconnection and AI takeover for disconnected players; support
  replay/log export for QA and dispute resolution.

Non-goals for MVP:

- Full client UI rendering (clients will consume engine outputs via API).
- Advanced search-based AI (MVP AI is heuristic-based per prior decision).

## Data & Contract Definitions (high-level)

- CardDefinition: id, name, school, cost, canonical effect description,
  targets, range, duration, image path, licensing/notes.
- BoardDefinition: id, sectors, coordinates, special-tiles, spawn points.
- MatchState: players[], gameState, turnIndex, eventLog[], timers[], randomSeed.
- ActionEnvelope: playerId, actionType, payload, timestamp, signature (for
  authenticated sessions).

Each contract file MUST be JSON-schema validated by the engine before use.

## Testing & Validation Strategy for Rules Engine

- Unit tests: cover individual rule primitives (movement, damage, shielding,
  card resolution, counters) with mocked state.
- Integration tests: run multi-turn scripted scenarios representing canonical
  plays from the rulebook (at least 10 representative scenarios) and compare
  final MatchState to expected outcomes.
- Fuzz/regression tests: random-match generator seeded to reproduce failures
  (engine must be deterministic given seed).
- CI gates: unit + integration + coverage threshold (in constitution) must pass
  before merges are allowed.

## Assets & Licensing

The public archive at `https://wizwar.net/public/wizwar/` contains card and
board images and rule PDFs. Tasks below include importing these assets into a
managed assets area within the repo (or an external asset store) and generating
metadata files that the engine consumes. Legal/licensing review is out-of-scope
for the rules engine tasks but must be performed before public release.


## Clarifications and Decisions

1. Art licensing / assets: Decision — produce new art that matches the original
   WizWar 8th edition style while ensuring game elements (icons, card layouts,
   board geography, and rule text) match the original game's semantics exactly.
   Rationale: this avoids licensing risk for original illustrations while
   preserving visual fidelity and exact rule presentation.

2. Authentication model: Decision — guest play is acceptable for the MVP. Guest
   identities are ephemeral but must support optional account linking in later
   iterations. Rationale: lowers friction for rapid matchmaking and playtesting.

3. AI complexity: Decision — use the default set: Casual, Tactical, Competitive.
   MVP AI will be heuristic-based (deterministic heuristics with limited search)
   to balance play quality and performance. Rationale: provides distinct play
   styles without the complexity and compute cost of full search-based agents.

---

If these clarifications are not answered within planning, sensible defaults in
Assumptions will be used and documented in the plan.
