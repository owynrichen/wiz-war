# Painted UI kit, round 3 (Emerald)

Owyn's pick from round 2: the Emerald (vines) variant, with Sapphire's small-portrait wizard strip and collapsed
tabs. Every piece was painted on its own with ComfyUI `card-repaint` from a rough layout (`stage.py`), cut out with
`tools/cutout.py` (`cut.py`), and is stored here as WebP at **2×** (1 CSS px = 2 image px). Raw paintings, rough
layouts and full-size cut-outs are only on the share, at `wiz-war-art/review/ui/painted-3/`.

- Rebuild: `uv run -p 3.12 --with pillow python stage.py <dir>`, then `node ../painted-2/run.mjs <dir> <raw>` (one
  GPU job at a time), then `cut.py <raw> <cut>`, then `node mock.mjs` (it writes PNG screenshots; convert them to WebP).
- Mock-ups (`mockups/`): `menu`, `game` (only the prompt open), `game-chronicle` (the chronicle open), `phone`
  (390 × 844), and `kit` (the same panel, button and tab at three sizes, plus all four button states).
- **Board plus hand coverage**, measured in `mock.mjs` by sampling every 4 px for board or card under any overlay:
  **80.6 % at 1440 × 900** and **84 % at 390 × 844** (`mockups/coverage.json`).

All slice insets are in image px (2×). CSS widths are half of that. Every frame and button edge is plain, so it
stretches or tiles cleanly. Ornaments are separate pieces placed over it.

## Frames and bodies (border-image)

| Piece | File (size) | `border-image-slice` | CSS `border-width` | Edge mode | Min CSS size | Notes |
|---|---|---|---|---|---|---|
| Panel | `frame.webp` (512 × 514) | `32 fill` | `16px` | `stretch` (the rim is plain gold and the parchment is even) | 64 × 48 | Rim about 12 px and corner radius about 20 px (2×). Add 10 to 14 px of padding inside. |
| Button | `btn.webp` in `assets/ui` (640 × 109; from `btn-normal`) | `0 64 fill` | `0 32px` | `stretch` (the middle stretches across) | 120 × 44 | 3-slice: the pointed ends stay fixed and the facets stretch lengthwise. Best height is 54 CSS px. **One base for every state** (see "States" below); `btn-hover`, `btn-pressed` and `btn-disabled` are not used in the game. |
| Edge tab | `tab.webp` (160 × 354) | `48 32 fill` | `24px 16px` | `round` (the vine rims repeat along the long sides) | 40 × 100 | Vertical. Flip it with `scaleX(-1)` for the right edge. The label is turned 90° in CSS. |
| Portrait ring | `portrait-ring.webp` (256 × 242) | not sliced | — | scale only | 32 × 32 | Put the portrait in a circle at 12.5 % inset, above the ring's flat green centre (`z-index`). The life badge goes bottom-right. |
| Glass panel | `frame-glass.webp` (512 × 514, derived) | `32 fill` | `16px` | `stretch` | 64 × 48 | For panels floating over the board. True alpha outside the gold rim (defringed, no matte); inside, the painted parchment fades to 80 % opacity over 9 px from the rim. Drop shadow `--ui-shadow-float`. |
| Tab top | `frame-top.webp` (512 × 257, derived) | `32 32 0 fill` | `16px 16px 0` | `stretch` | — | The frame's top half, open at the bottom, for a selected tab that joins its panel. |


### States (one painted base)

Every button state uses the same image, frame, bevel and slices; states differ only by uniform CSS filters (tokens
`--ui-btn-filter*`, each listing the same functions in the same order so they interpolate smoothly over
`--ui-dur-fast`):

- **hover:** `brightness(1.12) saturate(1.08)` and a soft gold glow (`drop-shadow`).
- **pressed:** `brightness(0.86)`, an inset shadow (`--ui-btn-inset-pressed`) and the label 1 px lower.
- **disabled:** `grayscale(0.9) opacity(0.62)`, with the sprigs dimmed by the same filter.
- **focus:** a 3 px `--ui-focus` ring outside the gem.

### Joined tabs

