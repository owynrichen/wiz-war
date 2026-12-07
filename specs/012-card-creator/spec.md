# Feature Specification: Card Creator

**Feature Branch**: `012-card-creator`
**Created**: 2026-12-07
**Status**: Draft (spec and design only; nothing is built yet)
**Bead**: `wiz-war-830.7.11` (tasks are its children, see [tasks.md](tasks.md))
**Input**: Owyn, 2026-12-07: an in-app card creator for everybody: players create and share their own cards to test
gameplay ideas. Brand-new cards only (clone allowed, the original deck is never changed); effects composed from the
engine's building blocks in a structured, validated editor, designed so a sandboxed scripting language can come later;
art picked from the existing card art, icons, frames and schools, with room for AI art later; share links/codes first
(cards and small custom decks), used by a match host as a custom-cards option every player sees before joining; a
public gallery later.

Design detail: [plan.md](plan.md), [research.md](research.md) (engine inventory), [data-model.md](data-model.md)
(card schema and building blocks), [contracts/api.md](contracts/api.md), and the architecture draft
[../../docs/architecture/card-creator.md](../../docs/architecture/card-creator.md).

## Open questions for Owyn

1. **How custom cards enter a match.** Options: (a) a custom pack replaces one of the three chosen schools,
   (b) the pack's cards are shuffled into the normal deck on top of the three schools, (c) the host picks either.
   Proposal: (c), default (a), because (b) dilutes the deck and changes the base game's pacing.
2. **Sharing transport.** Proposal: server-stored, immutable, content-addressed share codes (`WW-7KQ3-M9TD`) as the
   main path, plus "Export / import as a file" for offline use. URL-encoded cards (no server) are possible for single
   cards up to about 2 KB, but they make links long, can't be taken down after a report, and bypass the rate limits.
   Do we want URL-encoded links at all? Proposal: no in v1.
3. **Retention.** Proposal: a stored pack lives for 180 days after its last use (open, clone, or played in a match);
   packs used by a stored replay are kept as long as the replay is kept. OK?
