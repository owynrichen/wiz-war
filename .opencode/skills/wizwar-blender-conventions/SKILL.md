---
name: wizwar-blender-conventions
description: Base rules for any Wiz-War art work done through the blendermcp server - shared folder paths, units, naming, the team material, colours, and safe scene handling. Load before any other wizwar-* skill.
---

# Wiz-War Blender conventions

Source of truth: `docs/3d-style-guide.md` (3D) and `docs/release/art-replacement-brief.md` (2D). Re-read the relevant section when unsure; this skill summarises them.

## Machines and the shared folder

Blender runs on a separate Windows PC, reached through the `blendermcp` MCP server. It cannot see this repo, and this repo cannot see its disk. Files move through a shared NAS folder configured in `data/art/share.json`.

- Before any art or GPU job (Blender, ComfyUI, audio generation, share sync), run `npm run art:check-pc` (`tools/check-artpc.mjs`). It checks ComfyUI and its queue, the Blender MCP port and the share (mounting it if needed), and prints hints when WARP is down. Stop and tell the user if it fails. Addresses come from `tools/artpc.mjs` (WARP defaults `100.96.0.3` for the art PC, `smb://owynrichen@192.168.1.245/Shared_Drive` for the NAS); never hard-code an IP, hostname or SMB URL — override with `WIZWAR_COMFY_URL`, `WIZWAR_BLENDER_HOST`, `WIZWAR_SHARE_URL` or `tools/artpc.local.json`. See `docs/architecture/remote-access.md`.
- Run `npm run art:paths` to get both sides' paths. Use the `blender` paths inside `execute_blender_code` and the `dev` paths in shell commands. Never hard-code `Y:/` or `/Volumes/Shared_Drive`.
- Layout: `source/` for `.blend` files, `export/{models,boards,cards,tokens}/` for deliverables, `review/` for screenshots and renders.
- `npm run art:sync [-- kind] [--dry-run]` copies newer exports into the repo. If it says the share is missing, run `npm run art:check-pc` (it mounts the share), or ask the user to mount it, or set `WIZWAR_ART_SHARE_DEV`.
- Save every asset as `source/<id>.blend` so work survives between sessions.
- Record sources in the repo: `npm run art:sync -- source` copies `source/` into `art-source/`, which Git LFS stores (`.gitattributes`). Commit it with the asset's export. On a fresh clone, run `git lfs install --local`; if the beads `pre-push` hook blocks that, add `git lfs pre-push "$@"` to the hook by hand, before the beads section, replaying stdin as `.git/hooks/pre-push` does in the main checkout.

## Units, orientation, naming

- 1 Blender unit = 1 board square. Origin at the centre of the base, at floor level. Blender is Z-up; the glTF exporter converts to +Y up. Model facing -Y in Blender (exports as +Z forward).
- Asset ids come from `tools/art-manifest.ts` (for example `wizard`, `wall`, `trap-booby-trap`, `item-<card>`, `dropped-item`). Check the id in `data/art/manifest.json` before starting. One collection per asset, named with the id.
- Any surface that shows player colour uses a material named exactly `team`, left a neutral light base colour. The client tints it. Never bake player colours into textures.
- Sector glow (cracks along printed walls and similar) uses a material named exactly `sector-glow`: white base and white emission. The client tints it with the sector's colour. Two-sided pieces (walls) use `sector-glow-a` (front, Blender -Y / glTF +Z) and `sector-glow-b` (back), each tinted with the sector that face looks into. Keep the two materials slightly different (for example roughness 1.0 vs 0.99): `gltf-transform optimize` merges identical materials and would lose the `-b` name.
- Mesh material slots: set them before `bm.to_mesh()`. In Blender 5, `me.materials.clear()` afterwards resets every face to slot 0.
- Wizard kit variants (`<slot>-<variant>` parts): add the part in `tools/blender/wizard.py` and its name in `data/art/wizard-kit.json`. The lobby picker, the server's validation and the 3D view all read that list, and `check-models` fails if a listed part is missing from the model.
- Prefer a script in `tools/blender/` over one-off edits, so pieces can be rebuilt (see `trim_sheet.py`, `wall.py`). Copy it to the share's `scripts/` folder and run it with `exec(open(...).read(), g)`.

## Colours

School accents: Elemental `#ff8a3d`, Mentalism `#c77dff`, Mutation `#7cd67c`, Conjuring `#4fc3f7`, Thaumaturgy `#ffd54f`, Cantrip `#f3c96b`. Sector glow colours: red, yellow, purple, blue, green (match the board art). Player colours must stay distinguishable for colour-blind players.

## Working with blendermcp safely

- Inspect first: `get_objects_summary`, `get_blendfile_summary_datablocks`, then `get_object_detail_summary`. Don't modify or delete existing objects without asking.
- Prefer dedicated tools; use `execute_blender_code` for building geometry. It must assign a dict to `result`.
- Work in small steps and check visually with `get_screenshot_of_area_as_image` (`VIEW_3D`) after each step.
- Use `search_api_docs` / `get_python_api_docs` instead of guessing `bpy` signatures (Blender is 5.x).

## Workflow and tracking

Asset flow: conventions → `wizwar-model` → `wizwar-texture` → `wizwar-rig-animate` (wizards and forms, plus animated props) → `wizwar-export` → `wizwar-art-review`. 2D deliverables use `wizwar-2d-render`.

Track each asset as a beads issue under `wiz-war-8ew` (3D) or `wiz-war-830` (2D). Claim it with `bd update <id> --claim`, and close it only after review.
