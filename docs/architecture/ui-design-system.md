# UI design system and the painted kit

Last reviewed: 2026-12-02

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
fonts (self-hosted Cinzel Decorative and Cinzel, SIL OFL, Latin and Latin Extended subsets, in `ui/fonts/`; other
scripts fall back to the body serif), spacing, radii, shadows, motion durations and easings, and the painted kit's
image URLs and 9-slice insets. Components use `var(--ui-*)` only. `packages/client/test/uiTokens.test.ts` fails on
literal colours or non-zero durations outside the token file; older code is allow-listed at its current count, so
the number can only go down. The 3D scene, canvas drawing and effects stay allow-listed (their colours are data).

## The painted kit and 9-slice

The kit (round 3, "Emerald") was painted piece by piece with ComfyUI `card-repaint` from rough layouts, cut out with
`tools/cutout.py`, and imported by `tools/import-ui-kit.py` into `assets/ui/` as WebP at 1x and 2x (2x is the
source; 1 CSS px = 2 image px). `KIT.md` lists each piece's `border-image-slice` insets (2x px), CSS border widths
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
- **Motion**: shared duration and easing tokens. Reduced motion (the system `prefers-reduced-motion` or the
  `accessibility.reduceMotion` setting, see [settings.md](settings.md)) sets `<html data-reduce-motion>`, which
  zeroes every `--ui-dur-*` token.
- **Style page**: `?ui=gallery` loads `ui/Gallery.tsx` lazily (FR-010): every token, component and state, plus the
  sound rows and audio test.

## The game stage

`Game.tsx` with `gameStage.css` (phases 1 and 2, `wiz-war-830.7.5.5`, `.5.6.1`): the board and the fanned hand fill
about 80 % of the screen and everything else floats over them in glass panels (Wizards, Camera, Chronicle, Menu)
that fold into edge tabs, beside a portrait strip of the wizards and an End turn action bar. Stage sizes are CSS
custom properties (`--stage-*`, `--card-w` clamped to the viewport, `--n-wizards`) with safe-area insets, and
layouts for narrow (≤ 1000 px), phone (≤ 600 px), landscape phone (height ≤ 500 px) and coarse pointers. CSS uses
logical properties (start/end) throughout. A `.tutorial-slot` is reserved for the tutorial guide
([tutorial.md](tutorial.md)).

## Checks

- `uiTokens.test.ts` (no literals), `ui.test.ts` (components), `rawStrings.test.ts` (no English in JSX).
- `tools/check-bundle.mjs`: first-screen styles ≤ 8 KB and UI fonts ≤ 60 KB gzipped
  ([overview.md](overview.md#bundles-and-lazy-chunks)).
- e2e: `a11y.mjs` (WCAG 2.1 AA on desktop and tablet), `pseudo.mjs` (`npm run soak:i18n`: pseudo and pseudo-rtl,
  nothing clipped, RTL mirrored), and the screenshot scripts (`shot.mjs`, `e2e/snapshots`).
