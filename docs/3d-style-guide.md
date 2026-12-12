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
  | Hexcraft    | `#e05aa8` |
  | Chaos       | `#9fa8ff` |
  | Necromancy  | `#9cf0d0` |

- **Player colours** come from the game (`colorHex` in `Board.tsx`). Don't
  bake them into textures: name the material `team` and the client tints it.
- **Sector glow** works the same way: name the glow material `sector-glow`
  (white, emissive) and the client tints it with the sector's colour. A piece
  with two faces that can sit between sectors (walls) uses `sector-glow-a`
  for its front (+Z) and `sector-glow-b` for its back, and each takes the
  colour of the sector it faces. Glow materials are drawn additively, as light.

## Miniatures and tokens

- **Wizards** are tabletop miniatures, about 0.8 squares tall, on a round
  base 0.6 squares across. The base and robe trim are `team` coloured. Make
  them readable from above: a big hat and a clear silhouette.
- **The wizard is a kit:** one model (`wizard.glb`, built by
  `tools/blender/wizard.py`), one rig and one set of clips, with
  interchangeable parts as separate meshes named `<slot>-<variant>`
  (`body-female`, `hat-floppy`, `robe-cloak`...). The game shows one variant
  per slot, plus the shared parts (`base`, `head`, `hands`, `boots`). The
  list lives in `data/art/wizard-kit.json`; `check-models` fails if a part is
  missing from the model. Any one combination stays within the 8k triangle
  budget. Proportions are chibi (about 2.5 heads tall), after painted
  fantasy miniatures: crumpled hats, flowing beards, layered robes, and a
  base with flagstones, grass and mushrooms. Players choose their look in the
  lobby's appearance picker (spec 002): it is saved on their profile, copied
  into each match when it starts, and AI seats get a stable look per match.
  The picker lists whatever `wizard-kit.json` lists, so a new variant needs
  only the model part and a new entry there.
- **Transformed forms** (Big Man, Golem, Werewolf, Slime, Gnome, Mist) use the
  same base. Big Man and Golem may overhang it; Gnome is about half height;
  Mist is translucent.
- **Treasures** are chests, big enough to read at a glance: 0.4–0.5 of a
  square, with `team`-coloured paint, bands or banners. Like the wizard, the
  treasure is a kit: one model (`treasure.glb`) with interchangeable chest
  styles as separate meshes named `chest-<style>`, so each player's treasure
  has its own character as well as their colour:
  - `chest-banded`: a classic domed wooden chest with iron bands, studs and a
    hasp; team-coloured lid panels.
  - `chest-gilded`: an ornate chest with gold corners, feet and filigree,
    painted in the team colour.
  - `chest-runic`: a squat stone coffer carved with runes that glow faintly
    in the team colour.
  - `chest-strongbox`: a heavy riveted iron strongbox with a big padlock and a
    team-coloured seal.
  - `chest-hoard`: no lid at all, a heaped pile of gold coins and gems spilling
    from a team-coloured sack.

  Each style is recognisable from above (the 2D board draws it top-down) by
  shape as well as colour. Players choose their chest style in the lobby's
  appearance picker, next to their wizard's look, and AI seats get a stable
  style per match, as wizard looks do. Any one style stays within the
  treasure budget. A carried treasure shows on the wizard as a small version
  of the same chest (or a sack for the hoard) on their back, about 0.2 of a
  square. Treasures animate when dropped (bounce and settle) and when picked up
  (lift and shrink onto the carrier).
- **Traps** are models, not just tokens. Each trap card gets its own model in
  the card art's style (base game: Booby Trap, a ring of spikes springing from
  a pressure plate). Its manifest id is `trap-<card>`. Sizes go up to 0.7 of a
  square, without hiding walls.
  - **Hidden information comes first.** Opponents only ever see the generic
    face-down token (`trap`), a thick parchment disc with a dark rune, about
    0.45 of a square. The server never tells them which tokens are real. The
    owner sees their real trap's model ghosted (semi-transparent) on its
    token, and blank tokens as plain grey discs.
  - **Animations:**
    - `appear`: when cast, the model unfolds or rises out of its token.
    - `trigger`: when sprung, the spikes snap up and the token flips to reveal
      it.
    - `vanish`: when dispelled or destroyed, the model dissolves or crumbles
      back into the token, then the token sinks away.
