# Spec: Card Workshop redesign

**Status**: approved by Owyn Richen, 2026-12-18; building (WR-1 to WR-7) · **Bead**: `wiz-war-yi6h` ·
**Plan**: [plan.md](plan.md) · **Tasks**: [tasks.md](tasks.md) · **Mockups**: on the art share,
`wiz-war-art/review/ui/workshop-redesign/index.html` (live HTML on the real `tokens.css`, `ui.css` and `controls.css`,
direction A `a.html`, direction B `b.html`, `?dir=rtl` mirrors; current vs proposed screenshots; every audit shot in
`current/`).

Builds on [012-card-creator](../012-card-creator/spec.md) and [016-workshop-improvements](../016-workshop-improvements/spec.md);
the system is described in [card-creator.md](../../docs/architecture/card-creator.md). This spec changes only the
Workshop's UI: the card format, the engine, validation and sharing stay as they are.

## Decisions (Owyn Richen, 2026-12-18)

1. Direction **A, studio**.
2. Traits: the **5 common traits plus "+ 7 more"**.
3. Preview: a **three-way Card · 2D · 3D** picker.
4. "Write it for me" is a **switch**.
5. Adding steps: **one "Add a step" button that opens a list** (not the chip row mocked in the page).
6. Share and Delete go in a **⋯ menu**; Try it is the only big button.
7. **Hide "Generate a painting"** until it works.
8. The **phone layout is approved** (mini card strip, dock, sheets).

Also: the trait-checkbox overlap in the "Try it" set-up dialog is fixed by the same Switch component (WR-6).

## Questions for Owyn (answered above)

1. **Direction**: A "studio" (one page of numbered, collapsible sections; the live card is always beside the editor,
   or in a mini strip on phones) or B "step builder" (5 steps, one page at a time with Next/Back)? *Recommended: A,
   using B's numbered headings. B is friendlier for a first card but slow for editing an existing one.*
2. **Traits**: toggle chips showing the 5 common traits plus "+ 7 more" (mocked), or all 12 chips always visible?
3. **Preview toggle**: a 3-way *Card · 2D · 3D* segment (mocked), or keep the card always visible and toggle only the
   effect stage (*2D · 3D*) under it?
4. **"Write it for me"**: a switch, on by default (the text is written for you and locked until you turn it off;
   mocked), or keep a button that rewrites the text once?
5. **Adding steps**: chips for the 8 common steps plus "More steps…" (mocked), or one "Add a step" button that opens a
   picker sheet?
6. **Share and Delete**: OK to move them into a ⋯ menu (Delete still asks to confirm), leaving "Try it" as the only
   big button?
7. **"Generate a painting"** (disabled, "coming soon"): hide it until it works?
8. **Phone**: card list in a sheet opened from ☰, a sticky mini card strip at the top (name, status, Preview) and a
   Try-it dock at the bottom: good?

## Audit of the current Workshop (2026-12-18)

Captured at phone (390×844, 2×), tablet (820×1180) and desktop (1440×900), LTR and pseudo-RTL: the empty state,
"Clone a card" with search, a blank block card (all groups), extra steps, traits, In play, an item card, validation,
the preview with notes, a cloned built-in card, the effect preview in 2D and 3D, Share, Import, and "Try it" (play,
set-up, phone Menu). 66 shots in `review/ui/workshop-redesign/current/`.

### Problems

| Area | Problem |
| --- | --- |
| **Controls** | Trait checkboxes are drawn on top of their labels (the painted box sits over the text) at every size and in RTL; the same bug is in the "Try it" set-up dialog. Owyn: "look all messed up". |
| **Controls** | Every action is a full-size gem button (Clone, New, Share, Import, Write it for me, Play cast sound, Play impact sound, Generate a painting, Try it, Delete, Play effect, 3D view). Disabled ones (Share with no cards, sound players, Generate) still take a full row. |
| **Controls** | Mixed vocabularies for the same job: `<select>` for type, duration, school, painting and sounds; radios in a 4-column grid for effect and colour; checkboxes for traits; number fields with ± for copies and amounts. |
| **Art picker** | The painting is a long `<select>` of names (200+ with optgroups): no picture until chosen. Owyn: the painting buttons are "too big and messy" (the In play radios and big sound/generate buttons around it). |
| **Preview** | "Play effect" and "3D view" are two big stacked gem buttons under a small stage; 3D is a toggle that looks like an action. Owyn: "a bit messy". The card, the rules text (repeated under it) and the stage all stack in one narrow column. |
| **Hierarchy** | The editor is one long form with everything open: desktop ~2,000 px, phone ~4,500 px. No grouping beyond plain fieldset borders; the steps editor nests fieldsets three deep. Nothing says which part is required or done. |
| **Density** | 13 effect radios and 18 colour radios each take a 4-column grid row; the colour labels ("Elemental (the school's colour)") wrap. Sounds take 4 rows with their play buttons. |
| **Phone** | Three tabs (Cards, Edit, Preview): to see a change you leave the editor. Preview is disabled until a card is chosen. The empty state is four stacked gem buttons. Phone tab labels get cramped in pseudo locales. |
| **Discoverability** | "Write it for me" is a button under the text box that *clears* the text (the generated text is the placeholder): it's not clear it is a mode, and it looks disabled when the text is already generated. |
| **Wording** | "Duration" vs the card's "lasts"; "Worked out from" for the damage formula; "Also a creature attack (cast through a creature you control; Bestial Forces)" as a checkbox label. |
| **Validation** | Problems list in the preview column, away from the field; the editor only marks the name and some numbers. The power note and expansion notice are paragraphs with a gold rule that look like the validation text. |
| **Sandbox** | Five gem buttons over the board (Back to the editor, Reset, Cast again, Set-up, Skip their turn) cover the board's top end; disabled ones are pale gems. |
| **Touch / a11y** | Step reorder buttons are 36 px; checkboxes 22 px with the label overlapping; long `<select>`s are hard on phones; 3D toggle has `aria-pressed` but reads as an action. |

