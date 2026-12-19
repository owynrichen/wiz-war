# Feature Specification: Painterly UI redesign (the whole app in the cards' style, with motion)

**Feature Branch**: `007-ui-redesign` (work lands on `main`)
**Created**: 2026-11-28
**Status**: In progress (tokens, painted kit, components and the game stage are built; screens are moving onto them, see docs/architecture/ui-design-system.md)
**Tracking**: beads `wiz-war-830.7.5` and children `.5.1` to `.5.7`
**Input**: Owyn: "redesign the UI as a whole to fit the painterly aesthetic from the cards, including motion and
animation, it still will need to fit the a11y and localization requirements, as well as the phone, tablet and
computer form factors."

## Context

The cards, board floors, icons and illustrations are now painted in a bold, saturated, hand-painted style: parchment,
ink, wax seals, gold leaf and chibi wizards in dramatic scenes (specs/004-card-system, `data/art/card-icons.json`).
The app around them is still a plain dark utility theme:

- **Styling:** one stylesheet, `packages/client/src/styles.css`, about 1,100 lines. It has a handful of colour
  tokens (`--bg`, `--panel`, `--accent`…), one serif font stack and an 8 px radius.
- **Responsive layout:** only four breakpoints (800, 1000 and 1100 px, plus `hover: none`). There is no real phone
  layout.
- **Motion:** limited to a few transitions. It already honours `prefers-reduced-motion`.
- **Screens:**
  - top bar;
  - lobby and waiting room;
  - game screen: turn panel, players, log, hand, cast panel, prompts, menus, end of game;
  - replay;
  - Library and its 3D previews;
  - rules reference;
  - wizard look picker;
  - tutorial (coming, specs/006);
  - toasts and the update banner.

The game already has to be accessible (keyboard, screen readers, WCAG 2.1 AA contrast; `e2e/a11y.mjs`) and
localizable (constitution III: `t()` keys, logical CSS, pseudo and pseudo-rtl soak).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The whole app feels like the cards (Priority: P1)

A player moves from the lobby to a match to the Library. Every screen looks like part of the same painted world as the
cards:
- panels on parchment or painted wood in ornate frames;
- buttons like inked, gilded or waxed labels;
- headings in a display face;
- the board, hand and cards framed rather than floating.

It stays clear and quick to read during play.

**Independent Test**: screenshot every screen on desktop, tablet and phone; Owyn reviews them against the chosen
direction. Snapshot tests then keep them that way.

**Acceptance Scenarios**:

1. **Given** any screen, **When** it is compared with the approved direction, **Then** it uses only the design
   system's tokens, textures and components (no one-off colours or borders).
2. **Given** the game screen mid-match, **When** a new player looks at it, **Then** whose turn it is, the phase, their
   hand and what they can do are as easy to find as today or easier. Check with a short hallway test plus the existing
   e2e flows.

### User Story 2 - It moves like a game, without getting in the way (Priority: P1)

Screens and panels slide or unfurl in. Cards deal, lift and flip. A turn change has a brief flourish, and prompts
arrive with a painted wipe. Buttons respond to press. None of it slows play, and it all turns off with reduced motion.

**Acceptance Scenarios**:

1. **Given** `prefers-reduced-motion` or the in-app "Reduce motion" setting, **When** anything animates, **Then** it
   is replaced by a short fade or an instant change.
2. **Given** an animation playing, **When** the player clicks, taps or presses a key, **Then** the input is handled at
   once. Animations never block input or delay game actions.
3. **Given** a mid-range phone, **When** a match is played, **Then** UI animation keeps the frame rate within the
   budget in FR-009.

### User Story 3 - Phone, tablet and computer (Priority: P1)

The same game is comfortable to play on each device:

| Device | Layout |
|---|---|
| Phone, portrait | Board first; the hand is a drawer that pulls up; players and the log are sheets; prompts are bottom sheets. |
| Phone, landscape | Board on one side, a compact side rail on the other. |
| Tablet | Board with a side panel; touch-sized controls. |
| Computer | Today's arrangement, refined. |