- **Dropped items** each get their own model in the card art's style: Large
  Rock, Wizardblade, Master Key, Fire Cloak, each Magic Stone, Universal
  Solvent, Null Powder, Handful of Tacks, Bloodshard, and the rest. Their ids
  are `item-<card>`. `dropped-item` stays as the fallback. They are about 0.3
  of a square, lying on the floor in a corner of the square.
- **Board objects** (rosebush, thornbush, stone block, tacks, dust cloud) fill
  at most one square and must not hide the walls around them. They grow in
  when created (sprouting, rising, scattering), and wither, crumble or blow
  away when destroyed.
- **Walls, columns, doors and portals** are the bulk of what's on screen, so
  they must be stylized, never flat solid colours or plain boxes:
  - **Printed walls:** low dungeon walls of fitted, slightly irregular stone
    blocks with chipped edges and mortar lines. Each sector's glow colour seeps
    faintly through the cracks along the base, matching the board art. Use a
    shared stone trim sheet, with a bevelled or crenellated top edge so they
    read from above.
    Each face is uplit by the sector it faces: a glow strip along the base
    and a panel whose light fades upward over the lower stones. Damage shows
    before a wall falls: `wall-cracked` (1–2 of its 5 cracks: shifted and
    chipped blocks, a little rubble) and `wall-broken` (3–4: missing top
    stones, a rubble pile). All three are built by `tools/blender/wall.py`,
    each in three looks (`wall`, `wall-b`, `wall-c`, `wall-cracked-b`, ...):
    the original, a tighter bond with moss at the foot, and long overhanging
    coping slabs. The client picks a look per wall position (`lookAt` in
    `pieceModels.ts`), one instanced group per look.
  - **Created walls** (Create Wall, Wall of Stone and similar): plainly magic,
    not masonry. A row of tall, pointed crystals of translucent, glowing energy
    in the colour of the wizard who cast it, with runes floating inside and a
    glow along the base, lighting the floor around it. Damage is structural,
    not painted on, and every break shows the glowing core: one crystal
    shears (its top tilts and slides off a slanted break) at 1 crack; one
    snaps to a jagged stump with shards on the floor and another shears at 2;
    another snaps and one shears hard at 3, when the wall also dims and
    flickers. Built by `tools/blender/created_wall.py`.
  - **Columns:** carved pillars with a base, a shaft and a capital (or a
    stacked-stone post), with a little moss or soot. They should feel like the
    corner posts of the board art, not cylinders. Three looks, picked per
    position like the walls (`tools/blender/column.py`): the stacked post,
    `column-b` (broken top, a capital chunk propped against its foot) and `column-c`
    (octagonal carved pillar, heavier moss).
  - **Doors:** banded wooden doors with iron hinges, studs and a ring pull, in
    a stone frame. Animations: `open` (swing on the hinge), `close`, and `seal`
    (chains wrap across and purple runes ignite). Sealed doors keep glowing.
  - **Portals:** a carved stone arch or ring with orange or violet energy
    swirling inside it, an animated shader with sparks. They should be visible
    from every camera angle. Animations: `idle` (swirl) and `travel` (a flash
    as a wizard passes through).
  - **Walls of Fire and destroyed walls:** animated flame sheets, not glowing
    boxes, and scattered rubble that matches the wall's stone.
  - Walls, columns and doors share one stone or wood trim-sheet texture, so
    every piece looks consistent and can be instanced (see Technical rules).
- **Table pieces** (table, die, life dial) frame the board and must not
  compete with it for attention.

## Miniature look (chibi)

Decided while building the wizard kit (wiz-war-8ew.18, .22, .23). Transformed
forms, and any other figure, should follow the same rules.

- **Proportions:** chibi, about 2.5 heads tall. The head is big; the body is
  short and wide at the hem; hands and boots are chunky mittens and stubs. The
  hat is the biggest shape and is about as tall as the body, so the figure
  reads from above at a glance.
- **Soft, rounded forms, not faceted ones.** Use smooth shading everywhere.
  Shapes are swept along curves (robes, sleeves, hats, beards) with gently
  eased tapers, not stacks of straight cylinders.
- **Parts look like one piece.** No open tube ends, no steps or gaps between
  parts, at rest or posed. For example, a sleeve is one curved tube from inside
  the shoulder to the cuff. Its top is a closed, rounded cap that leans in and
  sinks into the robe, and it is weighted partly to the spine, so the shoulder
  stays attached when the arm moves. The elbow blends between the upper arm and
  the forearm, so it bends instead of creasing.
