---
name: wizwar-2d-render
description: Produce Wiz-War 2D deliverables from Blender via blendermcp - sector board images that match data/boards/sectors.json, card illustrations, and the few tokens with no 3D model (modelled pieces are drawn on the 2D board as live top-down renders of their models) - and bring them into the repo.
---

# 2D renders

Load `wizwar-blender-conventions` first. Spec: `docs/release/art-replacement-brief.md`.

## Sector boards (10: 5 colours × 2 sides)

- Read the sector from `data/boards/sectors.json` and build its 5×5 floor in Blender: grey flagstones with cracks glowing in the sector colour, the home base and treasure-start squares exactly where the data puts them. Floors only: walls, doors, columns and portals are models drawn on top in both views, so don't paint them (a wall's footing on the floor is fine).
- `tools/render_sectors.py` may already do part of this; read it before starting.
- Top-down orthographic camera, ortho scale exactly 5 (the grid fills the frame edge to edge), square output, at least 1900×1900 px, PNG.
- Render to `<blender boards path>/<sector id>.png` with `bpy.ops.render.render(write_still=True)`.
- Check alignment afterwards with the board debug overlay (wiz-war-3e3.6).

## Tokens

The 2D board draws every piece that has a 3D model as that model **seen from straight above, rendered live in the browser** (`packages/client/src/topDown.ts`, wiz-war-8ew.31). So these tokens are never rendered in Blender or delivered as files: wizards and forms, treasure, rosebush, thornbush, stone block, dust cloud, tacks, traps, dropped items, created wall, destroyed wall (rubble) and sealed door. In `data/art/manifest.json` each has `"from": "<model id>"` and shares the model's status and approval, so getting the model right is the whole job. Check the result on the 2D board (`?view=2d`).

- Model so the top-down view reads: a clear silhouette from above, the `team` colour visible from above, nothing important hidden under an overhang. Upright edge pieces identified by their face (doors, portals) get a raised view instead (`UPRIGHT_TILT` in `packages/client/src/pieceModels.ts`): add a new piece like that to the same list in `Board.tsx` (`upright(...)`) and `topDownSpec` in `LibraryPreview3D.tsx`.
- New modelled piece: add its token to `TOKEN_MODEL` in `tools/art-manifest.ts` and draw it with `ModelImage` in `packages/client/src/Board.tsx`.

Only tokens without a model are 2D art: Wall of Fire, crack marker, stun, energy token, card back. Deliver those as SVG (preferred) or 128×128 transparent PNG to `<blender tokens path>/<token id>.png`.

## Card illustrations (91)

Only the illustration is rendered; the frame, icons and rules text are templated and typeset by the game. Render at the illustration area of a 670×1040 card (check the frame template for the exact window), colourful and slightly cartoonish, to `<blender cards path>/<card id>.png`. Energy cards share one illustration per value (4, 5, 6).

## Bring into the repo

```sh
npm run art:sync -- boards     # or cards, tokens
```

Then update each entry in `data/art/manifest.json` (`image`, `source: "original"`, `status: "in-review"`), and review with `wizwar-art-review`.

## Card illustrations and ComfyUI

Card illustrations are staged in Blender and repainted with ComfyUI on the art PC. Setup, the flow and the
lessons from the pilot (dynamic staging, open settings, the 1.88:1 card window, clean renders, explicit prompts)
are in `docs/art-pipeline.md`. Scenes: `tools/blender/card_scenes.py`; prompts, seeds and verdicts:
`data/art/card-illustrations.json`; driver: `npm run art:comfy -- check | run ...` (`tools/comfy.mjs`, workflows in
`tools/comfy/`).

