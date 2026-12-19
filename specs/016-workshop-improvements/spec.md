# Spec: Card Workshop improvements ("Try it" and in-game effects)

**Bead**: `wiz-war-1ve4` · **Status**: approved by Owyn (2026-12-12), built (WS-1 to WS-5, including the 3D preview vignette WS-3.2) · **Plan**: [plan.md](plan.md) ·
**Tasks**: [tasks.md](tasks.md) · **Builds on**: [012 Card Creator](../012-card-creator/spec.md),
[003 Special effects](../003-special-effects/spec.md) · **Fixed first**: `wiz-war-6hqg` (the AI never took its turn in
"Try it"; PR #181)

## Decisions (Owyn, 2026-12-12; the questions are answered)

1. **Effect catalogue**: about 12 general effects (below), not the card-specific ones.
2. **Colour**: the ~16 safe palette colours are the **default choices**, and a **free colour picker** sits beside
   them. A custom colour shows a warning when it is low-contrast on the board or hard to tell apart for colour-blind
   players; it is still validated in the pack (a `#rrggbb` value).
3. **Sounds**: from the game's library only; **silent** is allowed for the impact sound.
4. **Global effects**: authors **pick** the board marker and the tint of the board wash.
5. **Clones** inherit their base card's look by default and can override it.
6. **Set-ups**: a dropdown (where you start, energy, speed).
7. **AI**: 400 ms a move, with "Skip their turn".
8. **Budget**: new parts go in their own lazy chunks. (WS-1 also raised the Workshop chunk from 12 to 13.5 KB for the
   sandbox's tool bar; `wiz-war-czh.30`.)

**Art picker (child bead `wiz-war-1ve4.1`)**: the art agent will paint 2-4 generic caster illustrations per general
effect. The art picker groups illustrations by effect and, when an author picks an effect, suggests that effect's
illustrations first; until the paintings arrive, existing illustrations stand in (WS-3.4).

## Summary

Owyn's testing (bead comment, 2026-12-12) found that "Try it" was hard to use: it errored, it was unclear what the card
did, and the AI never took its turn (fixed in `wiz-war-6hqg`). This spec makes "Try it" a proper test bench and lets
authors choose how their card **looks and sounds in play**: the spell's visual effect, its colour, its cast and
impact sounds, and the board marker for what it leaves behind. The card's printed look (frame, art crop, badge) is
**out of scope** for now.

## User stories

### US1 "Try it" as a test bench (P1)

1. **As an author**, after I cast my card I see a **"What your card did"** panel: damage dealt (per target), healing,
   statuses added or removed (with their tokens), objects and walls created or destroyed, cards drawn or discarded,
   energy spent, and any counter. The matching lines in the Chronicle are **highlighted**. The panel is a live region
   (announced politely) and works on a phone as a bottom sheet.
2. **As an author**, I can **Reset** the practice match to its start, and **Cast again** (replay the card from the
   same start, so I can compare after an edit) without going back to the editor.
3. **As an author**, I pick a **set-up** before (or while) testing: the opponent adjacent, in line of sight, far
   away, or behind a wall; which target I want (the opponent, an object, a square); and I can give myself **energy**
   (up to 10) and **speed** (extra moves) so the card's costs and ranges can be tried.
4. **As an author**, the opponent takes **quick, real turns** (it moves, casts and answers my spells, with the same AI
   as the game), and I can **skip** its turn when I only want to cast again.
5. **As an author**, when something goes wrong (a rule error, my card can't be run, the AI or its worker fails) I see
   it **in the sandbox** with a plain message and what to try, and the error details for a bug report. Nothing fails
   silently.

### US2 Authors choose the card's in-game effects (P1)

1. **Visual effect**: I pick how the spell plays: **projectile** (bolt, orb, darts), **beam**, **area burst**,
   **aura** on the caster or target, **rune mark**, **cloud**, **wall/edge flash**, **shield/ward**, **drain**
   (target to caster), or **none**; each from the effects toolkit already used by the base cards.
2. **Colour**: my school's colour (default), another school's, a tint from the palette, or any colour from a free
   picker, with a warning if it is low-contrast or colour-blind-unsafe.
3. **Sounds**: a **cast** sound and an **impact** sound from the game's library, with a play button to hear each.
4. **Board markers**: for an object my card creates, a hex it etches, or a global effect it starts, I pick the marker
   (from the existing markers and a tinted rune set) and, for a global effect, the tint of its board wash; I see it
   on the board.
7. **As an author**, picking an effect suggests the illustrations painted for it in the art picker, which groups the
   illustrations by effect.
5. Each choice shows a **live preview**: on the card preview (a small looping 2D/3D vignette with a "Play" button)
   and in "Try it". Reduced motion shows a still frame and the sounds still play once.
6. **As another player or a replay viewer**, I see and hear the author's choices exactly as they chose them; a client
   that doesn't know a choice falls back to the default (school colour, rune mark, school cast sound).

## Requirements

- **FR-1** The look choices are stored in the card as `CustomCard.fx` (see [plan.md](plan.md#data-model)); every field
  is optional and from a **closed list** of ids, so packs stay small and nothing arbitrary is uploaded; the one free value is a custom colour, a `#rrggbb` string.
- **FR-2** Validation (engine, shared by editor, server and AI): unknown ids, a projectile on a card with no target, a
  marker on a card that creates nothing, are issues with localized messages.
- **FR-3** Versioning: packs using `fx` must declare **interpreter 5**; older servers refuse them (as for v2-v4), and
  older clients ignore the field and play the defaults. `PROTOCOL_VERSION` is unchanged (the pack already travels in
  the match config); replays carry the pack and so replay the same look.
- **FR-4** Clones inherit their base card's effect (decision 5) unless overridden.
- **FR-5** "Try it" runs entirely in the browser; set-ups are a sandbox-only scenario (never sent to the server).
- **FR-6** Localization: every label, effect name, sound name, set-up and result line is a key in
  `en.workshop.json`; result lines use `m()`-style params and plurals; RTL mirrors the panels.
- **FR-7** Accessibility: pickers are radio groups with names; previews have a text description; the result panel is
  a live region; everything works with the keyboard and at 390 x 844; reduced motion respected.
- **FR-8** Bundles: no growth of the 2D entry; the Workshop and sandbox chunks stay within budget (decision 8); effect
  previews reuse the game's lazy `Fx2D`/`SpellFx` chunks.
- **FR-9** Moderation: no uploads (images, sounds); a custom colour is only a validated `#rrggbb`; the only free text stays the name
  and rules text, already filtered (`docs/architecture/card-creator.md`).

## Out of scope

Card look (frame, art crop, badge, AI art), sharing UX, a deck builder for packs, block-editor polish; each stays a
candidate on `wiz-war-1ve4`.

## Success criteria

- An author can cast a card, read what it did, reset, change a number, and cast again in under 30 s, on a phone.
- 100% of sandbox failures show a message (e2e forces a worker failure).
- A pack with every `fx` choice plays identically for the author, another player and a replay (e2e and a golden
  test); an old client shows the defaults without errors.