**Acceptance Scenarios**:

1. **Given** each form factor, **When** a full match is played in the e2e, **Then** every action is reachable without
   zooming or horizontal scrolling. Touch targets are at least 44 × 44 CSS px.
2. **Given** a phone with a notch or rounded corners, **Then** content respects the safe areas.

### User Story 4 - Accessible and translatable as before (Priority: P1)

Everything above holds in every language and for assistive technology:
- 35% longer text wraps rather than clips;
- right-to-left languages mirror;
- painted textures never carry meaning on their own;
- contrast meets AA on every surface;
- focus is always visible;
- screen readers get the same structure and labels.

**Acceptance Scenarios**:

1. **Given** the pseudo and pseudo-rtl test languages, **When** `npm run soak:i18n` runs, **Then** it passes on every
   screen and form factor.
2. **Given** `e2e/a11y.mjs`, extended to the new layouts, **Then** it reports no violations, and keyboard-only play of
   a full match works.

### Edge Cases

- Long names, long translations and many players (4) in the narrowest layout.
- Very wide or very tall windows; split-screen tablets; browser zoom at 200%.
- High-contrast / forced-colors mode: textures drop out and borders and text stay visible.
- Slow devices and slow networks: textures load progressively; fall back to flat colours until loaded.
- 3D board on and off (WebGL unavailable): the 2D board gets the same frame.
- Painted textures behind text: text always sits on a solid or near-solid tint that meets contrast.

## Art direction (to choose, `.5.1`)

Three directions to explore as mood boards and a few screen mock-ups. Owyn picks one, or a mix, before build.

| | Direction | Look | Motion | Risk |
|---|---|---|---|---|
| **A** | **Wizard's desk** | Panels are parchment sheets and leather-bound pages on a dark wooden tabletop. Wax seals for primary buttons; gilded edges; ink headings; the board sits on the table like the 3D view. | Pages unfurl, cards slide across the desk, ink blots for feedback. | Most literal match to the cards. Busy if overdone. |
| **B** | **Illuminated grimoire** | Dark painted panels with ornate gold frames and illuminated capitals; rich jewel tones per school. | Gold shimmer on focus, frames that draw themselves in. | Elegant. Must keep contrast on dark gold. |
| **C** | **Painted stage** | Lighter, bolder, cartoon-saturated like the illustrations: thick painted brush borders, big friendly buttons, splashes of school colour. | Bouncy, squash-and-stretch card and button motion. | Most playful and phone-friendly. Furthest from today's look. |

All three share:
- the card frames, icons and seals already approved;
- parchment for reading surfaces;
- school colours from `SCHOOL_COLOUR`;
- one display face for headings and the existing readable serif (or a close match with wider script coverage) for
  body text.

### B+C mock-ups

Owyn leans to a mix of B and C. These are three static blends, each with a main menu, desktop gameplay (1440 × 900)
and phone-portrait gameplay (390 × 844). Tokens are in each variant's `tokens.css`. Run `node build.mjs` then
`node shot.mjs` in `mockups/` to rebuild them. Copies are on the share at `wiz-war-art/review/ui/`.

| Variant | Blend | Menu | Game | Phone |
|---|---|---|---|---|
| **Gilded Stage** | Grimoire frames (dark panels, gold double borders, illuminated capitals) with big bold stage buttons | [png](mockups/gilded-stage-menu.png) | [png](mockups/gilded-stage-game.png) | [png](mockups/gilded-stage-phone.png) |
| **Bright Codex** | Stage-bright sky/sun palette, brush borders and hard ink shadows, with gold illuminated capitals and corner pieces | [png](mockups/bright-codex-menu.png) | [png](mockups/bright-codex-game.png) | [png](mockups/bright-codex-phone.png) |
| **Storybook Gilt** | Balanced: mid-dark jewel-blue panels with painted edges and gold trim, chunky friendly buttons, parchment reading surfaces | [png](mockups/storybook-gilt-menu.png) | [png](mockups/storybook-gilt-game.png) | [png](mockups/storybook-gilt-phone.png) |

