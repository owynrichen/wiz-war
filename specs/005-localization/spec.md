# Feature Specification: Localization (the whole game in other languages)

**Feature Branch**: `005-localization` (work lands on `main`)
**Created**: 2026-11-27
**Status**: Implemented
**Tracking**: beads epic (see Plan of Work); builds on `specs/004-card-system` (card text by language, FR-004)
**Input**: Owyn: "since we've enabled localization of the cards, can we review and fix up so the whole game can be
localized?"

## Context

Cards can now be drawn in any language (`data/locales/en.json`, `packages/client/src/i18n.ts`, pseudo-locale). The
rest of the game is English text written straight into the code:

- **Client UI**: roughly 150-250 strings in the lobby, waiting room, game screen, prompts, replays, Library, 3D view
  controls, tooltips and accessibility labels (`aria-label`, `title`, `alt`).
- **Engine text shown to players**: 124 log messages (`log(s, type, \`...\`)`), 46 action labels (the buttons and
  prompt options built in `legal.ts` and card implementations) and 61 rule errors (`fail('...')`), all English with
  player and card names spliced in.
- **Server**: error and status messages sent to the client.
- **Data shown to players**: Library summaries, school names, sector and colour names, AI player names.
- **Formatting**: one date uses the browser default; numbers, lists and plurals are built by hand in English.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Play the whole game in another language (Priority: P1)

A player picks a language in the lobby. Every screen, button, prompt, tooltip, log line, error and card is in that
language, with numbers, dates, lists and plurals formatted for it. Other players in the same match can use other
languages; each sees their own.

**Independent Test**: with the pseudo-locale, play a match and open every screen: no English remains (automated scan
of the rendered page for unpseudo'd words, plus the untranslated-strings report), and nothing overflows or clips.

**Acceptance Scenarios**:

1. **Given** a player who chose a language, **When** they reload or come back, **Then** the choice is kept (profile and
   local storage), and `<html lang dir>` match it.
2. **Given** a match with players in two languages, **When** a spell is cast, **Then** each sees the log line in their
   own language with the right names.
3. **Given** a string missing from a language, **Then** English is shown and the string is listed as untranslated.

### User Story 2 - Translators can translate without touching code (Priority: P1)

All player-visible text lives in locale files with stable keys, descriptions for translators, and placeholders for
names and numbers (with plural and gender-neutral forms). A translator adds a file; a check reports missing, extra
and stale keys and placeholder mismatches.

### User Story 3 - Right-to-left and long languages lay out correctly (Priority: P2)

Layouts use logical CSS properties (start/end, not left/right), mirror for RTL languages, and cope with 35% longer
text (pseudo-locale) without clipping, in 2D, 3D labels and drawn cards.

### Edge Cases

- Names inside messages (player names, card names, colours) are placeholders, never concatenated text.
- Plurals: "1 crack" / "3 cracks" via `Intl.PluralRules`, not hand-built "s".
- Logs and replays: events are stored as structured data, so a replay shows in the viewer's current language.
- Server-side text (errors) is sent as codes plus parameters, rendered by the client.
- Accessibility text (screen reader labels, live regions) is translated too.
- The English source stays the canonical text for the server log and tests.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The client MUST render all player-visible text through `t(key, params)` (and the card text functions),
  with ICU-style placeholders, plural and select forms, and English fallback. *Test*: unit tests for formatting,
  plurals and fallback.
- **FR-002**: Locale files MUST hold every UI, log, action, error and card string by key (`data/locales/<lang>.json`
  sections: `ui`, `log`, `action`, `error`, `cards`, `labels`, `traits`, `names`). *Test*: key-sync check (missing,
  extra, placeholder mismatch) in CI.
- **FR-003**: The engine MUST emit log events, action labels and rule errors as structured data (a key plus
  parameters: ids, numbers), keeping its English text for the server log. *Test*: engine tests assert keys and
  params; a test renders every log key in English and pseudo.
- **FR-004**: Numbers, dates, durations and lists MUST use `Intl` formatting for the active language.
- **FR-005**: A language picker MUST be offered in the lobby, saved on the player's profile and locally; `?lang=`
  overrides for testing; `<html lang dir>` follow it.
- **FR-006**: CSS MUST use logical properties so RTL locales mirror correctly. *Test*: an RTL pseudo-locale
  screenshot check.
- **FR-007**: A scan in CI MUST fail when a component contains raw player-visible English (JSX text or text
  attributes outside `t()`), with an allow-list for non-text.

*Constitution-driven*: Testing per FR. Security: locale files are static data; translated strings are rendered as
text (never HTML), so translations can't inject markup. Performance: locale bundles load once per language (lazy for
non-English); formatting cached.

### Key Entities

- **Locale bundle**: per language; sections as FR-002; metadata (tag, name, direction).
- **Message**: key, English source, description for translators, ICU placeholders.
- **Structured event / label / error**: key + params, produced by the engine or server, rendered by the client.

## Success Criteria *(mandatory)*

- **SC-001**: With the pseudo-locale, a scripted full match and every Library section show no untranslated text.
- **SC-002**: The CI scan finds no raw player-visible strings in client components.
- **SC-003**: All engine log, action and error text is keyed; English output is unchanged (snapshot).
- **SC-004**: An RTL pseudo-locale renders mirrored layouts without overlaps.

## Out of Scope

- Producing real translations (the system is ready; translations come later).
- Translating the rules reference and docs (`wiz-war-3e3.4`, separate).

## Plan of Work (beads)

1. Foundation: `t()` with ICU-lite formatting, plurals, Intl helpers, locale sections, language picker, `<html lang
   dir>`, pseudo-locale for UI, key-sync check.
2. Client UI strings migrated, component by component (lobby, waiting room, game, prompts, replays, Library, 3D),
   plus the raw-string scan in CI.
3. Engine: structured log events (`wiz-war-830.7.10`), action labels and rule errors; client renders them.
4. Server messages as codes; data names (schools, colours, sectors, AI names) in locales.
5. RTL: logical CSS properties and an RTL pseudo-locale check.