4. **Clone of bespoke cards.** About a third of the cards (Thought Steal, Brain Burn, Rotate Sector, the forms,
   Dispel...) are bespoke code. Proposal: a clone of one of them keeps the original behaviour as a sealed
   **built-in block** with only its exposed numbers editable (for example Fireball's 5 damage), and its text is
   marked "behaviour: as <original>". Alternatively, cloning is only offered for cards that map fully onto building
   blocks. Proposal: the sealed built-in, because it makes "what if Fireball did 4?" testable on day one.
5. **Balance guardrails: warn or block?** Proposal: hard limits block (damage ≤ 12, ≤ 6 copies, ≤ 40 cards a pack,
   step count ≤ 8), and a "power score" outside the base game's range only warns, and the lobby shows the warning to
   joining players.
6. **Moderation.** Who handles reports, and is a word filter plus "no links" enough before a gallery exists?
   Proposal: reports go to the existing problem-report store and admin viewer with an "author's card" category; an
   admin can hide a code (it stops resolving, matches already started keep their embedded copy).
7. **Authorship.** Proposal: the author is the guest's display name at publish time plus a short pseudonymous
   author id (a hash of the guest id with a server secret), never the guest id itself. Should authors be able to
   delete their own codes (only from the same guest token)? Proposal: yes.
8. **Ranked/stats.** Matches with custom cards are excluded from gameplay analytics' balance figures and from any
   future rating. OK?
9. **Card text.** The author's text is shown as typed (not translated). Should the editor also offer generated
   rules text from the blocks (localized, like the base cards' text in each locale)? Proposal: yes, as a "Write it for
   me" button; the generated text is localized for every reader when the author keeps it unedited.

## User Scenarios & Testing

### User Story 1 - Clone a card and tweak it (Priority: P1) 🎯 MVP

A player opens **Card Workshop** from the main menu, picks Fireball in a Library-like browser and presses **Clone**.
The editor opens with a copy named "Fireball (copy)". They change the name to "Firebolt", the damage from 5 to 3, the
copies to 3, and the text; the painted card preview updates as they type.

**Independent test**: clone any base card, change a number, see the preview change, reload the page and find the
draft still there; the base deck is unchanged.

**Acceptance**:
1. Given any base card, when the player clones it, then a new draft with a new id is created and the base card data
   is never modified.
2. Given a draft, when the player edits name, text, type, range, duration, traits, energy value, copies or an exposed
   number, then the preview redraws within 100 ms and validation messages update.
3. Given invalid input (empty name, damage 40), then the field shows a localized error and Save is disabled.
4. Drafts persist in the browser (IndexedDB) until deleted.

### User Story 2 - Create from blank with building blocks (Priority: P1)

The player picks **New card**, a card type, a target (for example "a wizard in line of sight") and adds steps
("deal [energy + 1] damage", "then stun 1"), with optional conditions ("if the target carries a Fire item").

**Acceptance**:
1. Only blocks valid for the chosen type and target are offered (a counter offers "cancel the spell", an item offers
   "while carried" modifiers).
2. The editor can generate localized rules text from the blocks; the author may overwrite it.
3. A card that uses a not-yet-supported construct can't be saved (it is never silently dropped).

### User Story 3 - Try it in a sandbox (Priority: P1)

From the editor the player presses **Try it**: a local practice match starts in the browser on a small test board,
the custom card is in hand (and in the deck), against one AI.

**Acceptance**: the sandbox uses the real engine with the custom card; it never contacts the match server; "Back
to editor" returns with the draft intact; a rules error in a custom card ends the sandbox with a readable message and
a "report a bug" option, not a crash.

### User Story 4 - Save and share a link (Priority: P2)

The player groups cards into a **pack** (1-40 cards, a name, a description) and presses **Share**. They get a code
`WW-7KQ3-M9TD` and a link `https://<host>/?cards=WW-7KQ3-M9TD`.

**Acceptance**: publishing validates on the server again; a published pack is immutable (edits publish a new code);
the publish is rate limited; names and text with links or blocked words are refused with a localized reason; the
author is shown pseudonymously.

### User Story 5 - Import (Priority: P2)

Opening a link or typing a code shows the pack (cards in the painted style, author, size, power warnings) with
**Add to my workshop** and **Clone to edit**. A pack can also be exported and imported as a `.wizwar-cards.json` file.

### User Story 6 - Host a match with custom cards (Priority: P2)

In the lobby's match setup the host picks **Custom cards** and a pack from their workshop or by code, and how it
enters the deck (see open question 1).

**Acceptance**: the pack's full definitions are embedded in the match config at start; AI seats can play the cards;
the replay of the match replays exactly, even if the code is later hidden or expires.

### User Story 7 - Players see the cards before joining (Priority: P2)

A match in the lobby list shows a "Custom cards" badge with the pack name; **View cards** opens the pack read-only;
joining asks once to confirm. Spectators see the same.

### User Story 8 - Report a card (Priority: P3)

Any viewer of a pack (import screen, lobby preview, in-match card inspect) can **Report** it (reason + optional
comment). Reports reach the admin viewer; an admin can hide the code.

### Edge cases

- Engine or schema version changes after a pack was published: packs carry `schema`; older schemas migrate on load;
  a pack using a block that was removed is refused for new matches but still replays (replays pin the interpreter
  version, see plan).
- A host's pack is hidden after a match was created but before it starts: the match keeps its copy (it was resolved at
  configure time) and shows "this pack was removed" on the badge; start is refused.
- Two custom cards with the same name as base cards: allowed; ids are always distinct (`u-…`), the frame shows a
  "custom" mark so players can tell.
- Very long text: capped (see limits); the preview shrinks text the same way base cards do and warns when it overflows.
- Offline or no server: the workshop, drafts, sandbox and file export still work.

## Requirements

### Functional

- **FR-001** Brand-new cards only; cloning copies data into a new definition; base data under `data/cards` is never
  written.
- **FR-002** A versioned schema (`wizwar-card@1`, `wizwar-pack@1`) validated by one shared function used by the
  client, server and engine ([data-model.md](data-model.md)).
- **FR-003** Effects are data: a target spec and a list of steps from a closed set of building blocks, with
  expressions limited to integers, energy and a few counts. A `script` block kind is reserved and rejected in v1.
- **FR-004** Live preview drawn by the existing card renderer (`cardRender.ts`) from the draft.
- **FR-005** Validation: schema, hard limits, block compatibility, text filters; balance power score as a warning.
- **FR-006** A browser sandbox running the real engine and AI in a worker.
- **FR-007** Server pack store: publish, fetch, hide, delete-own; immutable content-addressed codes; limits per
  [contracts/api.md](contracts/api.md).
- **FR-008** Match config embeds the full pack; replays carry it; AI plays custom cards through the normal
  `listActions`/`applyActionMut` path.
- **FR-009** Lobby badge and read-only preview before joining.
- **FR-010** Report from every place a pack is shown.
- **FR-011** All editor UI localized (`t()`), card text is the author's (not translated) unless generated.
- **FR-012** Accessible: every control labelled, keyboard-only authoring, preview has a text alternative (the
  generated rules text), WCAG AA contrast in the painted kit.
- **FR-013** Phone, tablet and desktop layouts; the workshop is a lazy chunk outside the lobby budget.

### Non-functional

- Engine determinism holds: the interpreter uses only `s.rng`, no time, no floats in rules.
- A custom card can't make the engine loop forever or blow memory: step and repeat caps, depth caps.
- No new third-party runtime dependency in the engine.

## Success criteria

- **SC-001** A first-time player can clone a card, change a number and try it in the sandbox in under 2 minutes.
- **SC-002** At least 60% of base cards (by name) can be re-expressed with blocks only (no sealed built-in) after
  phase 3; the parity test proves identical replays for each.
- **SC-003** Every replay of a custom-card match replays identically on a later server version.
- **SC-004** Lobby initial bundle unchanged (± 1 KB); the workshop chunk ≤ 120 KB gzip excluding the shared engine.