## Proposal

### Information architecture

**Direction A, studio (recommended).** Desktop: three columns, *Your cards* (compact list with thumbnails and a **+**
menu for New, Clone, Import; Share under the list) | *Editor* | *Preview* (sticky). Tablet: the list folds into a
sheet, editor | preview. Phone: one column; a sticky **mini card strip** (thumbnail, name, status badge, Preview button
opening a bottom sheet) and a bottom **dock** with Try it and ⋯ (Duplicate, Share this card, Delete).

The editor is numbered **sections** with a one-line summary when closed (progressive disclosure):
1. **Basics**: name, type (segment), lasts (segment), copies (stepper).
2. **Target and range**: what it targets (segment), range (segment), who (select).
3. **What it does**: steps as cards (number, name, ↑ ↓ ✕), each with its main field visible and the rest under a
   disclosure ("Element and kind (Fire, magical)"); **Add a step** as chips for common steps plus "More steps…".
4. **Traits**: toggle chips (common five, then "+ 7 more"); creature attack as a switch.
5. **Rules text**: a "Write it for me" switch (on: generated and read-only; off: your own text).
6. **Painting**: school badge, then the art grid.
7. **In play**: effect chips, colour swatches; sounds and board marker under a disclosure with ▶ icon buttons.

Cloned built-in cards show Basics (name, copies), their numbers (steppers), Rules text, Painting and In play; the
locked rules (type, range, duration, traits) are one summary line in Basics.

**Direction B, step builder.** The same sections grouped into 5 steps (Basics · What it does · Traits and text ·
Art and effect · Preview and try) with a progress bar, one step per page, Back/Next; the card stays beside it on
desktop and behind a card button on phones. Steps are links, not a forced order.

### Consistent controls

Everything uses the emerald form kit (`controls.css`) and the option A chips (`--ui-ctl-chip-tab`), with four new
Workshop components (in a lazy chunk, see plan):

- **ToggleChip** (`aria-pressed`): traits, multi-choice.
- **Segmented** (`role=radiogroup` of radios with roving tabindex): type, lasts, target, range, formula mode, preview.
  Up to 5 short options; on phones it wraps into two rows rather than scrolling.
- **ChipRadio**: effect, art filter, longer single choices.
- **Switch** (`role=switch`): Write it for me, creature attack, sandbox options.
- Gem buttons only for the main action of a view (Try it, Next, Start); everything else is an icon button or a chip.

### Compact art picker

A thumbnail grid (76 px squares, 4–8 columns) grouped by effect, with a chip filter (Suggested, All, then each
effect group). The chosen one has an emerald ring and tick; each thumbnail is a radio with the painting's name as its
accessible name and tooltip. Lazy-loaded images; arrow keys move in the grid.

### Preview

The card, then a small **segment** (Card · 2D · 3D) and a round **Play** icon button (▶, "Play effect"). 3D shows only
where WebGL works and motion is welcome, as now. Under it, status **badges**: "Ready to try" or "N problems" (a link to
the first problem's field), the power note ("Strong for its cost") and the expansion notice ("Needs Bestial Forces"),
each with its full sentence as a note below on demand. The duplicate rules text under the card goes.

### Phone first

Designed at 390×844 first: single column, 44 px targets, no horizontal scrolling, sticky mini strip and dock, sheets
for the card list and preview, segments wrap, the art grid is 4 across.

## Requirements

- **FR-1** No change to `CustomCard`, packs, validation or the sandbox's rules; drafts open unchanged.
- **FR-2** Every control is a native element or has the right role (radiogroup/radio, switch, button with
  `aria-pressed`, `aria-expanded` disclosures, menu); every one has a visible label or an accessible name.
- **FR-3** Focus order follows the visual order in LTR and RTL; opening a section or step moves focus to its heading;
  sheets and menus trap and return focus; Escape closes them.
- **FR-4** Validation problems show at their field (`aria-invalid`, `aria-describedby`) and in the status badge;
  changes to validity are announced once through a polite live region.
- **FR-5** Localization: every string is a key in `data/locales/en.workshop.json` (or `en.fx.json`); summaries use
  `formatList`; no English in JSX (`rawStrings.test.ts`); pseudo and pseudo-RTL soak pass.
- **FR-6** RTL: logical properties only; chips, segments, the art grid, step arrows, dock and sheets mirror.
- **FR-7** Reduced motion: no slide or grow on sections, sheets or the play button; the 3D option hides as now.
- **FR-8** Touch targets ≥ 44 px (`--ui-touch`), including step tools and swatches.
- **FR-9** High contrast and forced colours: chips, segments, switches and swatches keep visible borders and states.
- **FR-10** Bundle: the Workshop chunk (Workshop-*.js + Sandbox-*.js, about 14.4 of 15 KB) must not grow; the new
  controls, art grid and section bodies go in lazy chunks (see plan).
- **FR-11** The trait-checkbox fix another agent may land on main stays valid; this redesign replaces those
  checkboxes with chips.

## Out of scope

Card format, new blocks or effects, painting generation, the sandbox's rules and AI, the in-game HUD.

## Success criteria

- Owyn approves the direction and the mockups.
- The phone editor for a blank card is under 2 screens tall with sections closed; any field is 2 taps away.
- axe finds nothing at phone, tablet and desktop, LTR and RTL; keyboard-only run of the e2e passes.
- `check-bundle` passes with no budget raise.
