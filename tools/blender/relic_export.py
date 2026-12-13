# The Mythology relics as dropped-item models (wiz-war-pjh.1.21): each relic collection in mythology-rigged.blend (or
# -textured) is moved to lie in its square's front-left corner, like every dropped item (-0.22, -0.22; see
# card_scenes.py prop()), and exported to export/models/item-mythology-<card>.raw.glb, the id pieceModels.ts asks for.
import bpy

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
RELICS = {"relic-eye-of-horus": ("item-mythology-eye-of-horus", (-1.2, 1.4)), "relic-hermes-sandals": ("item-mythology-hermes-sandals", (-0.7, 1.4)),
          "relic-astrolabe": ("item-mythology-ilmarinens-astrolabe", (-0.2, 1.4)), "relic-thors-hammer": ("item-mythology-thors-hammer", (0.3, 1.4))}
CORNER = (-0.22, -0.22)
result = {}
for cname, (mid, (ox, oy)) in RELICS.items():
    col = bpy.data.collections[cname]
    roots = [o for o in col.objects if o.parent is None]
    dx, dy = CORNER[0] - ox, CORNER[1] - oy
    for o in roots:
        o.location.x += dx
        o.location.y += dy
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(o.name in col.objects and o.type == "MESH")
    path = f"{SHARE}/export/models/{mid}.raw.glb"
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_animations=False)
    for o in roots:
        o.location.x -= dx
        o.location.y -= dy
    result[mid] = path
