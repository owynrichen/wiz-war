# Art pipeline: setup and flow

How Wiz-War's art is made: 3D models, effects and card illustrations, from Blender and ComfyUI on the art PC
into the repo and the game. This page covers setting the machines up and the end-to-end flow. The detailed rules
for agents are the `.opencode/skills/wizwar-*` skills; the look is in `docs/3d-style-guide.md` (models, effects)
and `docs/release/art-replacement-brief.md` (cards, boards).

## The machines

| Machine | Runs | Reached from the dev machine by |
| --- | --- | --- |
| Dev machine (Mac) | this repo, the game, OpenCode | - |
| Art PC (Windows, NVIDIA GPU) | Blender 5 with the MCP add-on; ComfyUI | the `blendermcp` MCP server; ComfyUI's HTTP API |
| NAS | the shared folder `wiz-war-art/` | SMB mount on both machines |

Files move only through the shared folder: Blender and ComfyUI can't see the repo, and the repo can't see the
art PC's disks.

## One-time setup

### 1. Shared folder

1. Create `wiz-war-art/` on the NAS share.
2. Mount the share on both machines. On the Mac: `npm run art:check-pc` mounts it from `SHARE_URL` in
   `tools/artpc.mjs` (it appears as `/Volumes/Shared_Drive`). On the art PC, map it as a drive (we use `Y:`).
3. If your paths differ, edit `data/art/share.json` (`roots`) or set `WIZWAR_ART_SHARE_DEV` /
   `WIZWAR_ART_SHARE_BLENDER`. Check with `npm run art:paths`.

Layout (`data/art/share.json` → `layout`): `scripts/` (Blender scripts copied from `tools/blender/`), `source/`
(`.blend` files), `export/models|fx|boards|cards|tokens/` (deliverables), `review/` (renders and screenshots,
including `review/cards/` staging renders and `review/comfy/` ComfyUI results), `comfy/` (scratch for ComfyUI
experiments).

### 2. Git LFS (source files)

`.blend` sources are copied into `art-source/` and stored with Git LFS. On a fresh clone run
`git lfs install --local` (see the conventions skill for the beads `pre-push` hook).

### 3. Blender and the MCP server

1. Install Blender 5 on the art PC and enable its MCP add-on (lab.blender.org "mcp").
2. In OpenCode on the dev machine, configure the `blendermcp` MCP server to reach it, then check with `/mcps`. If a
   long call drops the connection, reconnect from `/mcps`.
3. Long jobs (renders, bakes) are run from a Blender timer and report to a status file in `review/` (see the
   skills); a file reload inside a timer loses Blender's window context, so reload on one tick and work on the
   next, inside `bpy.context.temp_override(window=..., screen=...)`.

### 4. ComfyUI (card illustrations)

1. Install ComfyUI on the art PC (portable or desktop build) and the models the workflows use. Today:
   `flux3-image-klein-int8-convrot.safetensors` (diffusion model), `qwen3vl_4b_int8_convrot.safetensors` (text
   encoder), `flux2-vae.safetensors` (VAE). On 8 GB cards use the int8 models; the nvfp4 ones need an RTX 50-series
   GPU.
2. Let the dev machine reach it: start ComfyUI with `--listen 0.0.0.0` (default port 8188; the desktop app has a
   "listen on all interfaces" setting) and allow the port through Windows Firewall for the private network.
3. Its address is `COMFY_URL` in `tools/artpc.mjs` (default the WARP address); override with `WIZWAR_COMFY_URL` or
   `tools/artpc.local.json`. Away from home see [architecture/remote-access.md](architecture/remote-access.md).
4. Check from the dev machine: `node tools/comfy.mjs check` prints the ComfyUI version, the GPU and the queue, and
   confirms every configured workflow has the nodes the script fills in.
5. **Licensing:** check the licence of every model before making release art with it (some Flux variants are
   non-commercial). Record it in `docs/release/licensing-review.md` (beads `wiz-war-830.3`).

## Workflows in the repo

ComfyUI workflows are committed so results can be reproduced:

1. Build and test the workflow in ComfyUI's editor.
2. Export it in **API format** (Workflow → Export (API); on older builds enable Dev mode, then "Save (API
   Format)").
3. Save it as `tools/comfy/workflows/<name>.api.json` and add an entry to `tools/comfy/comfy.json` with the ids of
   the nodes the script fills in: `image` (the LoadImage node), `prompt` (a text/string primitive), `seed` (the
   sampler) and `save` (the SaveImage node). Node ids are the keys in the exported JSON (nested groups look like
   `128:107`).
4. Run `node tools/comfy.mjs check`, then commit the workflow and `comfy.json` together.

Current workflows: `card-repaint` (FLUX 3 klein image edit: repaints a staging render as a card illustration,
keeping its composition).

## Flows

### 3D models and effects

Script in `tools/blender/` → copy to `scripts/` on the share → run in Blender → export to `export/models` (or
`export/fx`) → `gltf-transform optimize` → `npm run art:sync -- models` (or `fx`) and `-- source` → set the entry
in `data/art/manifest.json` (`in-review`) → `npm run art:manifest` → `node tools/check-models.mjs` → review in
the Library → approve (manifest `approval`). Details: the `wizwar-model`, `wizwar-texture`, `wizwar-rig-animate`,
`wizwar-export` and `wizwar-art-review` skills.

### Card illustrations (wiz-war-830.7.2)

1. **Stage** the card's scene from the game's own models: a scene function in `tools/blender/card_scenes.py`
   (wizards with their look parts, team colours and a pose from one of their animation clips; forms, walls,
   effects; lights; camera). Run it in Blender (a timer job: empty the file on one tick, build and render on the
   next); it renders `review/cards/<scene>.png` and saves `source/card-<scene>.blend`.
