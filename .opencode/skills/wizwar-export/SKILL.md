---
name: wizwar-export
description: Export a finished Wiz-War piece from Blender to an optimised .glb on the shared folder, sync it into assets/models, check budgets and clips, and update data/art/manifest.json.
---

# Exporting a model

Load `wizwar-blender-conventions` first. Get paths with `npm run art:paths`.

## 1. Prepare in Blender

Apply modifiers and scale, origin at base centre on Z=0, only the asset's collection visible, all actions on NLA tracks, images packed. Save `source/<id>.blend`.

## 2. Export (in Blender, via `execute_blender_code`)

```python
import bpy
bpy.ops.export_scene.gltf(
    filepath="<blender models path>/<id>.raw.glb",
    export_format='GLB', use_active_collection=True, export_yup=True,
    export_apply=True, export_animations=True, export_animation_mode='ACTIONS',
    export_draco_mesh_compression_enable=False,
)
result = {"ok": True}
```

Set the asset's collection active first. Check `get_python_api_docs` for `bpy.ops.export_scene.gltf` if an option name fails; it changes between Blender versions.

## 3. Optimise (on the Mac, on the share)

```sh
npx @gltf-transform/cli optimize "<dev models path>/<id>.raw.glb" "<dev models path>/<id>.glb" --compress meshopt --texture-compress webp --palette false --join false
```

`--palette false` matters: by default `optimize` merges flat-coloured materials into one palette material, which loses names like `team` that the client tints. `--join false` keeps separate meshes separate, so kit parts (`hat-floppy`, see `data/art/wizard-kit.json`) keep their node names. It also merges identical materials (see the `sector-glow-b` note in `wizwar-blender-conventions`).

Never use Draco or KTX2 (their decoders load from a CDN that the site's security policy blocks). Only `<id>.glb` is synced; the `.raw.glb` stays on the share.

Models with nodes the client drives by name (the door's `hinge` and `seal`) also need `--flatten false`, otherwise `optimize` collapses the hierarchy and drops the `hinge` empty.

## 4. Bring into the repo

```sh
npm run art:sync -- models
npm run art:sync -- source
node tools/check-models.mjs
```

Fix any budget or missing-clip failures in Blender and repeat.

`art:sync` reruns `npm run art:manifest` after copying into `assets/`. That refreshes each entry's `rev` (a content hash the client adds as `?v=`, so browsers never keep a stale copy). If you copy files any other way, run `npm run art:manifest` yourself; `check-models` fails on a stale `rev`.

## 5. Manifest

In `data/art/manifest.json`, set the entry for `<id>`: `"model": "assets/models/<id>.glb"`, `"source": "original"`, `"status": "in-review"`. Leave `approval` alone. `npm run art:manifest` keeps these values.

Then hand over to `wizwar-art-review`.
