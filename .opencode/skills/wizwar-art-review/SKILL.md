---
name: wizwar-art-review
description: Review a Wiz-War asset against the style guide and art brief - Blender screenshots, budget and clip checks, in-game Library and 3D view checks - and record the result in beads and the art manifest.
---

# Art review

Load `wizwar-blender-conventions` first.

## In Blender

- `get_screenshot_of_area_as_image` (`VIEW_3D`) from above and at a low 3/4 angle; `render_thumbnail_to_path` into the share's `review/` folder.
- Checklist:
  - Reads clearly from above; strong silhouette; painted look, not realistic.
  - Size matches `wizwar-model`; doesn't hide adjacent walls.
  - `team` material exists where player colour belongs, and nothing else is player-coloured.
  - Glow only on spell effects; correct sector or school colour.
  - Walls, columns and doors use the shared trim sheet.
  - Colour-blind check: compare all 5 team colours side by side in greyscale (or a deuteranopia filter) and make sure they're distinguishable.

## In the repo

```sh
node tools/check-models.mjs
npm run art:check
```

## In the game

Start the dev server and open `/library/<group>/<id>` (for example `/library/wizards/wizard` plays every clip) and the game with `?view=3d`. Check clip timing, blending, the fallback when optional clips are missing, and reduced-motion end poses. For boards, turn on the debug overlay and compare with `sectors.json`.

Also check the piece on the 2D board (`?view=2d`): it's drawn as the model seen from straight above (wiz-war-8ew.31), so it must read clearly from there too, in each player colour and state.

## Record

- Problems: note them on the asset's beads issue and send it back to the right skill.
- Pass: tell the user. Approval is a human decision; set `status: "approved"` and `approval: { by, date, checklist }` only when the user approves. Then close the beads issue.
