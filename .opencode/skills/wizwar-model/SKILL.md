---
name: wizwar-model
description: Model Wiz-War game pieces in Blender via blendermcp - wizards, transformed forms, treasures, traps, items, board objects, walls, columns, doors, portals, and table pieces - to the style guide's look, sizes and triangle budgets.
---

# Modelling Wiz-War pieces

Load `wizwar-blender-conventions` first.

## Look

Painted tabletop miniatures, not realism: simple bold forms, strong silhouettes, slightly exaggerated proportions. Put detail in the paint, not the geometry. Everything must read from above (the main camera angle).

## Sizes (1 unit = 1 square)

| Piece | Size |
|---|---|
| Wizard | ~0.8 tall, round base 0.6 across, big hat |
| Forms | same base; Big Man and Golem may overhang, Gnome ~half height, Mist translucent |
| Treasure | chest or heap 0.4–0.5; carried version ~0.2 (chest/sack on the back) |
| Trap model | up to 0.7, must not hide walls; face-down `trap` token is a parchment disc ~0.45 |
| Dropped item | ~0.3, lying in a corner of the square |
| Board object | within one square, must not hide surrounding walls |

## Budgets (checked by `tools/check-models.mjs`)

| Piece | Triangles | Textures | File |
|---|---|---|---|
| Wizard and forms | 8k | 1 × 1024² (+ 1 × 1024² normal) | 1.5 MB |
| Table | 4k | 1 × 2048² | 1.5 MB |
| Wall, column, door, portal | 500 | shared 1024² trim sheet | 256 KB |
| Treasure, trap | 3k | 1 × 512² | 512 KB |
| Dropped item | 1k | 1 × 256² | 256 KB |
| Everything else | 2k | 1 × 512² | 512 KB |

Check the count before moving on (evaluated, after modifiers):

```python
import bpy
dg = bpy.context.evaluated_depsgraph_get()
tris = 0
for o in bpy.data.collections["<id>"].all_objects:
    if o.type == 'MESH':
        m = o.evaluated_get(dg).to_mesh(); m.calc_loop_triangles(); tris += len(m.loop_triangles); o.evaluated_get(dg).to_mesh_clear()
result = {"tris": tris}
```

## Recipes

- **Wizard:** block out base, robe (cone/lathe), head, oversized hat, hands. Keep the mesh one piece with clean loops at shoulders, elbows, hips and neck for rigging. Robe trim and base faces get the `team` material. Follow "Miniature look (chibi)" in `docs/3d-style-guide.md` for wizards and forms: ~2.5 heads tall, soft swept shapes, parts that join without gaps (closed shoulder caps, blended elbows), detail baked rather than modelled.
- **Printed walls:** low walls of fitted, slightly irregular stone blocks, chipped edges, bevelled or crenellated top. Created walls: rougher conjured rock with rune areas and real crack fissures, with a rubble variant.
- **Columns:** base, shaft, capital (or stacked stones), never a plain cylinder.
- **Doors:** banded planks, iron hinges, studs, ring pull, stone frame. Pivot on the hinge edge so `open` can rotate it.
- **Portals:** carved stone arch or ring, with a separate inner disc for the swirling energy shader.
- **Traps:** model plus its token; keep parts that animate (spikes, plate) as separate objects or bones.
- Walls, columns and doors share UV space on one trim sheet (see `wizwar-texture`), so lay out UVs with that in mind.

Use modifiers (bevel, mirror, solidify) while working; apply them before export. Apply scale and set the origin to the base centre at Z=0. Save to `source/<id>.blend`.