- **Tabs:** the selected tab is drawn with `frame-top` and overlaps the panel's top rim by `--ui-tab-join` (one frame
  width), so the rim opens under it and the parchment runs through. Unselected tabs sit `--ui-tab-recess` lower, a
  little darker (`--ui-tab-recess-filter`), behind the panel.
- **Clean join (v3):** the selected tab overlaps only the panel's painted rim (`--ui-tab-join` = `--ui-frame-rim`,
  6 CSS px), so its side rims end flush at the rim's inner edge; a soft blend (`--ui-tab-blend`) fades its parchment
  into the panel's below, so there is no seam and nothing hangs past the rim.
- **No wrapping:** tabs stay on one row. A row too long for its space scrolls sideways, with arrows at the ends that
  can scroll (bidi-mirrored, so they point the right way in RTL).
- **Edge tabs (v4):** open, the tab and its glass panel share one frame. The tab overlaps the panel's rim by
  `--ui-tab-join` and drops its own rim on that side (`--ui-edgetab-open-width`), switching to `tab-glass` (the same
  80 % parchment as `frame-glass`). The panel's rim is cut away under the tab by a `clip-path` notch that
  `FloatingPanel` sizes from the tab (`--ui-join-top`, `--ui-join-h`, `data-join`), so the glass never doubles. The
  panel is always at least as tall as the tab, its corner flourishes on the joined side are dropped, and one drop
  shadow (`--ui-shadow-float`) sits on the pair. Opening reveals the panel from the tab outward (`clip-path` over
  `--ui-dur-panel`), so the join holds throughout; under reduced motion it snaps.

Outside every frame's rim the alpha is truly zero: no tint or square fill sits behind a border image beyond the
rim (the a11y e2e samples the corners of every Panel, glass panel, edge tab and tab over black at 1x and 2x).

All derived pieces are made by `tools/import-ui-kit.py` from the share's cut-outs.

## Overlay ornaments (positioned, never stretched)

| Piece | File (size) | Anchor | Offset (CSS px, at the default size) | Scale |
|---|---|---|---|---|
| Corner flourish | `corner.webp` (320 × 298) | the panel's outer corners (top-left as painted) | 80 × 80 box at −30, −30 from the corner. Mirror it for the others: `scaleX(-1)` for top-right, `scaleY(-1)` for bottom-left, `scale(-1)` for bottom-right | 60 to 100 px. Drop it on panels under 160 px. |
| Clasp | `clasp.webp` (480 × 92) | the panel's top edge, centred | 120 × 40, top −32 | 90 to 160 px. Leave it off panels under 240 px wide. |
| Gem pull | `gem-pull.webp` (160 × 107) | the edge tab's top end, centred | 40 × 27, top −30 | 32 to 56 px |
| Button sprig | `btn-cap.webp` (160 × 132) | the button's left and right ends (painted for the left) | 46 × 38 at left −40 and top −16. Mirror it for the right end | Scale with the button height (0.7 to 1.3). Grey it out for the disabled state. |

## Fills

| Piece | File | Use |
|---|---|---|
| Menu background | `bg-menu.webp` (1920 × 1080) | `background: center/cover`. Abstract gold-green glazes and bristle strokes on parchment, with no figures. |
| Game background | `bg-game.webp` (1920 × 1080) | The same, with a calmer middle. |
| Menu scene | `scene.webp` (1280 × 720, from painted-2) | The intended figure. Mask it with a radial gradient so it fades into the parchment. |

## Layout rules shown in the mock-ups

- The board viewport and the fanned hand take about 80 % of the screen. The hand overlaps the bottom of the board
  slightly and is never clipped.
- Panels float over the board's edges and start collapsed. Only the prompt is open by default, and at most one other
  panel is open at a time. The wizards show as a strip of small portraits down the left edge, with life badges.
  Wizards, Camera and Chronicle collapse into edge tabs with a gem pull.
- End turn and Undo float above the board's bottom-right corner on desktop, and sit centred below the hand on phone.

## Known gaps

- The backgrounds are much looser than round 2, but some sweeping strokes still repeat.
- The corner flourish and the clasp are reused from round 2. They were painted at 4 MP, so they are still sharp at 2×.
- The hover button and the button sprig were repainted once. The first tries are on the share in `rejected/`: the
  hover came out gold, and the sprig as a solid shell.
