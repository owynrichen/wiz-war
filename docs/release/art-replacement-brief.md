# Art Replacement Brief (wiz-war-830.1)

The game currently renders **scanned images of the published Wiz-War (8th ed.)
cards and boards** from `assets/`. These scans are for private/development use
only. Spec Clarification 1 calls for **new original art** that matches the
original game's style. The game elements themselves (card layout, icons, board
geography, and rules text semantics) must stay faithful.

This brief lists everything an artist would need to deliver, and how the new
art plugs into the game.

## Deliverables

### 1. Card faces: 91 unique cards (156 cards in the base deck)

| School | Unique cards | Notes |
|--------|--------------|-------|
| White Cantrip | 12 | Always in the deck |
| Alchemy | 18 | Magic stones, items |
| Conjuring | 19 | Creations (bushes, walls, traps) |
| Elemental | 16 | Fire and water, walls |
| Mentalism | 16 | Mind spells, energy |
| Mutation | 19 | Transformations |
| Thaumaturgy | 21 | Mixed classic spells |

Some names appear in more than one school (for example Create Wall, Dispel,
Energy cards); each school's copy uses that school's seal. Energy cards (values
4, 5, and 6) can share one illustration per value.

Each card needs an illustration plus a card frame showing:

- the type icon (attack, counter, neutral, item, or energy)
- the title
- the range icon (caster, adjacent, LOS, or anywhere)
- traits
- the rules text box
- the school seal
- the energy value (when the card has one)
- the duration icon (instant, temporary, or permanent)

The rules text should be **re-typeset by us** from `data/cards/schools/*.json`,
not taken from the scans. That way the frame can be a template and the text
stays editable. Whether the wording itself can be reused is a licensing
question; see `licensing-review.md`.

**Format:** PNG, 670×1040 px (same aspect ratio as today's scans), with a
layered source file. One frame template per card type, plus 91 illustrations.

### 2. Sector boards: 5 colours × 2 sides = 10 boards

Each board is a 5×5 grid. Walls, doors, the home base, and treasure-start
squares must sit **exactly** where `data/boards/sectors.json` places them. That
data drives the rules, and the art must agree with it.

The boards are **floors only**. Walls, doors, columns and portals are 3D models
drawn on top in both the 3D and 2D views, so the board art paints the floor
under and around them: grey flagstones crossed by cracks glowing in the sector
colour, the home base and treasure-start markings, and the sector's character
(a faint wash of its colour, worn paths, scorch or moss). Where a wall stands
the floor can show its footing, but not the wall itself.

**Format:** square PNG at 1900×1900 px or larger. The grid must fill the image
edge to edge, because the client stretches each image over 5×5 cells.

### 3. Tokens and figures (currently drawn as simple shapes or emoji)

- Wizard tokens in 5 colours, plus 6 transformed forms: Big Man, Golem,
  Werewolf, Slime, Gnome, and Mist.
- Treasures (one per player colour).
- Object markers: Rosebush, Thornbush, Stone Block, Dust Cloud, Tacks,
  Booby Trap (face down and face up), and the dropped item marker.
- Edge overlays: created wall, destroyed wall, Wall of Fire, sealed door,
  crack.
- Status icons: stun, energy tokens, hat (ownership).

**Format:** SVG preferred, or PNG at 128 px.

**Drawn from the 3D models:** every token for a piece that has a 3D model is not
delivered as 2D art. The 2D board draws the model as seen from straight above,
rendered live in the browser (wiz-war-8ew.31), so 2D always matches 3D in every
player colour, wizard look, form and state. That covers wizards and forms,
treasures, object markers, traps, dropped items, created and destroyed walls
and sealed doors. In the manifest these tokens name their model (`from`) and
share its approval. Only the Wall of Fire, crack marker, stun, energy token and
card back still need 2D art.

**Look:** wizard and form tokens are the 3D miniatures themselves, seen from
above (see below), so they have the chibi style of "Miniature look" in
`docs/3d-style-guide.md`. Any 2D figure art (card illustrations) should match
it: about 2.5 heads tall, a big head under an oversized hat, soft rounded
shapes, flat colour with soft painted shading.

### 4. UI chrome (optional)

A logo/title treatment, a card back, and a parchment/stone panel texture.

## Style guide (to agree with the artist)

- The mood is a mystic underground labyrinth: dark stone corridors with
  glowing runes. Cards use colourful, slightly cartoonish illustrations framed
  by parchment. Figures (wizards, transformed forms) are chibi, matching the 3D
  miniatures.
- Each school keeps a consistent colour and motif on its seal and frame accent.
- Player colours must stay distinguishable for colour-blind players. We need to
  pick a palette and verify it.
- Card text must stay readable at 112 px wide in the hand view. Card hover
  previews scale cards up 1.6×.

## Integration plan (engineering)

1. **Done (draft):** `data/art/manifest.json` maps each card id, sector id, and
   token kind to an image, with `source` (`scan`, `procedural`, or `original`),
   `status`, and `approval`. Run `npm run art:manifest` to regenerate it; this
   keeps existing approvals.
2. **Done:** the client resolves card and board images through the manifest
   (`artFor()` in `packages/engine/src/art.ts`).
3. **Available, not yet enforced:** `npm run art:check -- --production` fails
   if any entry is still a scan or isn't approved. Add it to the release build
   once the art work resumes.
4. **Deferred** (wiz-war-830.6): record art sign-off (FR-004) by setting
   `approval: { by, date, checklist }` per entry, with a small review UI.

## Acceptance

- [ ] All 91 cards, 10 boards, and the token set have been delivered and
      approved in the manifest.
- [ ] Board art has been checked against `sectors.json` using the board debug
      overlay (wiz-war-3e3.6).
- [ ] The production build contains no scanned assets.
- [ ] Stakeholder sign-off has been recorded (SC-004).
