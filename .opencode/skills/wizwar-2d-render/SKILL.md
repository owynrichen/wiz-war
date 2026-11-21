---
name: wizwar-2d-render
description: Produce Wiz-War 2D deliverables from Blender via blendermcp - sector board images that match data/boards/sectors.json, 128 px token images, and card illustrations - and bring them into the repo.
---

# 2D renders

Load `wizwar-blender-conventions` first. Spec: `docs/release/art-replacement-brief.md`.

## Sector boards (10: 5 colours × 2 sides)

- Read the sector from `data/boards/sectors.json` and build its 5×5 layout in Blender: grey flagstone floor with glowing cracks in the sector colour, walls, doors, home base and treasure-start squares exactly where the data puts them. Reuse the trim-sheet wall pieces so 2D and 3D match.
- `tools/render_sectors.py` may already do part of this; read it before starting.
- Top-down orthographic camera, ortho scale exactly 5 (the grid fills the frame edge to edge), square output, at least 1900×1900 px, PNG.
- Render to `<blender boards path>/<sector id>.png` with `bpy.ops.render.render(write_still=True)`.
- Check alignment afterwards with the board debug overlay (wiz-war-3e3.6).

## Tokens

Wizards (5 colours) and the 6 forms, treasures, object markers (Rosebush, Thornbush, Stone Block, Dust Cloud, Tacks, Booby Trap face down and face up, dropped item), edge overlays (created wall, destroyed wall, Wall of Fire, sealed door, crack), status icons (stun, energy, hat).

- Render the matching 3D model top-down or at 3/4 view, transparent background (`film_transparent = True`), 128×128 PNG, to `<blender tokens path>/<token id>.png`. Use the ids in `data/art/manifest.json` (`kind: "token"`).
- For player colours, render once per colour by setting the `team` material colour, unless the client tints tokens. Check first.

## Card illustrations (91)

Only the illustration is rendered; the frame, icons and rules text are templated and typeset by the game. Render at the illustration area of a 670×1040 card (check the frame template for the exact window), colourful and slightly cartoonish, to `<blender cards path>/<card id>.png`. Energy cards share one illustration per value (4, 5, 6).

## Bring into the repo

```sh
npm run art:sync -- boards     # or cards, tokens
```

Then update each entry in `data/art/manifest.json` (`image`, `source: "original"`, `status: "in-review"`), and review with `wizwar-art-review`.
