# UI design system and the painted kit

Last reviewed: 2026-12-14

The painterly UI redesign ([specs/007-ui-redesign](../../specs/007-ui-redesign/spec.md), beads `wiz-war-830.7.5`).
**The redesign is in progress**: the tokens, painted kit, components, style page and the responsive game stage
(phases 1 and 2) are in; the lobby, waiting room, Library, rules and replay screens still use the older
`styles.css` and are being moved onto the tokens screen by screen (`wiz-war-830.7.5.6`), followed by verification
(`.5.7`). Check the beads for the current state.

```mermaid
flowchart LR
  share[("art share<br/>review/ui/painted-3")] -- "tools/import-ui-kit.py" --> assets[("assets/ui/*.webp<br/>1x and @2x")]
  kit["specs/007-ui-redesign/painted-3/KIT.md<br/>slice insets, sizes"] --> tokens
  assets --> tokens["src/ui/tokens.css<br/>colours, type, space, radii, shadows,<br/>motion, --ui-img-* and slices"]
  tokens --> css["src/ui/ui.css<br/>border-image 9-slice frames, buttons, tabs"]
  css --> comps["src/ui components<br/>Button, Dialog, Panel, FloatingPanel,<br/>Tabs, Toast, Tooltip, PortraitStrip, Title"]
  comps --> screens["Game stage (gameStage.css), SettingsMenu, ..."]
  comps --> gallery["?ui=gallery style page (lazy)"]
  motion["src/ui/motion.ts<br/>reduced motion"] --> tokens
```

## Tokens

`packages/client/src/ui/tokens.css` is the one place for colours (parchment, ink, gold, emerald, gems, danger),
fonts (self-hosted Cinzel Decorative and Cinzel, SIL OFL, Latin and Latin Extended subsets, in `ui/fonts/`;
Cyrillic and Greek come from Alegreya SC 700, also SIL OFL, as `unicode-range` subsets of the same two faces, so a
Latin page downloads none of it; other scripts fall back to the body serif), spacing, radii, shadows, motion durations and easings, and the painted kit's
image URLs and 9-slice insets. Components use `var(--ui-*)` only. `packages/client/test/uiTokens.test.ts` fails on
literal colours or non-zero durations outside the token file; older code is allow-listed at its current count, so
the number can only go down. The 3D scene, canvas drawing and effects stay allow-listed (their colours are data).

## The painted kit and 9-slice

