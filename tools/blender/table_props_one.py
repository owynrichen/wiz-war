# Rebuild, re-bake and export one table prop in source/table-props.blend, leaving the others as approved
# (wiz-war-so3w). Run on that file with PROP set (e.g. "prop-scroll"); exports export/models/<PROP>.raw.glb and saves.
import bpy

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
PROP = globals()["PROP"]
g = {"SHARE": SHARE, "RUN": False, "__name__": "props"}
exec(open(f"{SHARE}/scripts/table_props.py").read(), g)
tris = g["BUILD"][PROP](g["collection"](PROP))
b = {"SHARE": SHARE, "ONLY": [PROP], "__name__": "props"}
exec(open(f"{SHARE}/scripts/table_props_bake.py").read(), b)
lc = bpy.context.view_layer.layer_collection.children[PROP]
bpy.context.view_layer.active_layer_collection = lc
bpy.ops.export_scene.gltf(filepath=f"{SHARE}/export/models/{PROP}.raw.glb", export_format="GLB", use_active_collection=True, export_yup=True,
                          export_apply=True, export_animations=False, export_draco_mesh_compression_enable=False)
bpy.ops.wm.save_mainfile()
result = {"tris": tris, "bake": b["result"]}