2. **Describe** it in `data/art/card-illustrations.json`: the scene's repaint prompt (`variants`), prefixed with the
   shared style text (`style_varied`). Prompts describe our own characters and the setting and mood wanted; never
   use the original card scans as input or reference.
3. **Repaint** with ComfyUI:
   `node tools/comfy.mjs run card-repaint --image <render> --prompt-file <prompt> --seeds 3 --name <scene>`
   Results land in `review/comfy/<scene>-<seed>.png`, about 2.5 minutes each on the art PC (RTX 2070), at about
   2800 x 1490.
4. **Choose** with Owyn; record the seed and verdict on the variant (`seed`, `review`) so it can be reproduced.
5. **Frame** it: card frames, typesetting and translation are being planned (beads `wiz-war-830.7.7`,
   `wiz-war-830.7.3`).

What we learned in the pilot (2026-11-26):

- **The repaint keeps the staging's composition, characters and camera; it changes surface, light and setting.**
  So the composition is decided in Blender. Make it dynamic: strong camera angles (over the shoulder, worm's-eye,
  overhead, low hero shots), near/far scale contrast, subjects cut by the frame like the original cards. Flat
  side-on line-ups stay flat after painting.
- **Leave the setting open.** Stage only what matters (figures, the spell, the key prop, a floor) and let the
  prompt set the place and mood (tower top in a storm, library, forest ruin, sunny courtyard, the labyrinth).
  Variety of context reads well across a hand of cards.
- **Frame for the card's window:** the illustration shows through a 670 x 357 window (1.88:1) between the title bar
  and the text box, edge to edge. Render at 1600 x 850 and keep subjects inside the middle ~90%.
- **Anything in the render survives the repaint,** so stage cleanly: hide the walls' sector glow strips, avoid
  opaque glow spheres and stray props (they come back as odd shapes), extend the floor past the camera's view.
- **Say directional things explicitly** in the prompt (for example "its flames streaming backwards toward the
  caster"); the model otherwise guesses.
- The int8 FLUX 3 klein edit workflow, 16 steps, reference image at 1 MP, gives good brushwork and colour; the
  prompt upsampler is off.

### Sector board floors (wiz-war-830.7.1)

1. **Stage** each sector from `data/boards/sectors.json` with `tools/blender/board_floors.py` (`SECTOR = "<id>"`;
   copy `sectors.json` to the share's `scripts/` too): a 5 x 5 grid of flagstones (whole, halved or quartered at
   random, in subtly varied sector-tinted tones), fissures with glowing cores radiating from the home base, the
   home rune circle, the treasure pads with coins and gems strewn round them, cool dark stone grooves where walls
   stand and wooden sills on pale worn stone where doors stand. It renders `review/boards/<id>.png` straight down,
   edge to edge (orthographic, 2048 x 2048), and saves `source/board-<id>.blend`.
2. **Repaint** with the `card-repaint` workflow and the prompt in `data/art/board-floors.json` (`{colour}`,
   `{doors}` filled in per sector).
3. **Check** with `node tools/check-board-floor.mjs <id> <image>`: it measures wood colour along every border and
   fails if a door lacks its sill or a wall or open border grew one (the repaint sometimes copies a door's look onto
   a similar edge). Doors measure about 70-90% wood, everything else under 3%. If it fails, try another seed.
4. **Review** with an overlay of the grid and the walls from the data (yellow walls, magenta doors) to confirm
   nothing moved, then record the chosen seed in `data/art/board-floors.json`.

What we learned: the repaint keeps the grid, walls, rune and pads exactly in place, but it reads colour as
meaning: brown footings all became wooden beams, so walls are dark stone and only doors are wood. Keep the glow in
the staging soft (strong emission renders white and loses the sector colour); cut cracks into the stone (dark
fissure, thin glowing core) rather than drawing lines on top.

## Troubleshooting

- *Share not found*: mount it, or set `WIZWAR_ART_SHARE_DEV`. The Mac's SMB client can show stale file contents;
  read status files through Blender when in doubt.
- *Copying to the share hangs*: copy in the background with a timeout (the NAS sometimes stalls).
- *ComfyUI, Blender or the share unreachable*: run `npm run art:check-pc`; it names the failing piece and hints at
  WARP or routing problems. Check ComfyUI was started with `--listen 0.0.0.0` and the firewall rule.
- *A workflow fails to queue*: re-export it in API format after any change in the editor, and re-check the node
  ids in `comfy.json`.

## Card icons, seals and card back

1. `node tools/icon-bases.mjs` draws each base (the game's own `drawIconBase`) on parchment;
   `node tools/icon-bases.mjs --masks` draws the same shapes on transparency (`review/icons/masks/`).
2. `node tools/paint-icons.mjs --seeds 2` paints them in ComfyUI (`review/icons/painted/<id>-<seed>.png`).
3. Record the chosen seed as `pick` in `data/art/card-icons.json`.
4. `node tools/import-icons.mjs` cuts each pick out and writes `assets/cards/icons/<id>.webp` with real transparency.
   Icons and seals keep what a background-removal model finds (`tools/cutout.py`, BiRefNet through `uv`), plus any
   darker or saturated part of the base shape it missed. The card back is cut to its card shape.

## Choosing card illustrations

`npm run art:pick` (then open http://localhost:5197) shows each card's paintings side by side: click one or press
1–4 to pick it, ↑/↓ (or j/k) to move between cards, `z` to zoom, `r` to write a repaint note. Picks and notes save
straight into `data/art/card-illustrations.json` (`pick`, `note`); "Import picks into the game" runs
`tools/import-illustrations.mjs`. Cards without a pick keep the painting already in the game.