Side by side: [contact sheet](mockups/contact-sheet.png).

### Painted direction (Owyn, after the painted rounds)

Owyn rejected the HTML/CSS B+C mock-ups: the UI must be painted in the cards' style and built from painted layers,
not drawn in CSS. Painted rounds: [painted/](painted/), [painted-2/](painted-2/), and the chosen
[painted-3/](painted-3/) kit ([KIT.md](painted-3/KIT.md)).

- **Base:** the round 2 **Emerald (vines)** variant, for both the menu and gameplay. Frames are gilded with gems but
  slender and natural: thin gold filigree, vine curls, small emeralds at the joins. Nothing thick, square or chunky.
- **Menu:** the menu-c layout (a tall panel to one side with the title, greeting and buttons, and a painted scene
  filling the rest) with menu-a's buttons (faceted gems in fine gold settings).
- **Background:** aged parchment with loose, painterly gold-green brushwork (layered glazes, bristle strokes, soft
  blooms and edges). No blob shapes and no figures; only the menu's scene has a character.
- **Gameplay:** the board plus the hand fill about 80 % of the screen (measured: 80.6 % at 1440 × 900 and 84 % at
  390 × 844). The hand is fanned along the bottom, overlapping the board slightly, and never clipped. Other UI floats
  over the board's edges as slide-in panels, collapsed by default except the prompt, with at most one open at a time.
- **From Sapphire:** a strip of small wizard portraits down the edge, and panel minimising (the wizard list, camera
  and chronicle collapse to edge tabs with a gem pull).
- **Build:** every frame and button is a 9-slice / CSS `border-image` piece with plain stretchable or tileable edges,
  painted at 2×. Ornaments (corners, clasps, gem pulls, button sprigs) are separate overlay pieces.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 (design tokens)**: All colours, type sizes, spacing, radii, shadows, borders, textures and motion timings
  MUST come from one token set (CSS custom properties). Components MUST NOT hard-code them. *Test*: a lint/scan test
  flags literal colours and durations outside the token file (allow-list for the 3D scene).
- **FR-002 (typography)**: A display face for headings and a body face MUST cover Latin, Latin Extended, Cyrillic and
  Greek, with fallbacks for other scripts and RTL. Both MUST be self-hosted and subset, with no layout shift (metric
  overrides). *Test*: pseudo and pseudo-rtl screenshots show no fallback boxes; fonts appear in the bundle budget.
- **FR-003 (painted surfaces)**: Panel, button, frame, tab and divider textures MUST be painted through the art
  pipeline, 9-slice or border-image so they stretch with content, at most 400 KB in total (WebP/AVIF). They MUST be
  approved by Owyn. Text MUST sit on a tint that meets WCAG AA contrast. *Test*: art manifest entries; a contrast test
  on rendered screens (axe).
- **FR-004 (components)**: Buttons, chips, tabs, menus, dialogs, sheets, drawers, inputs, selects, tooltips, toasts and
  banners MUST be shared components with every state: hover, focus-visible, pressed, disabled, selected, busy. They
  MUST have correct roles and labels and keyboard behaviour (dialogs trap and restore focus; menus use arrow keys;
  Esc closes). *Test*: component unit tests; the a11y e2e.
- **FR-005 (motion)**: Motion MUST use shared tokens (durations and easings) and named transitions: screen enter/exit,
  panel, prompt, card deal/lift/flip, turn change, button press, toast.
  - Every animation MUST honour `prefers-reduced-motion` and an in-app "Reduce motion" setting saved on the profile.
  - No animation may delay input or game actions.

  *Test*: a unit test that reduced motion disables named transitions; an e2e that acts during animations.
