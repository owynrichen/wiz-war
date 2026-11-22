---
name: wizwar-texture
description: UV, paint and material Wiz-War pieces in Blender via blendermcp - hand-painted look on rough PBR materials, the shared stone/wood trim sheet, glowing cracks and runes, parchment tokens, and the team material.
---

# Texturing Wiz-War pieces

Load `wizwar-blender-conventions` first.

## Materials

- Principled BSDF, metallic-roughness. Mostly rough (roughness 0.6–0.9): painted plastic, stone, card, wood. Metal trim can go to metallic 1, roughness ~0.4.
- Only spell effects emit light: sector glow in cracks, runes in school colour, portal energy, fire, sealed-door runes.
- Keep node trees simple enough to export: image texture → base colour / roughness / normal / emission. Procedural nodes don't export; bake them to images first.
- The `team` material stays its own material slot with a plain light base colour (and optional texture for shading detail in greyscale).

## Look

- Hand-painted: flat colour with painted highlights and shadows, edge wear on stone, no photo textures.
- Stone: cool grey flagstone, matching the boards. Printed walls get faint sector-colour glow in base cracks; created walls get school-colour runes.
- Parchment and gold trim with dark ink for tokens (trap token, life dial, item tokens).
- Columns: a little moss or soot.

## Texture sizes

| Piece | Texture |
|---|---|
| Wizard and forms | 1 × 1024² (+ 1 × 1024² normal; see `tools/blender/wizard_bake.py`) |
| Table | 1 × 2048² |
| Walls, columns, doors, portals | shared 1024² trim sheet |
| Treasure, trap | 1 × 512² |
| Dropped item | 1 × 256² |
| Other | 1 × 512² |

## Trim sheet

One file, `source/trim-stone-wood.blend`, holds the shared trim sheet (stone blocks, mortar, chipped edge strips, crack strip with glow mask, wood planks, iron bands). Every wall, column and door UV maps onto it, so all pieces match and can be instanced. Change it only deliberately, then re-export every piece that uses it.

## Baking

1. Smart UV project or hand-unwrap; for the trim sheet, align UVs to its strips.
2. Bake painted detail (or procedural nodes) to the target-size image with Cycles (Diffuse colour only, Emit, Normal from a high-poly if used).
3. Save images next to the `.blend` in the share's `source/` folder and pack them before export. The export step converts them to WebP.

Check visually with `get_screenshot_of_area_as_image` (`VIEW_3D`, material preview), then `render_thumbnail_to_path` into the share's `review/` folder.
