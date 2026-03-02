WizWar (8th ed.) Canonical Rules
=================================

Sources (INTERNAL):
- specs/001-wizwar-multiplayer/sources/Wizwar-base-rules.v1.12.pdf
- specs/001-wizwar-multiplayer/sources/Wizwar-bestial-forces-rules.pdf
- specs/001-wizwar-multiplayer/sources/Wizwar-malefic-curses-rules.pdf
- specs/001-wizwar-multiplayer/sources/Wizwar_FAQ_errata_v1.1.pdf

This document collects canonical rules for engine implementation. For each
section we include: (1) a brief canonical interpretation for the engine, and
(2) a citation to the internal PDF source. Verbatim quotes and raw extracted
text are stored under `specs/001-wizwar-multiplayer/sources/` (INTERNAL).

1) Object of the Game / Victory Conditions
- Canonical: A match ends when a player reaches 2 victory points or when only
  one wizard remains alive. Victory points: +1 per enemy wizard killed, +1
  per enemy treasure returned to your home base. The engine must track victory
  points and check win conditions immediately after each state transition.
- Source: Wizwar-base-rules.v1.12.pdf ("Object of the Game" section).

2) Setup
- Canonical: Players select wizard/color, build the board from sector boards
  (choice of side A/B). Each match uses a single combined Magic deck assembled
  from selected schools; players are dealt 5 cards to begin. Life dials start
  at 15. Seeded RNG (match.randomSeed) determines any shuffles and die rolls.
- Implementation notes: provide deterministic shuffle function seeded by
  match.randomSeed and an incrementing generator for reproducible draws.
- Source: Wizwar-base-rules.v1.12.pdf ("Setup" section).

3) Turn Structure & Phases (high level)
- Canonical: The game proceeds in a repeating player-turn order. On a player's
  turn they may perform actions according to the rules (move, cast spells,
  use items, end turn). Interrupts and reactions by other players are allowed
  according to the interrupt/counter rules (see section 5). The engine must
  enforce phase boundaries and provide a legal-move API per-phase.
- Implementation: model Turn -> Phase (e.g., StartOfTurn, Main, EndOfTurn).
- Source: Wizwar-base-rules.v1.12.pdf (Turn structure sections and examples).

4) Action Model & Legal Moves
- Canonical: All player requests are modeled as `ActionEnvelope` objects
  (playerId, actionType, payload). The server validates each action against
  current GameState and rule preconditions. Actions that change state produce
  deterministic state transitions and events logged to the ReplayLog.
- Legal-move API: RuleEngine.listLegalActions(playerId, GameState) -> []
- Source: derived from multiple sections in Wizwar-base-rules.v1.12.pdf.

5) Interrupts, Counters, and Reaction Ordering
- Canonical: When an action is declared that is interruptible, other players
  may declare interrupts/counters during the defined response window. The
  engine resolves interrupts deterministically using the priority rules in
  the rulebook (ownership, initiative, or explicit tiebreakers). All
  interrupts are applied before the original action resolves if they cancel
  or modify it.
- Implementation: implement a ResolutionStack with explicit owner and
  priority metadata; expose clear tie-break rules (ownerPriority by default).
- Source: Wizwar-base-rules.v1.12.pdf (interrupt/counter sections) and
  Wizwar_FAQ_errata_v1.1.pdf for clarifications.

6) Spell/Card Resolution, Targets, Range, Duration
- Canonical: Each card spell maps to an Effect AST (primitive nodes such as
  Move, Damage, Teleport, Spawn, Duration). Casting a spell consumes any cost
  (energy tokens) and pushes its resolution onto the ResolutionStack. Durative
  effects persist on the GameState with explicit expiration conditions.
- Source: card text (cards images OCR) and rulebook sections on spell
  duration and costs.

7) Movement, Collisions, Tile Effects
- Canonical: Movement is atomic per-action; when multiple simultaneous moves
  cause collisions the engine applies collision rules (push, block, shared
  occupancy) from the rulebook. Tile special effects (hazards, portals,
  treasure start squares) are modeled as Tile properties and triggered upon
  entry unless otherwise specified.
- Source: Wizwar-base-rules.v1.12.pdf (movement and board geography).

8) Damage, Shields, Death, Totems/Minions
- Canonical: Damage reduces Life; when Life <= 0 wizard is dead and removed
  from the board. Shields are resolved according to their timing (immediate
  or persistent) and can prevent damage. Totems/minions are entities tracked
  in GameState with own attributes and death triggers.
- Source: Wizwar-base-rules.v1.12.pdf and expansions for totem rules.

9) Deck & Card Mechanics
- Canonical: Decks are shuffled deterministically from match.randomSeed. Draw
  and discard operations are atomic and recorded in the event log. Card text
  on each Magic card is authoritative where it conflicts with general rules.
- Source: Wizwar-base-rules.v1.12.pdf (Deck and Shuffle sections) and the
  "Golden Rule" (card text overrides rules).

10) Victory Conditions & End of Match
- Canonical: Evaluate win conditions after each state change (victory points
  or sole-survivor conditions). Generate MatchEnd event with final state and
  ReplayLog.

Next actions (planned):
- Produce `rule-primitives.md` mapping rulebook concepts to AST nodes and
  include examples from cards.
- Populate `cards.json` canonicalEffectText fields using OCR transcripts and
  manual verification queue for low-confidence entries.
- Author deterministic scenario files in `scenarios/` that reproduce rulebook
  examples and edge-cases.

If you'd like, I will now (1) populate `cards.json` with extracted card text
for medium-confidence transcriptions, (2) write `rule-primitives.md`, and
(3) generate the first batch of scenario tests (3–5). Proceed when ready.