- **Spend triangles where the silhouette is.** If something looks blocky, fix
  that shape (curves, joins) rather than raising segment counts everywhere.
  Global smoothing was tried and backed out: it nearly used up the budget
  without fixing the sleeves.
- **Hand-made irregularity:** small wobbles in hems, brims and beard clumps,
  crumpled hat tips, so pieces look sculpted rather than machine-turned.
- **Colour is flat; detail is baked.** Each material keeps one flat colour.
  Fine detail comes from two baked maps shared by the whole model
  (`tools/blender/wizard_bake.py`): a greyscale shade map (soft occlusion
  within each part, darker hollows in folds and strands) multiplied over the
  flat colour, and a normal map (hanging cloth folds, beard and hair strands,
  wood grain). The shade map stays greyscale so `team` parts still tint. Each
  part is shaded on its own, because swappable parts must never cast baked
  shadows on each other. Eyes, glowing orbs and flames stay flat.
- **Subtle at game zoom.** Painted detail should reward a close look in the
  Library without adding noise at table distance.

The 2D board draws every modelled piece as its model seen from straight above,
rendered live in the browser (wiz-war-8ew.31), so each model is also its own
2D token. Model with that view in mind: a clear silhouette from above, the
`team` colour visible from above, and nothing important hidden under an
overhang. Upright edge pieces whose face is what identifies them (doors,
portals) are drawn in a raised view instead, the camera leaning about 50°
toward their front (`UPRIGHT_TILT` in `packages/client/src/pieceModels.ts`), so
they read as a door or an archway rather than a short wall; their faces must
read from there, on both sides. Card figures of
wizards and forms use the same chibi proportions, big hats and soft shapes (see
`docs/release/art-replacement-brief.md`).

## Technical rules

- **Format:** glTF 2.0 binary (`.glb`) in `assets/models/`, listed in
  `data/art/manifest.json` (`kind: "model"`, `model: "assets/models/<id>.glb"`).
  Ids are fixed by `tools/art-manifest.ts`.
- **Units and orientation:** 1 unit = 1 board square. Origin at the centre of
  the base, at floor level. +Y up, +Z facing forward.
- **Compression:** Meshopt geometry compression (`EXT_meshopt_compression`)
  and WebP textures (`EXT_texture_webp`). Don't use Draco or KTX2: their
  decoders load from a CDN, which the site's security policy blocks. (The
  Meshopt decoder is bundled; it needs `'wasm-unsafe-eval'` in the policy.) For
  example:
  `npx @gltf-transform/cli optimize in.glb out.glb --compress meshopt --texture-compress webp`
- **Budgets** (enforced by `tools/check-models.mjs` in CI):

  | Piece                      | File size | Triangles | Textures      |
  | -------------------------- | --------- | --------- | ------------- |
  | Wizard and transformed forms | 1.5 MB  | 8k        | 1 × 1024² colour (greyscale shade, so `team` tints) + 1 × 1024² normal |
  | Table                      | 1.5 MB    | 4k        | 1 × 2048²     |
  | Wall, column, door, portal (instanced, many on screen) | 256 KB | 500 | shared 1024² trim sheet |
  | Treasure, trap models      | 512 KB    | 3k        | 1 × 1024² shade + 1 × 1024² normal (treasure: one baked atlas for all chest styles) |
  | Dropped items              | 256 KB    | 1k        | 1 × 256²      |
  | Everything else            | 512 KB    | 2k        | 1 × 512²      |
  | Creatures (Bestial Forces) | 512 KB    | 4–6k      | 1 × 1024² set |
  | All models together        | 12 MB     |           |               |

- **Animations:** see the next section. Wizard and form models are rejected
  if a required clip is missing.
- **Materials:** PBR metallic-roughness, mostly rough (painted plastic, stone,
  card). Only spell effects emit light.

## Wizard and form animations

Every wizard model and every transformed form (Big Man, Golem, Werewolf,
Slime, Gnome, Mist) carries these clips, named exactly as shown. The list
lives in `data/art/clips.json`, which both the game and the model check read.

