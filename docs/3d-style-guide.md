# 3D art direction and model guide

Brief for the 3D models epic (wiz-war-8ew). The 3D view should feel like the
physical Wiz-War box on a table: painted miniatures and chunky tokens sitting
on the printed sector boards, lit by a warm lamp.

## Style, taken from the card and board art

- **Painted fantasy, not realistic.** The cards use saturated, hand-painted
  illustration with strong silhouettes and slightly exaggerated proportions.
  Models should read the same way: simple forms, bold shapes, painted texture
  detail rather than modelled detail.
- **Dark stone dungeon with coloured glow.** The sector boards are grey
  flagstones crossed by glowing cracks in the sector colour (red, yellow,
  purple, blue, green). Stone props (walls, columns, stone block) use the same
  cool grey stone. Magic effects glow.
- **Parchment and gold trim.** Card frames are parchment with gold and dark
  ink. Use this for tokens (trap tokens, life dials, item tokens).
- **School colours** for spell effects and accents:

  | School      | Colour    |
  | ----------- | --------- |
  | Elemental   | `#ff8a3d` |
  | Mentalism   | `#c77dff` |
  | Mutation    | `#7cd67c` |
  | Conjuring   | `#4fc3f7` |
  | Thaumaturgy | `#ffd54f` |
  | Cantrip     | `#f3c96b` |

- **Player colours** come from the game (`colorHex` in `Board.tsx`). Don't
  bake them into textures: name the material `team` and the client tints it.

## Miniatures and tokens

- **Wizards** are tabletop miniatures, about 0.8 squares tall, on a round
  base 0.6 squares across. The base and robe trim are `team` coloured. Make
  them readable from above: a big hat and a clear silhouette.
- **Transformed forms** (Big Man, Golem, Werewolf, Slime, Gnome, Mist) use the
  same base. Big Man and Golem may overhang it; Gnome is about half height;
  Mist is translucent.
- **Treasures** are a small chest or gem cluster, `team` coloured, about 0.3
  squares.
- **Trap tokens** are thick cardboard discs, about 0.45 squares across. The
  face-down side is generic; the client tints your own real or blank traps.
- **Board objects** (rosebush, thornbush, stone block, tacks, dust cloud,
  dropped item) fill at most one square and must not hide the walls around
  them.
- **Walls, columns, doors and portals** are the bulk of what's on screen, so
  they must be stylized, never flat solid colours or plain boxes:
  - **Printed walls:** low dungeon walls of fitted, slightly irregular stone
    blocks with chipped edges and mortar lines. Each sector's glow colour seeps
    faintly through the cracks along the base, matching the board art. Use a
    shared stone trim sheet, with a bevelled or crenellated top edge so they
    read from above.
  - **Created walls** (Create Wall, Wall of Stone and similar): rougher, freshly
    conjured rock with faint runes glowing in the caster's school colour,
    clearly different from printed walls. Cracks show as real fissures, with
    rubble at the base, rather than markers.
  - **Columns:** carved pillars with a base, a shaft and a capital (or a
    stacked-stone post), with a little moss or soot. They should feel like the
    corner posts of the board art, not cylinders.
  - **Doors:** banded wooden doors with iron hinges, studs and a ring pull, in
    a stone frame. They swing open when held. Sealed doors show glowing
    purple runes and chains or wards across the planks.
  - **Portals:** a carved stone arch or ring with orange or violet energy
    swirling inside it, an animated shader with sparks. They should be visible
    from every camera angle.
  - **Walls of Fire and destroyed walls:** animated flame sheets, not glowing
    boxes, and scattered rubble that matches the wall's stone.
  - Walls, columns and doors share one stone or wood trim-sheet texture, so
    every piece looks consistent and can be instanced (see Technical rules).
- **Table pieces** (table, die, life dial) frame the board and must not
  compete with it for attention.

## Technical rules

- **Format:** glTF 2.0 binary (`.glb`) in `assets/models/`, listed in
  `data/art/manifest.json` (`kind: "model"`, `model: "assets/models/<id>.glb"`).
  Ids are fixed by `tools/art-manifest.ts`.
- **Units and orientation:** 1 unit = 1 board square. Origin at the centre of
  the base, at floor level. +Y up, +Z facing forward.
- **Compression:** Meshopt geometry compression (`EXT_meshopt_compression`)
  and WebP textures (`EXT_texture_webp`). Don't use Draco or KTX2: their
  decoders load from a CDN, which the site's security policy blocks. For
  example:
  `npx @gltf-transform/cli optimize in.glb out.glb --compress meshopt --texture-compress webp`
- **Budgets** (enforced by `tools/check-models.mjs` in CI):

  | Piece                      | File size | Triangles | Textures      |
  | -------------------------- | --------- | --------- | ------------- |
  | Wizard and transformed forms | 1.5 MB  | 8k        | 1 × 1024²     |
  | Table                      | 1.5 MB    | 4k        | 1 × 2048²     |
  | Wall, column, door, portal (instanced, many on screen) | 256 KB | 500 | shared 1024² trim sheet |
  | Everything else            | 512 KB    | 2k        | 1 × 512²      |
  | All models together        | 8 MB      |           |               |

- **Animations** (wizards and forms): clips named exactly `idle` (loop),
  `walk` (loop, one step cycle per square), `cast`, `hit`, and `death` (plays
  once and holds). Missing clips fall back to `idle`. Keep clips under 2
  seconds, except `idle`.
- **Materials:** PBR metallic-roughness, mostly rough (painted plastic, stone,
  card). Only spell effects emit light.

## Pipeline

1. The artist exports a `.glb` that follows the rules above and runs it
   through `gltf-transform optimize`.
2. Add it to `assets/models/` and set `model`, `source: "original"` and
   `status: "in-review"` on its manifest entry.
3. `node tools/check-models.mjs` checks the file and its budget. The client
   loads it lazily, and falls back to the procedural stand-in if it fails.
4. Review it in the game (`?view=3d`) against this guide and the art review
   checklist. On approval, set `status: "approved"` and fill in `approval`.
   `npx tsx tools/art-check.ts --production` blocks a public release while
   any model is still a stand-in or unapproved.

For a quick end-to-end check of the pipeline without real art,
`node tools/make-test-model.mjs assets/models/wizard.glb` writes a tiny test
model. Don't commit it.
