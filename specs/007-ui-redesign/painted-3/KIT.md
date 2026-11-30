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
| Button | `btn-normal`, `btn-hover`, `btn-pressed`, `btn-disabled` (640 × 108–120) | `0 64 fill` | `0 32px` | `stretch` (the middle stretches across) | 120 × 44 | 3-slice: the pointed ends stay fixed and the facets stretch lengthwise. Best height is 54 CSS px. From 44 to 72 px the points get only slightly blunter or sharper. Hover is 120 px tall because of its glow, so let it overflow. Pressed: move the label down by 3 px. |
| Edge tab | `tab.webp` (160 × 354) | `48 32 fill` | `24px 16px` | `round` (the vine rims repeat along the long sides) | 40 × 100 | Vertical. Flip it with `scaleX(-1)` for the right edge. The label is turned 90° in CSS. |
| Portrait ring | `portrait-ring.webp` (256 × 242) | not sliced | — | scale only | 32 × 32 | Put the portrait in a circle at 12.5 % inset, above the ring's flat green centre (`z-index`). The life badge goes bottom-right. |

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
