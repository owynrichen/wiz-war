# Feature Specification: Rules reference and guided first game

**Feature Branch**: `006-rules-reference` (work lands on `main`)
**Created**: 2026-11-28
**Status**: Approved by Owyn (2026-11-28); implemented
**Tracking**: beads `wiz-war-3e3.4` (see Plan of Work); builds on `specs/004-card-system` (card labels and traits)
and `specs/005-localization` (every string through `t()`)
**Input**: beads wiz-war-3e3.4 "In-app rules reference and tutorial: rules reference panel and guided first game."

## Context

New players have no way to learn the rules inside the app. The game enforces them (`packages/engine/src/rules.ts`,
`engine.ts`, `legal.ts`) and only offers legal actions, but nothing explains *why*: why a door will not open, why
there is no attack button on turn one, what "Line of sight" or "Temporary" means on a card.

The reference describes the rules **as this app implements them**, in our own words, not the published rulebook's
text. Facts come from the engine: starting life 15, maximum 20, hand limit 7, starting hand 5, speed 3
(`state.ts`); the turn steps Time passes, Move & Cast, Discard & Draw (`engine.ts` `startTurn`, `advance`); draw up
to 2 (`maxDraw`); one boost per turn (`boost`); one attack per turn and none on a wizard's first turn
(`canAttackNow`); punches for 1 to adjacent wizards in sight (`punchTargets`, `resolvePunch`); doors open for their
owner, a holder, or an unlock (`doorUnlockedFor`); victory points from kills and enemy treasures at home
(`victoryPoints`); optional rules (`OptionalRules` in `types.ts`); card types, ranges, durations and traits
(`data/cards/schools/*.json`, `data/locales/en.json`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Look up a rule (Priority: P1)

A player opens **Rules** from the top bar (any screen, including mid-match) and sees the rules in sections: Overview,
Turn structure, Movement, Walls/doors/portals, Attacks and damage, Spells and counter-spells, Energy and boosting,
Durations and maintained spells, Treasures and victory, Optional rules, Reading a card (types, ranges, durations,
traits). They can search; each section links to related sections and Library entries; each section has its own URL.

**Independent Test**: `packages/client/e2e/rules.mjs` opens the screen, browses, searches, follows links, deep-links.

**Acceptance Scenarios**:

1. **Given** the lobby, **When** the player presses Rules, **Then** the Overview opens at `/rules/overview`.
2. **Given** the Rules screen, **When** the player types "door", **Then** only sections mentioning doors are listed;
   for "xyzzy" a "no rules match" message shows.
3. **Given** a section, **When** the player follows a "See also" link, **Then** that section opens and Back returns.
4. **Given** the Walls section, **When** the player follows the "Door" Library link, **Then** the Library opens on the
   Door; its "Rules: …" link returns to the Walls section.
5. **Given** a URL `/rules/optional`, **When** it is opened directly, **Then** Optional rules shows; an unknown
   section falls back to the Overview.
6. **Given** the pseudo-locale, **When** every section is shown, **Then** no English remains and nothing clips.

### User Story 2 - Help in context during a match (Priority: P1)

Next to the phase name in the game's turn panel, a small "?" opens the section explaining the current phase, over the
game (the match keeps running underneath); Back returns to the board.

**Acceptance Scenarios**:

1. **Given** a match in Move & Cast, **When** the player presses "?", **Then** Turn structure opens over the game.
2. **Given** the rules open over a match, **When** the player presses Back, **Then** the game screen is shown again,
   with no reconnect.

### User Story 3 - Guided first game (Priority: P3, later)

A new player can start a tutorial: a scripted board (fixed seed, one quiet AI opponent, a stacked hand) with step
prompts ("Move two squares east", "Cast Fireball at the dummy", "Discard and draw"), highlights on the squares,
cards and buttons involved, and links into the rules reference. Steps advance when the engine sees the action; the
player can skip or leave at any time.

**Acceptance Scenarios**:

1. **Given** the lobby, **When** the player chooses "Learn to play", **Then** a tutorial match starts with step 1.
2. **Given** a step asking for an action, **When** the player does something else that is legal, **Then** the prompt
   stays (or the step adapts) and nothing breaks.
3. **Given** the final step, **When** it completes, **Then** the player is offered a real match vs AI.

### Edge Cases

- The rules open during a match: the turn timer keeps running (the overlay says nothing about it; the "?" is an aid,
  not a pause).
- Search in another language searches that language's text (accent- and case-insensitive).
- Library links to entries that no longer exist: a unit test fails.
- Engine rules change (other work in progress): the reference text must be updated alongside; the plan lists a
  review checkpoint.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A Rules screen, loaded lazily like the Library, lists the sections above. *Test*: `rules.test.ts`
  (every section has a title and its paragraphs), e2e `rules.mjs`.
- **FR-002**: Rules text is written for this app from what the engine does; it does not copy the published rulebook.
  *Test*: review.
- **FR-003**: Search filters sections by every word of the query over the section title, paragraphs and (for
  Reading a card) the glossary, ignoring case and accents. *Test*: `rules.test.ts` search cases; e2e search.
- **FR-004**: Each section has a URL `/rules/<section>`; unknown sections open the Overview; browser Back/Forward
  work. *Test*: `parseRulesPath` unit test; e2e deep link and Back.
- **FR-005**: Sections cross-link to other sections ("See also") and to Library entries ("In the Library"). *Test*:
  unit test that every link resolves (`findEntry`); e2e follows both.
- **FR-006**: Library entries link back to the rules section that explains them (cards → Reading a card, board →
  Walls, objects → Treasures, table → Attacks). *Test*: e2e.
- **FR-007**: A Rules button in the top bar, on every screen. *Test*: e2e.
- **FR-008**: A "?" next to the phase in the game's turn panel opens the section for that phase over the game.
  *Test*: `sectionForPhase` unit test; e2e.
- **FR-009**: Reading a card lists card types, ranges and durations with their localized labels
  (`label()`), a short meaning each, and the trait names (`traitName()`).
- **FR-010 (localization)**: Every string, rules text included, is a key in `data/locales/en.rules.json`, merged into
  the UI messages in `i18n.ts`; no raw English in components (`rawStrings.test.ts`); the key-sync check includes the
  file (`i18n.test.ts`); the pseudo-locale soak (`e2e/pseudo.mjs`) walks every rules section.
- **FR-011 (tutorial)**: A tutorial match uses a fixed seed and scripted setup built by the engine (no special rules
  in the engine for it). *Test*: engine unit test that the script's actions are legal in order.
- **FR-012 (tutorial)**: Steps are data (`data/tutorial/steps.json`: prompt key, expected action kind, highlight
  targets, rules section), and advance on matching actions. *Test*: unit test per step.
- **FR-013 (tutorial)**: Highlights reuse the board/hand highlight sets used for legal targets. *Test*: e2e.
- **FR-014 (tutorial)**: Skip and leave at any step. *Test*: e2e.
- **FR-015 (tutorial)**: Prompts are localized (`tutorial.*` keys) and pass the pseudo soak.

### Key Entities

- **Rules section**: id, paragraph count, related sections, related Library entries (`packages/client/src/rulesData.ts`).
- **Rules text**: `rules.<section>.title`, `rules.<section>.p<n>`, glossary keys (`data/locales/en.rules.json`).
- **Tutorial step** (later): prompt, expected action, highlights, rules link.

## Success Criteria *(mandatory)*

- **SC-001**: Any rule question from a first game ("why can't I attack?", "how do I win?", "what is line of
  sight?") is answered within two clicks or one search from any screen.
- **SC-002**: The Rules screen, its search, links and the in-game "?" pass `e2e/rules.mjs` in CI.
- **SC-003**: The pseudo-locale soak passes with every rules section included.
- **SC-004** (tutorial): a new player finishes the guided game in under 10 minutes.

## Out of Scope

- The published rulebook text, scans or page references.
- Pausing the turn timer while reading the rules.
- Per-card rulings (the Library shows each card's own text).

## Plan of Work (beads)

Parent: `wiz-war-3e3.4`.

1. `wiz-war-3e3.4.1` Rules reference (US1, US2; FR-001…FR-010): `Rules.tsx`, `rulesData.ts`,
   `data/locales/en.rules.json`, top-bar link and `/rules/` routing in `App.tsx`, "?" in the `Game.tsx` turn
   panel, Library back-links, `test/rules.test.ts`, `e2e/rules.mjs` (in `tools/e2e-all.mjs`), pseudo soak.
   Checkpoint: re-read the text against the engine after the in-flight rules work lands.
2. `wiz-war-3e3.4.2` Guided first game (US3; FR-011…FR-015): step data, tutorial match setup, prompt overlay,
   highlights, e2e.