| Group | Clips |
|---|---|
| Locomotion | `idle`\*, `walk`\*, `walk-carrying`\* (treasure on the back), `knockback` (pushed or thrown back), `teleport-out`, `teleport-in`, `portal` (stepping through) |
| Combat | `punch` (unarmed), `weapon-attack` (Wizardblade and similar), `kick`†, `throw` (Large Rock and other thrown items), `block`, `evade` |
| Magic | `cast` (untargeted), `cast-target` (pointing at a target), `counterspell` (a warding gesture when countering), `dispel`, `boost` (an energy flourish), `maintain`\*† |
| Interaction | `open-door`, `close-door`, `hold-door`\*, `pick-up`, `drop`, `use-item`, `read`† |
| Reactions | `hit`, `hit-heavy` (4+ damage), `stunned`\*, `heal`, `transform-in`, `transform-out`, `death` (holds its last frame), `victory` |

\* loops. † optional. Every other clip plays once.

- **Fallbacks:** when an optional clip is missing, the game plays the next one
  in its chain, ending at `idle`. For example: `kick` → `punch` →
  `cast-target` → `cast` → `idle`; `counterspell` → `cast`; `walk-carrying` →
  `walk`; `hit-heavy` → `hit`. The full table is in
  `packages/client/src/animation.ts`.
- **Timing:** one-shots run 0.6–0.9 s; `stunned` and `victory` 1.6 s; `death`
  2.2 s; loops cycle cleanly. Blend time is 0.2 s.
- **No root motion:** the game moves the piece between squares, so clips
  animate in place. One `walk` cycle covers one square at 3.5 squares a
  second (the game scales the walk clips to match). The game slides the
  figure along each step in turn (no hop), first turning it on the spot to
  face the step, and it keeps facing that way when it stops. Knockback slides
  it back without turning; teleports and portals snap.
- **What triggers each clip:** game events. Movement plays `walk` or
  `walk-carrying`; a punch plays `punch`; casting plays `cast`, `cast-target`,
  `counterspell` or `dispel`; items play `weapon-attack`, `throw` or
  `use-item`; doors play `open-door` or `close-door`; damage plays `hit` or
  `hit-heavy`, and stuns play `stunned`; then `death` or `victory`.
- **Stand-ins:** until models exist, the procedural stand-ins act out the same
  states (lunge, bow, spin, shake, topple, and so on), so timings can be
  judged in play now.
- **Reduced motion:** the game shows each state's end pose without movement.

## Effects

Spell effects follow `specs/003-special-effects/spec.md` (wiz-war-txh). In short:

- **Mixed media.** Solid things (rocks, shards, bolts, the fireball's core) are small modelled meshes in the
  miniatures' style. Soft things (fire, smoke, dust, mist, splashes, glows) are painted flipbooks: sprite
  sheets of 4 x 4 frames, 256 px each, rendered in Blender by `tools/blender/fx_*.py` and run through a
  Kuwahara (oil paint) filter, so they read as brushwork rather than renders. Additive sheets (fire, glows)
  are light on black; smoke-like sheets use straight alpha. Sheets ship as WebP in `assets/fx/`, listed in the
  art manifest as `kind: "fx"`.
- **Dramatic but readable.** Big spells wind up on the caster, travel, and hit with a flash of light (a point
  light that lights nearby pieces), sparks, lingering smoke and a short camera shake; the squares involved are
  clear again within about a second.
- **Toolkit** (`packages/client/src/Fx3D.tsx`): flipbook sprites with motion, growth and frame spans; spark
  glows; light flashes; `shake()`; named moments (`fxEvents`: start, impact, end) for sound later. Low-power
  mode thins particles and drops shakes and lights; reduced motion skips travel and shakes.
- **Budgets:** all effect assets together under 3 MB; three big effects at once must hold 60 fps.
- **Review:** in the Library's Spell effects section ("Play effect"), like models.

## Pipeline

1. The artist exports a `.glb` that follows the rules above and runs it
   through `gltf-transform optimize`.
2. Add it to `assets/models/` and set `model`, `source: "original"` and
   `status: "in-review"` on its manifest entry.
3. `node tools/check-models.mjs` checks the file, its budget, and its `rev`
   (content hash; `npm run art:manifest` writes it, and the client adds it to
   the URL so an updated model is never served stale from a cache). The client loads it lazily, and falls back to the procedural stand-in if it fails.
4. Review it in the Library (`/library`, for example `/library/wizards/wizard`, which plays every animation) and in the game (`?view=3d`) against this guide and the art review
   checklist. On approval, set `status: "approved"` and fill in `approval`.
   `npx tsx tools/art-check.ts --production` blocks a public release while
   any model is still a stand-in or unapproved.

For a quick end-to-end check of the pipeline without real art,
`node tools/make-test-model.mjs assets/models/wizard.glb` writes a tiny test
model. Don't commit it.
