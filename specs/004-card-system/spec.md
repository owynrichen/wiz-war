# Feature Specification: Card System (data-driven cards, painted frames, translatable text)

**Feature Branch**: `004-card-system` (work lands on `main`)
**Created**: 2026-11-26
**Status**: Approved by Owyn (2026-11-27); implemented
**Tracking**: beads `wiz-war-830.7.7` (planning); builds into `wiz-war-830.7.3` (frames and typesetting) and
`wiz-war-830.7.4` (illustrations); epic `wiz-war-830.7`
**Input**: Owyn: "rebuild the frame itself in a way that new cards can be created, and the text can be translated
to other languages at some point". Decided with Owyn (2026-11-26): cards are drawn **live in the client** from
data; the frame art is **painted layers made with our own pipeline** (Blender staging + ComfyUI, like the boards
and illustrations); the current rules **wording is kept** for now (rewriting is a licensing decision,
`wiz-war-830.3`); **English ships first**, with translation support built in and proven with a pseudo-locale.

## Context

The game shows the 120 card definitions (91 unique faces, 156 cards in the base deck) as scans of the printed
cards (`assets/cards/<School>/<Name>.png`, 670 x 1052), in three places: the hand and card previews
(`Game.tsx`), the cards in play on the 3D table (`Board3D.tsx`, as textures) and the Library. A scan bakes in the
frame, the illustration and the English text, so nothing can be changed, translated or added without new art for
the whole card.

The card data already holds what a frame shows: `name`, `school`, `type` (attack, counter, neutral, item, energy),
`range` (caster, adjacent, LOS, anywhere, or none), `traits` (12 kinds), `duration` (instant, temporary,
permanent, or none), `energyValue`, and the rules `text` (up to about 570 characters). Some cards show two range
icons (noted in `notes` today, for example Golem Form: caster + LOS).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Cards drawn from data look like the printed cards, crisp at any size (Priority: P1)

A player sees their hand, previews and cards in play drawn by the game: a painted parchment frame with the school's
seal and colour, the type, range and duration icons, the title, traits, rules text and energy value, around the
card's painted illustration. They are readable at the hand's 112 px width and crisp in the 1.6x preview and on the
3D table.

**Why this priority**: it replaces the scans and is what every other story builds on.

**Independent Test**: render every card in the Library and a game hand; snapshot tests compare a reference set; an
automated check confirms every card's text fits its box.

**Acceptance Scenarios**:

1. **Given** any card definition, **When** it is drawn, **Then** its frame matches its type and school, its icons
   match its range(s), duration and type, and its text comes from the card data.
2. **Given** the hand at 112 px per card, **When** a player reads it, **Then** the title and energy value are legible
   and the type/range icons are distinguishable; the rules text is legible in the 1.6x preview.
3. **Given** a card without an approved illustration yet, **When** it is drawn, **Then** a placeholder illustration
   (school-coloured painted panel) is shown, never the scan's frame.

---

### User Story 2 - A designer adds a new card by adding data (Priority: P1)

A designer (or an expansion, `wiz-war-pjh`) adds a card definition to `data/cards` with its fields, an
illustration id, and its rules text; the card appears correctly framed everywhere with no image work beyond its
illustration.

**Independent Test**: add a test card to a fixture school; it renders, fits, and is listed in the Library.

**Acceptance Scenarios**:

1. **Given** a new card definition with all required fields, **When** the game loads, **Then** it is drawn with the
   right frame, icons and text, and a validator reports any missing or invalid field.
2. **Given** rules text too long for its box, **When** the card checker runs, **Then** it reports the card and the
   overflow, in every shipped locale.

---

### User Story 3 - Card text can be translated (Priority: P2)

A translator provides a locale file with each card's name, traits and rules text (and the UI words a card uses:
type, range, duration labels). Players choosing that language see translated cards; missing strings fall back to
English. Numbers and card names inside rules text are placeholders, so translations stay consistent with the data.

**Independent Test**: the pseudo-locale (every string lengthened by ~35% and accented) renders every card without
overflow and with no untranslated English.

**Acceptance Scenarios**:

1. **Given** the pseudo-locale, **When** every card is drawn, **Then** every text fits its box (auto-fit may step the
   font size down within limits) and every visible word is from the locale.
2. **Given** a locale missing a card's text, **When** it is drawn, **Then** English is shown for that card and the
   checker lists it as untranslated.
3. **Given** a right-to-left or CJK locale in future, **Then** the layout and fonts support it (fonts chosen with
   wide script coverage; text direction from the locale).

---

### User Story 4 - Painted frame layers from our pipeline (Priority: P2)

The frame pieces (parchment body, title bar, rules box, borders, school seals, type/range/duration icons, energy
badge) are painted with the Blender + ComfyUI pipeline as separate layers, stored as assets, and composited by the
client; each school's accent recolours the seal and trim.

**Independent Test**: the Library shows each frame type with each school; the art manifest lists each layer with a
review status.

### User Story 5 - Create and edit cards in the app (Priority: P4, after the rest)