- **FR-006 (layouts)**: Every screen MUST have layouts for phone portrait, phone landscape, tablet and desktop. On a
  phone the hand is a drawer and panels are sheets. Touch targets MUST be at least 44 × 44 px, and safe areas
  respected. *Test*: e2e viewport matrix (e.g. 390 × 844, 844 × 390, 820 × 1180, 1440 × 900) plays a match in 2D and
  checks reachability and no horizontal scroll.
- **FR-007 (localization)**: All new text MUST be translatable (`t()` keys). Layout MUST use logical properties and
  mirror for RTL. Components MUST wrap 35% longer text. *Test*: `npm run soak:i18n` over every screen and form factor;
  `rawStrings.test.ts`.
- **FR-008 (accessibility)**: WCAG 2.1 AA on every screen and form factor:
  - contrast on textured surfaces;
  - visible focus;
  - forced-colors support;
  - zoom to 200% without loss;
  - screen-reader structure (landmarks, headings, live regions for the log and prompts).

  *Test*: `e2e/a11y.mjs` extended to the viewport matrix; a keyboard-only full-match e2e.
- **FR-009 (performance)**: On a mid-range phone profile:
  - UI animation holds 60 fps (at least 50 fps p95) with the 2D board;
  - the first screen's added texture and font weight stays under 600 KB;
  - no long tasks over 100 ms from UI animation.

  *Test*: a Playwright performance run with CPU throttling; the bundle check (`tools/check-bundle.mjs`) extended.
- **FR-010 (style page)**: A living style page MUST show every token, component, state and motion in all themes and
  both directions, for review and snapshots. *Test*: snapshot e2e of the style page.
- **FR-011 (visual regression)**: Screenshot snapshots per screen × form factor (2D, English) MUST be kept and
  compared with a tolerance; updates are deliberate. *Test*: e2e snapshot suite in `tools/e2e-all.mjs`.

*Constitution-driven*:
- **Testing:** per FR above.
- **Security:** no new data handling; textures and fonts are static assets served by the existing server with cache
  headers.
- **Localization:** constitution III.
- **UX consistency:** this spec makes the design system the recorded style guide that principle III asks for.

### Key Entities

- **Design tokens**: colour, type, spacing, radius, elevation, texture and motion values; one source in CSS (and
  mirrored into TS where the 3D scene needs them).
- **Painted surface**: a texture asset with slice insets, a tint for text, a fallback colour, and approval status in
  the art manifest.
- **Component**: a shared React component with states, a11y behaviour and motion hooks.
- **Layout**: per-form-factor arrangement of a screen's regions.

## Success Criteria *(mandatory)*

- **SC-001**: Owyn approves each screen's redesign against the chosen direction (screenshots per form factor).
- **SC-002**: A full match can be played on a phone in portrait with one hand. No zooming; every action reachable in
  two taps or fewer from the board.
- **SC-003**: The a11y, pseudo-locale and visual-snapshot suites pass for every screen and form factor; no new axe
  violations.
- **SC-004**: UI animation meets the FR-009 performance budget on the phone profile, and reduced motion removes all
  non-essential motion.
- **SC-005**: No hard-coded colours or timings remain outside the token file (FR-001 scan passes).

## Out of Scope

- Changing the card faces, board floors or 3D models (already directed and approved separately).
- New game features or rules; the tutorial's content (specs/006).
- Sound design (`wiz-war-3e3.3`).

## Plan of Work (beads)

1. `830.7.5.1`: this spec, then mood boards and mock-ups for directions A/B/C. **Owyn picks the direction.**
2. `830.7.5.2`: design system (tokens, type, painted textures, style page).
3. `830.7.5.4`: motion system (parallel with 2 once the direction is chosen).
4. `830.7.5.3`: component library.
5. `830.7.5.5`: layouts per form factor.
6. `830.7.5.6`: apply screen by screen, with before/after screenshots for review.
7. `830.7.5.7`: verification (a11y, localization soak, visual regression, performance).