The kit (round 3, "Emerald") was painted piece by piece with ComfyUI `card-repaint` from rough layouts, cut out with
`tools/cutout.py`, and imported by `tools/import-ui-kit.py` into `assets/ui/` as WebP at 1x and 2x (2x is the
source; 1 CSS px = 2 image px). The import encodes each piece at a tuned WebP quality (frames and ornaments 84, the
soft backgrounds 70, the scene 72) to keep the 2x kit within FR-003's 400 KB, and cuts a 3:4 centre crop of each
full-screen background (`bg-*-portrait.webp`) for portrait screens, where `cover` shows only that much anyway.
`tokens.css` picks 1x or 2x with `image-set` (a `min-resolution` swap where it isn't supported) and the portrait
crop under `max-aspect-ratio: 3/4`. Every kit `url()` is fetched only when a screen uses it, so the game background
never loads on the menu. The build bundles each `url('/assets/...')` in CSS as a content-hashed `/static/` file
(`vite.config.ts` alias), so a re-imported piece gets a new URL and is cached forever. `KIT.md` lists each piece's `border-image-slice` insets (2x px), CSS border widths
and minimum sizes. Frames and buttons are drawn with `border-image` so edges stretch or tile cleanly; ornaments
(corners, clasp, caps) are separate pieces placed over them and dropped on small panels (`ornamentFlags`: corners
under 160 px, the clasp under 240 px wide). Derived pieces made at import: the one button base (`btn`; hover,
pressed, disabled and focus are CSS filters), `frame-top` for a tab joined to its panel, and the translucent
`frame-glass` and `tab-glass` for panels floating over the board.

## Components

`packages/client/src/ui/index.ts` exports `Button`, `IconButton`, `Dialog`, `Panel` (corners, clasp, `glass`),
`FloatingPanel` and `FloatingPanelGroup`, `Tabs` (roving focus, `nextTabIndex`), `Toast` and `ToastRegion`, `Tooltip`,
`PortraitStrip`, `Title`, and the motion helpers. Components play UI sounds (click, hover, open, close, toast, error)
through the audio facade. Tested in `packages/client/test/ui.test.ts` (roles, labels, states, keyboard logic).

- **Floating panels**: a panel over the board's edge that collapses to a painted edge tab with a gem pull. `edge` is
  logical (`start`/`end`; `joinSide` maps it to a physical side for the clip-path notch, mirrored in RTL). Escape
  closes it. In a `FloatingPanelGroup` at most one is open; the open state is remembered in
  `localStorage['wizwar.ui.panel.<id>']`.
- **Motion**: see [Motion](#motion) below.
- **Style page**: `?ui=gallery` loads `ui/Gallery.tsx` lazily (FR-010): every token, component and state, plus the
  sound rows and audio test.

### Form controls

`ui/controls.css` (wiz-war-ntvt) paints every native form control to the kit, so each keeps its own keyboard, form
and screen-reader behaviour: text inputs, textareas and number fields are parchment wells with a gold-dark rim;
selects get the emerald chevron (and, where `appearance: base-select` is supported, a painted open list with the gem
mark on the chosen option; elsewhere the list stays the platform's); checkboxes and radios are `appearance: none`
boxes with the check and gem marks; a checkbox with `role="switch"` (or `.ui-switch`) is a toggle; range inputs get a
gold track and an emerald gem thumb; `.ui-segmented` is a fieldset of `label > input[type=radio]` drawn as one bar;
`.ui-stepper` wraps a number field with ± buttons. The in-game top bar's chips (Wizards, Camera, Chronicle, Menu) are
Owyn's option A (wiz-war-x5yz): parchment tabs on tooled leather with gilt corner curls (`chip-tab.svg`, a 9-slice
border image), the open one lit with a gold underline; the buttons in their panels are leather bookmark tabs with a gilt
inline-start edge (`menu-tab.svg`, `menu-tab-rtl.svg` mirrored for right to left), all behind real text, at least
`--ui-touch` tall, with plain parchment and ink in high contrast and system colours in forced colours. These chip rules
are prefixed `:root` so they win over `gameStage.css` whichever loads first. Every rule is in `:where()` (zero specificity), so a
screen's own layout wins, and `.ui-native` opts a control out; screens no longer set their controls' colours, borders
or padding. Marks are one-colour SVG masks in `assets/ui/controls/` (manifest `ctl-*`) tinted with tokens, so high
contrast and forced colours follow. Targets are 44 px (fields, and the label around a check or radio). The file loads
after the first screen's styles, like `motion.css`. The style page shows every control and state;
`e2e/a11y.mjs` (`controlsCheck`) checks target sizes, focus rings and keyboard use.

### Loading

`Loading` (`packages/client/src/ui/Loading.tsx`, wiz-war-bnho) is the one indicator for anything waiting on content:
every `React.lazy` / Suspense fallback that the player sees, `await`-before-render screens (replay, custom cards) and the
3D board and Library preview while their chunks load. Variants: `inline`, `panel` (default) and `overlay` (over a canvas).
It renders nothing for 150 ms so fast loads don't flash, then an emerald rune turning with a spark (a slow pulse, or still, under
reduced motion), `aria-busy` and a polite `role="status"` line (`app.loading` or a specific label). After 30 s it
becomes an alert with Retry (`onRetry`, default reload). Its styles sit in `ui.css` (about 0.4 KB) so it works before
`motion.css`. Invisible loads (effects, the settings menu, toasts) keep `fallback={null}`;
the 3D board keeps its "Loading the table" veil with a progress bar. `e2e/loading.mjs` checks each lazy entry point
with slowed chunks.

## Motion

The 2D UI's motion layer (`wiz-war-830.7.5.4`, spec 007 FR-005); the 3D board keeps its own clock (`Camera3D.tsx`).
Painted and playful but readable: soft fade-slides, a small spring on settle, no flashes.

```mermaid
flowchart LR
  speed["gameplay.animSpeed"] --> motion["ui/motion.ts<br/>applyReduceMotion"]
  reduce["accessibility.reduceMotion<br/>prefers-reduced-motion"] --> motion
  motion -->|"html data-anim-speed<br/>data-reduce-motion"| scale["tokens.css<br/>--ui-anim-scale"]
  scale --> durs["--ui-dur-* tokens"]
  durs --> css["ui.css, motion.css,<br/>gameStage.css animations"]
  motion -->|"dur(), MOTION_MS"| waapi["WAAPI: ui/flip.ts useFlip, flyGhost;<br/>motion.ts pulse, shake, tab crossfade"]
```

- **Tokens** (`tokens.css`): durations `--ui-dur-instant|fast|panel|toast|screen|card|feedback|banner` and
  `--ui-stagger`, each `calc(<base>ms * var(--ui-anim-scale))`; easings `--ui-ease-out|in|standard` and the springs
  `--ui-ease-spring|bounce` (CSS `linear()`). `--ui-anim-scale` is 1, 1/1.5 or 1/2 for the Animation speed setting
  (`html[data-anim-speed]`, now for the 2D UI as well as the 3D board) and 0 under reduced motion, so everything is
  instant then. The 2D board's own animations (`play.css`, with their own durations) follow the same setting through
  `boardMotion.ts`, which sets each new finite animation's `playbackRate` to the speed, or finishes it under reduced
  motion (wiz-war-ce5). Script animations read the same numbers through
  `MOTION_MS` and `dur()` in `ui/motion.ts`; `test/motion.test.ts` keeps the two in step.
- **Team patterns** (wiz-war-ce5, `teamPatterns.ts`): swatches, dots and portraits take `patternBackground()` /
  `patternImage()` (the team pattern over the team colour, ink dark or light for contrast) when Settings →
  Accessibility → Team patterns is on, so teams never differ by colour alone.
- **Rules**: only `transform`, `translate`, `scale` and `opacity` animate; WAAPI animations have no fill, so the end
  state is always the element's own styles; nothing waits on an animation (input is handled at once); `will-change`
  only on flying card ghosts; nothing starts in a hidden tab. The animations themselves are in `ui/motion.css`, which
  loads just after the first screen's styles (they are enhancement, and the first screen has a 10 KB budget).
- **Screens**: `App.tsx` wraps each screen in `ui/Screen.tsx`, keyed by screen (menu, waiting, game, tutorial,
  replay, library, rules). Changes the player asks for (Library, Rules, tutorials, replays, Back) run in a view
  transition (`screenTransition`, a page-turn fade-slide on `::view-transition-old/new(root)`, which never takes
  pointer events); other changes, and browsers without view transitions, get the screen's CSS entrance.
- **Panels**: FloatingPanel unfolds and folds on `--ui-dur-panel`; Dialog scales and fades in on the spring with its
  backdrop fading; Toast slides in from the end edge, errors shake once, and a self-dismissing toast shows a timer
  bar; Tabs crossfade their content when the tab changes.
- **Cards** (`useFlip`, `flipFrom` and `flyGhost` in `ui/flip.ts`, used by `Game.tsx` and so in the game chunk only; hand-rolled FLIP on WAAPI with the individual `translate`/`scale` properties so
  it composes with the fan's `transform`): drawn cards fan in from the deck (an element marked `data-pile="deck"`, or
  just past the hand's end edge), staggered; the rest glide to their new places; a played card leaves as a ghost
  (`flyGhost`, inert and aria-hidden) that lifts up onto the board or flies to the in-play row, a discarded one to the
  discard pile (`data-pile="discard"`, or past the start edge). Hover lifts and settles on the spring; the selected
  card's inspect lift uses `--ui-dur-card`.
- **Feedback**: a subtle press squash on buttons; the main action's gem breathes a glow (`.ui-btn-glow`, opacity only);
  `shake()` for an invalid action; the PortraitStrip life badge counts to its new value and pulses, ringed for damage
  and gold for healing; the turn-start banner (`ui/TurnBanner.tsx`, aria-hidden, no pointer events); the turn clock
  beats under ten seconds.
- **Tests**: `test/motion.test.ts` (token scaling, reduced motion); `e2e/motion.mjs` (suite `motion`, shard `2d-cues`:
  screens and the deal end with nothing stuck, the speed setting scales the tokens, reduced motion plays no UI
  animation); the a11y audit waits until no finite animation is running before each axe run.

## The game stage

`Game.tsx` with `gameStage.css` (phases 1 and 2, `wiz-war-830.7.5.5`, `.5.6.1`; the top bar, `wiz-war-n7h`): the
board and the fanned hand take the screen (the board and hand are the top element at about 88 % of the screen on
tall phones, 84 % at 360×640, 82 % in phone landscape and 87–92 % on tablets and desktops; `e2e/layout.mjs` checks
it). Everything else sits in one slim parchment bar along the top:

- **The turn line** (`.game-prompt`): one line (turn, wizard, phase, clock, Leave, and the fold button). It starts
  folded. Its details (moves left, hints, spell notes) unfold under it over the board. What can be done now (pick
  up, drop, open a door, discard) always shows under the line.
- **The portraits:** small, beside the turn line.
- **The chips:** Wizards, Camera, Chronicle and Menu at the end. They are `FloatingPanel` tabs (all `edge="end"`)
  restyled as pills, each opening its glass panel down from the bar. The Menu chip is never under the hand
  (`wiz-war-5ae`).

Phones in portrait stack the bar in two rows (the chips, then the turn line and portraits). The board starts under
the bar and runs on under the hand. The hand peeks up from the bottom edge (`--hand-peek`), and a card lifts when
pointed at, focused or picked. End turn stays under the hand on phones. The action bar's strip lets taps through
beside its buttons.

Stage sizes are CSS custom properties (`--stage-*`, `--bar-row`, `--bar-h`, `--chip-w`, `--card-w` clamped to the
viewport, `--n-wizards`) with safe-area insets, and there are layouts for:

- narrow windows (≤ 1000 px)
- phones (≤ 600 px)
- landscape phones (height ≤ 500 px)
- coarse pointers

CSS uses logical properties (start/end) throughout.

**The tutorial guide.** The `.tutorial-slot` marks the guide's corner. The overlay (`TutorialGame.tsx`,
`tutorial.css`) measures the slot and draws the guide there, above the stage's layers. It moves to the other corner,
or to the top, when it would cover a highlight or a prompt
([tutorial.md](tutorial.md#the-guide-overlay-wiz-war-3e3424)):
- On larger screens, the top is under the turn line.
- On phones, the top is over the bar.
- On a phone, a guide that would sit over a lit click above the hand also goes up there.

The guide's highlight layer and dimmed backdrop never take clicks (`pointer-events: none`). Only the bubble's
buttons do.

### The menu screens

`MenuShell.tsx` with `menuScreen.css` (phase 3, `wiz-war-830.7.5.6.2`; reworked in `wiz-war-n7h`) covers the main
menu (`Lobby.tsx`) and the waiting room.

**The layout:**
- **The chosen section** (Play, Tutorial, Join a game, My wizard, Replays; the match setup in the waiting room) opens
  in a glass sheet at the top, over the painted scene. The sheet takes the rest of the screen and scrolls inside
  itself, so the page never scrolls.
- **The primary action** (`button[type=submit]`, `.ui-btn.primary`) is pinned at the sheet's foot. After any choice,
  the section and its primary action are on screen. The tutorial section lists the tutorials before the guide picker.
- **The bar** runs along the bottom: the replaceable `Title` (the approved vines logo) in front of the gem buttons,
  then the board-view toggle, the version and the credit line.
  - Wide screens: the title sits beside the gems.
  - Below 800 px: the title sits above them.
  - Height ≤ 500 px: the title sits beside them again, and everything is smaller.

Library, Rules, About & Credits and Settings are gems too, so these screens have no top bar. The gems keep the menu
tour's `data-tour` names. The tour's bubble sits at the top, clear of the bar.

**The gem row** is a `ScrollRow` (`ui/ScrollRow.tsx`). When the row doesn't fit, it shows that it scrolls:
- edge fades where there is more
- a partly visible next gem
- ‹ › chevron buttons that scroll the row by a page. They are labelled and skipped by Tab, and they are bidi-mirrored
  characters, so they point the right way right to left.
- one nudge along and back the first time a row overflows (`wizwar.scrollHint.<id>` in localStorage). There is no
  nudge with reduced motion, and none once the player has touched or focused the row.

Every gem is in the tab order, and a focused gem is scrolled clear of the fades.

### The Library and the rules reference

`referenceScreen.css` (phase 4, `wiz-war-830.7.5.6.3`) gives `Library.tsx` and `Rules.tsx` (class `ref-screen`) the
painted look over their existing layout: every column is a parchment 9-slice panel on the painted background, the
current section is an emerald plate, badges and links use the tokens. They have no top bar: the nav header links to
the other screen (Rules ⇄ Library) and Back. The rules column is a readable 80ch, centred beside the section list.

On phones (`usePhone.ts`: width ≤ 800 px or height ≤ 500 px, so portrait and landscape; `wiz-war-830.7.5.6.6`) the
columns become one scrolling page (class `phone`, nothing wider than the screen). The Library is master-detail: the
list screen picks its section from a dropdown and hides search and filters behind a "Search and filters" toggle;
choosing an entry opens the detail screen alone, preview first, with a sticky "Back to <section>" that returns to the
list at the same place with the entry still marked (the tile is held where it was on screen while lazy art settles).
A deep link opens the detail directly, and its Back goes to that section's list. The rules swap the section list for a
dropdown and a search toggle, so the text starts near the top. `e2e/library.mjs` and `e2e/rules.mjs` check both at
390×844 and 844×390. Desktop is unchanged. The page is top-aligned (the rules' desktop centring pushed a tall
section's top, picker included, out of the scroll range), on landscape phones the title row and the picker share a
line, and once the picker scrolls away a floating "Section" gem (`SectionsJump.tsx`, inside the safe areas) scrolls
back to it and focuses it (`wiz-war-3e3.4.5`; both e2e scripts check it at 390×844, 844×390, 768×1024 and 1024×768).

The rules' figures (`RulesFigures.tsx`, lazy): Overview has a board snippet of the player's sector, the ways to score
and the schools and card types as painted icons; Turn structure a step diagram with the counter-spell band under it;
The 3D table and camera the four camera presets and the table with numbered markers, captioned with the keys bound now
(`keymap.ts`). Those pictures are generated from the game by `tools/rules-shots.mjs` (WebP in `assets/rules/`, marker
positions in `assets/rules/table.json` via the `?debug3d` camera's `project`), so rerun it when the table changes.
Their data and text (`rulesFiguresData.ts`, `en.rules-figures.json`) load with the rules chunk, not the first screen
(`wiz-war-3e3.4.4`).

Tablets (`wiz-war-830.7.5.17`): portrait up to 1100 px wide is in `usePhone`'s query too, so the Library is
master-detail there (beside the list the preview was too narrow; under it, out of sight). Landscape up to 1240 px wide
puts the sections above a narrow list in one column and gives the preview the rest, the full height, scrolling on its
own so it stays in view. Both e2e scripts check that a selected entry's preview (or a rules section's text) is in the
first viewport at 768×1024, 820×1180, 1024×768 and 1180×820.

The game's action bar (End Move & Cast, the Draw choices) comes after the hand in the DOM, outside the HUD's
stacking context (z-index 6), so its z-index 8 really is over the hand's 7 (`wiz-war-89z`: inside the HUD it was not,
and Safari's wider text wrapped the Draw choices into rows under the fan). On phone portrait its small buttons share
one row, their labels wrapping, in a strip under the hand as tall as the bar: `Game.tsx` measures it into
`--action-bar-h`, which lifts the hand and the board, and the turn prompt's bottom edge into `--prompt-bottom`, under
which the board starts so the prompt never covers wizards on short phones (`wiz-war-6rm`); the phone guide sits above
the measured hand (`--guide-bottom`), whose rect differs in WebKit. `tutorial.mjs` and `play.mjs` check that each button is the top
element at its centre (`document.elementFromPoint`); the `2d-phone` CI shard runs `tutorialPhone` (390×844),
`tutorialPhoneShort` (360×640), `playPhone` (393×852) and `playPhoneShort` (360×640, the browser's toolbars showing). Locally `tutorial.mjs` also takes
`TOUCH=1` (touch emulation), `BROWSER=webkit` (Safari's engine) and `SAFE=top,bottom` (notch and home-indicator
insets; the page does not use `viewport-fit=cover`, so Safari keeps the stage out of them and `env()` reads 0). The
tutorial guide re-measures where it actually is after it moves or folds, and fades to let a click through when it
still covers the lit target (`wiz-war-cw8`). Every `Dialog` fits the visible screen (`wiz-war-8t5`): the
`<dialog>` and its panel are capped at the visual viewport's height (`--ui-vvh`, set from `visualViewport` while open,
so Safari's toolbars and an on-screen keyboard count; `100dvh` before that), the panel is a flex column whose title
and `.ui-dialog-actions` never shrink, and the children sit in `.ui-dialog-body`, which scrolls. Settings keeps its
tab row and scrolls the tab's panel instead. `dialogs.mjs` (in `2d-phone`) opens Settings (each tab), the "try 2D"
suggestion, Report a problem and Leave tutorial at 440×796, 440×956, 440×830, 390×844, 360×640 and 844×390 and checks
each is inside the viewport, nothing inside scrolls sideways, and every action button is the top element at its centre;
locally `BROWSER=webkit TOUCH=1` runs it in Safari's engine. A tap on the backdrop closes a dialog only when the press
also started on the backdrop, outside the panel (`wiz-war-aku`): a tap that removes or resizes something in the panel,
after which iOS delivers its click where the panel was, never closes it, and Report a problem ignores the backdrop
while it holds unsent text or pictures (`backdropClose`). The top bar's panels fit the same way (`wiz-war-7hi`): each
is at most the screen's width less the margins, slides toward the end edge when its chip is too far from it, and is
capped at `--ui-vvh` (set by `FloatingPanel` while open), scrolling inside. `dialogs.mjs` also opens every chip's
panel, toggles the report's screenshot and adds and removes a picture ten times (with a late click and no press). A hand
card's zoom (`HoverZoom`) is hidden and cleared while a modal prompt or confirmation is open (`wiz-war-a5q`;
`counterPrompt` focuses a hand card under the prompt and checks no zoom is drawn).

The rules are illustrated (`wiz-war-3e3.4.3`), data-driven from `rulesData.ts`: `RULES_FIGURES` maps a section to
example cards (drawn by `CardFace`, lazy, a button that zooms into a `Dialog` with a link to the card's Library
entry) and board snippets (`RulesFigures.tsx` builds a real `newGame` state and draws it with the 2D `Board`: the
squares the active wizard can reach, its line of sight, a door and a cracked wall, the 3-player portals);
"Reading a card" shows `EXAMPLE_CARD` with numbered `CALLOUTS` (card units, kept left-to-right on the picture) and
each glossary entry with its painted icon from `assets/cards/icons/`. Captions and alt text are `rules.fig.*` and
`rules.cards.callout.*` keys; the icons are decorative beside their text. `RulesFigures` is its own lazy chunk
(`check-bundle`: ≤ 6 KB gzipped) loaded after the text; on phones the figures stack two to a row.
`packages/client/test/rules.test.ts` checks every referenced icon, card, Library entry and caption exists.
`RULES_HEADINGS` (`wiz-war-eqnq`) breaks each section into short parts: a sub-heading (`rules.<section>.h.<id>`)
before paragraph `at`, with its own anchor `#<section>-<id>` beside the stable paragraph anchors `#<section>-p<n>`
(the match's rules list and Library rules notes link to those), and optional pictures beside it at the inline end: a
painted icon or a card illustration that is **approved** in the art manifest (the test checks), lazy, alt text
`rules.<section>.h.<id>.alt`. Headings are part of the search text. The Malefic Curses and Bestial Forces Library
rules notes show a card illustration (`preview.card`) or icon, and their rules link opens the quoted paragraph.

### Settings, end of match and the replay viewer

Phase 5 (`wiz-war-830.7.5.6.4`): the settings dialog is a little wider than other dialogs and its tab row scrolls
inside the frame (`settingsMenu.css`; `e2e/tabRow.mjs` checks it in a11y and pseudo). The end of a match is a painted
panel with the result, the wizards' portraits, the scores and gem buttons (Back to lobby focused). The replay viewer
(`replayScreen.css`, no top bar; the board view toggle and version at its foot) puts its controls, wizards and
chronicle in parchment panels beside the board. `tools/make-replay.ts` writes a seeded AI-vs-AI replay file and
`e2e/endgame-scenario.json` starts a match that is won at once, for `e2e/end-shots.mjs`.

### Everything else (phase 6)

`wiz-war-830.7.5.6.5`: the legacy colour variables in `styles.css` now point at the tokens (parchment, ink, gold,
emerald), so every remaining screen (connecting, loading, the top bar where it still shows) is on the painted
parchment, and `styles.css` has no literal colours left. Server errors are a `Toast` (error tone, dismissable) in a
`ToastRegion`; the turn's prompts (respond, discard, choose) use gem buttons for their default actions; the board's
info tags and notes are parchment with coloured rims. A legacy `button.primary` that is also a gem keeps the gem's
look. The tutorial guide sits at `.tutorial-slot` in the game stage.

**Toasts in a match** (`wiz-war-wsd8`, `gameStage.css`): the bottom-end corner put the error and "server not
replying" toasts over End move and Draw at every size. In a match they are a slim strip (44 px a toast, two lines at
most) just under the top bar: full width on phones in portrait, 420 px at the end edge elsewhere. While one shows the
stage's `--stage-top` grows by the strip, so the board moves down instead of being covered. At most two show (older
ones collapse, `ui.css`). The strip sits under the tutorial guide (z 44, the guide is 45), hides while a top-bar
panel is open, and drops in on `--ui-dur-toast` (no movement under reduced motion). A toast ignores the pointer for
its first 450 ms (`data-fresh`), so a tap under way when it appears reaches what was under it, and a swipe up
dismisses it. The region stays a polite live region; errors are `role="alert"`. `e2e/layout.mjs` forces each toast
(an error frame through a routed socket, a hang through `window.__wizwarHang` under automation) and checks the action
bar and chips stay tappable, the strip is on screen and axe passes, in Chromium and WebKit.

### The 2D board camera

`Board2DView.tsx` (`wiz-war-830.7.5.5.1`): the 2D board fills the board area and pans and zooms through the svg
`viewBox`, like the 3D camera. The default framing covers the area with no margin (the whole width on a wide screen,
the whole height on a tall one); wheel or pinch zooms, a drag pans (the shared `pointerGesture` click-versus-drag
rule, so a drag drops the click that follows it), Shift+arrows pan, +/- or R/F zoom and 0 resets; zoom and centre
are clamped so the board can't be lost. On your turn it follows your wizard and keeps the legal targets in view
(gliding, or snapping under reduced motion). Its controls (Zoom in/out, Whole board, Reset view) render in the Camera
panel. Board plus hand coverage: 81 % at 1440 × 900, 89 % at 390 × 844, 81 % at 844 × 390, 84 % at 820 × 1180.

### The selected card

Selecting a card is one unit, not two competing layers (`CardInspect.tsx`, `wiz-war-830.7.5.6.1.1`): the card lifts
out of the hand into a readable inspect position (above the hand at the start side; on phones centred, with the
actions stacked under it) and its actions sit in a glass panel joined to its side, at their own stacking level above
the board, HUD and hand (below modal prompts). The default action is a larger gem with focus, so Enter takes it and
Esc cancels. A targeted spell's default is "Choose a target": the inspect folds into a chip in the turn panel and the
board highlights the targets. A card that can't be played now opens read-only with a reason. Hovering a card shows
the zoom only while nothing is inspected; the board's own menus (several actions on one square) float in the HUD.

```mermaid
stateDiagram-v2
  [*] --> Hand
  Hand --> Inspect: select a playable card
  Hand --> ReadOnly: select a card that can't be played now
  Inspect --> Targeting: Choose a target
  Inspect --> Hand: an untargeted action, or Cancel / Esc
  Targeting --> Hand: click a highlighted target, or Cancel / Esc
  ReadOnly --> Hand: Close / Esc
```

### Direction choices on the board

A choice made by direction (wiz-war-3e3.15) never names a compass point: it is drawn on the board, in 2D (`Board.tsx`
`Cues2D`) and 3D (`Cues3D.tsx`), as the path it leads along, from the piece that moves or shoots to the square where
it ends. The engine gives every such choice its squares: legal actions carry `cue: { dir, path }` (moves, and cards
that register a path with `registerCue`: Lightning Bolt's line, Waterbolt's knockback, Windrider's ride) and so do
the options of a pending choice (a Big Man's shove, Featherweight's float). Their labels name where they end ("Ride
the wind to row 4, column 7 (3 squares)"). `dirCues.ts` (pure, `test/dirCues.test.ts`) turns these into board cues:
a pending direction choice, the open menu's actions, or the selected card's.

- **Pointer**: clicking a cue's end square or arrow picks it; hovering a cue, or its button in the HUD, previews it
  (the others dim). A pending direction choice shows its options as buttons in a HUD panel instead of a modal prompt.
- **Keys**: the arrow keys (and WASD) pick the cue the way they point on screen: `screenToDir` turns the key by the
  view's yaw (the 3D camera's, 0 for the 2D board); pressing the same way again steps to the next cue that way (a
  ride's further stops), and Enter confirms. With no cues they move the wizard, also screen-relative.
- **Screen readers**: a polite status region lists the choices, then reads the picked one's outcome.
- e2e: `dir-cues.mjs` (2D and 3D: cues drawn, arrow keys follow the turned camera, Enter and a click cast).

```mermaid
flowchart LR
  E[engine: action or option with cue] --> D[dirCues.cuesFor]
  D --> B2[2D Cues2D]
  D --> B3[3D Cues3D]
  K[arrow key] --> S[screenToDir with boardView.yaw] --> D
  B2 --> P[pick: run the action]
  B3 --> P
```

## Checks

- `uiTokens.test.ts` (no literals), `ui.test.ts` (components), `rawStrings.test.ts` (no English in JSX).
- `tools/check-bundle.mjs`: first-screen styles ≤ 10 KB (raised from 8 KB on 2026-12-06 with Owyn's agreement: the menu had reached 8.0 KB, leaving no room for the minimal-UI work, wiz-war-n7h) (the main menu; `play.css`, `library.css`, `settingsMenu.css`, `lookPicker.css` and `gameStage.css` load with their chunks) UI fonts ≤ 60 KB gzipped for Latin and ≤ 72 KB with the Cyrillic and Greek subsets, the 2x kit
  (`assets/ui/*@2x.webp`) ≤ 400 KB and the portrait backgrounds ≤ 100 KB
  ([overview.md](overview.md#bundles-and-lazy-chunks)).
- Styles live with the chunk that renders them: a rule in another chunk's CSS only applies once that chunk has loaded
  (wiz-war-pr6b: the Library's 2D render tile was styled in `lookPicker.css`, so a Library opened without the lobby's
  look picker drew it offset over the text; it now lives in `library.css`, which `LibraryPreview3D.tsx` imports).
  `e2e/library-2d-layout.mjs` opens pieces, hexes and creatures by deep link at desktop, tablet and phone, LTR and
  pseudo-RTL, and checks each render stays in its tile and overlaps no text; `library.mjs` checks one.
- e2e: `layout.mjs` (the top bar and menu at seven sizes, `BROWSER=webkit` locally: the board and hand's share of
  the screen, chips never covered, the menu's primary action in view after each choice, the gem row's affordances
  and keyboard reach, the tour's `data-tour` names), `card-actions.mjs` (the actions visible and uncovered at five sizes, the default proceeds; `MODE=counter`
  for counter-spell prompts), `a11y.mjs` (WCAG 2.1 AA on desktop and tablet), `pseudo.mjs` (`npm run soak:i18n`: pseudo and pseudo-rtl,
  nothing clipped, RTL mirrored; `VIEWPORT=` for phone and tablet sizes), `visual.mjs` (the key screens against
  baselines at phone, tablet and desktop sizes, [ci.md](ci.md#visual-regression)), `verify-a11y.mjs` (review only:
  axe in high contrast, text at 150 %, zoom at 200 % and on a phone with reduced motion, the live regions and a
  keyboard-only walk into a match), and the screenshot scripts (`shot.mjs`, `e2e/snapshots`).