A designer opens a card editor in the app: they fill in the card's fields (name, school, type and type icons,
range icons, traits, duration, energy value, rules text with inline icons, copies) and see the card drawn live
beside the form, in any language, with the fit check and the schema validator reporting problems as they type.
They choose its illustration (an existing painting, or a new one queued through the art pipeline from a scene
description) and save the card to a draft set, export it as card data (JSON for `data/cards`, plus its English
locale strings), or open it for review.

**Why this priority**: it makes new cards and expansions easy to author, but the game needs the data-driven cards
themselves first.

**Note on rules**: a card's rules are engine code (card implementations in `packages/engine/src/cards`). The first
version is a design tool: drafts are drawn, validated and exported, and can be played only when they reuse an
existing card's implementation (a re-skin or a variant with different numbers). Authoring new rules from the editor
(a library of reusable effect building blocks) is later work.

**Independent Test**: create a card in the editor, see it drawn and validated live, export it, add the export to
`data/cards` in a test fixture, and the card renders everywhere like any other.

**Acceptance Scenarios**:

1. **Given** the editor, **When** a field is invalid or the text overflows, **Then** the problem is shown beside the
   field and in the live card.
2. **Given** a finished draft, **When** it is exported, **Then** the card data passes `validateCard` and the locale
   strings use placeholders for inline icons.

### Edge Cases

- Cards with two ranges, no range, no duration, or no energy value (energy cards show their value large instead).
- Very long rules text (the longest is ~570 characters); auto-fit has a minimum size, below which the checker fails.
- Inline symbols in rules text (energy, damage types, icons) and emphasis (traits, keywords).
- Hidden information: face-down cards (opponents' hands, the deck) show the card back, never a face.
- Performance: a full hand, the 3D table's cards in play and the Library grid render without jank; the 3D table uses
  rendered textures, cached per card and locale.
- Cards in the log and in prompts use the localised name.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Cards MUST be drawn live in the client from card data + frame layers + illustration (no baked text).
  *Test*: snapshot tests of a reference set of cards (one per type x a few schools) in the 2D views.
- **FR-002**: The card data schema MUST be documented and validated (required fields, enums, illustration id,
  ranges as a list). *Test*: schema validation over `data/cards` in the engine tests.
- **FR-003**: Text MUST be typeset with auto-fit (font size steps with a minimum), proper line breaking per locale,
  inline icons, and emphasis for traits/keywords. *Test*: a fit checker run in CI for every card x locale.
- **FR-004**: All card-visible text MUST come from locale files keyed by card id (name, traits, rules text) and
  shared keys (labels), with English fallback and placeholders for numbers and card names. *Test*: pseudo-locale run
  with zero overflows and zero untranslated strings.
- **FR-005**: Frame layers MUST be produced by scripts in the repo (Blender staging + ComfyUI workflows, committed per
  docs/art-pipeline.md), listed in the art manifest with review status, and recoloured per school by the client.
- **FR-006**: The 3D table MUST show the same card faces (rendered to textures from the same component, cached).
- **FR-007**: Card illustrations MUST contain no text; the illustration window is 670 x 357 (1.88:1) at the card's
  native size.
- **FR-008**: The engine's rules and the log MUST NOT depend on display text (they use ids); display text is
  resolved in the client.

*Constitution-driven*:

- Testing: as listed per FR.
- Security: locale files and card data are static, served like other data; N/A otherwise.
- Performance: drawing a hand of 10 cards in under 16 ms after fonts and layers load; Library grid of 120 cards
  scrolls smoothly; 3D card textures cached per card and locale.

### Key Entities

- **Card definition**: id, school, type, range(s), traits, duration, energy value, illustration id, copies; display
  text lives in locales.
- **Locale bundle**: per language, card strings keyed by card id plus shared labels; placeholders `{n}`, `{card}`.
- **Frame layer**: a painted image (body, title bar, text box, border, seal, icon) with its slot and how it is
  tinted.
- **Illustration**: the painted art for a card (from the card illustration pipeline), referenced by id.

## Success Criteria *(mandatory)*

- **SC-001**: All 120 card definitions render from data with no scan pixels, in the hand, previews, 3D table and
  Library.
- **SC-002**: The fit checker passes for English and the pseudo-locale for every card.
- **SC-003**: A new test card added as data only renders correctly everywhere.
- **SC-004**: Frame layers and illustrations are approved by Owyn in the art manifest.

## Out of Scope

- Rewriting the rules wording (licensing decision, `wiz-war-830.3`).
- Shipping a second language (the system is ready; translations come later).
- Print-ready export (could be added later from the same component).

## Plan of Work (to become beads tasks)

1. Card data schema + validator; move display text into an English locale bundle (engine and client read names from
   it); pseudo-locale.
2. Card component (SVG/HTML) with placeholder layers: layout, icons, typesetting with auto-fit, inline icons; fit
   checker in CI; snapshot tests.
3. Wire it into the hand, previews, Library and 3D table (texture cache); card back for hidden cards.
4. Paint the frame layers with the pipeline (staging script + workflow), review, approve.
5. Illustrations (`wiz-war-830.7.4`) dropped in as they are approved.
6. Later (P4): the in-app card editor (User Story 5), first as a design and export tool.
