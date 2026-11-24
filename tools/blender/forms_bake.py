# Transformed forms detail bake (wiz-war-8ew.4). Run after forms.py. The forms share materials ("team",
# "skin"...), and the bake rewires each material to its model's maps, so each form is baked in its own copy of
# the file: open source/forms.blend, keep one form, bake it, save source/forms-<id>.blend, export its .raw.glb.
#   FORM = "golem"; exec(open("<share>/scripts/forms_bake.py").read(), g)
# The bake itself is detail_bake.py; these are the forms' settings.
import bpy

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
FORM = globals()["FORM"]
COLLECTION = f"form-{FORM}"
PREFIX = COLLECTION
FLAT = {"eye", "team-glow", "wolf-eye", "ghost-eye", "slime", "mist", "mist-core"}
# material: (kind, size, bump strength, shade contrast); kinds in detail_bake.py
DETAIL = {
    "team": ("folds", 11, 0.6, 0.18),
    "robe": ("folds", 11, 1.0, 0.35),
    "cloth-dark": ("folds", 11, 1.0, 0.35),
    "tunic": ("folds", 11, 1.0, 0.35),
    "beard": ("folds", 110, 0.9, 0.3),
    "hair": ("folds", 110, 0.9, 0.3),
    # wild fur: hanging strands bent every which way by a strong noise warp, not even stripes
    # shallow, and different per shade (strand width, warp, depth) so the depth isn't one even pattern
    "fur": ("wave", ("X", 30, 9), 0.45, 0.2),
    "fur-light": ("wave", ("X", 40, 6), 0.3, 0.14),
    "fur-dark": ("wave", ("X", 22, 12), 0.55, 0.24),
    "golem-stone": ("voronoi", 30, 0.7, 0.3),
    "golem-dark": ("voronoi", 30, 0.7, 0.3),
    "skin": ("noise", (40, 40, 40), 0.05, 0.03),
    "claw": ("noise", (60, 60, 60), 0.1, 0.05),
    "leather": ("noise", (120, 120, 120), 0.3, 0.12),
    "wood": ("noise", (300, 300, 18), 0.6, 0.25),
    "stone": ("noise", (60, 60, 60), 0.4, 0.15),
    "earth": ("noise", (90, 90, 90), 0.5, 0.2),
    "grass": ("noise", (200, 200, 20), 0.3, 0.12),
    "mushroom": ("noise", (80, 80, 80), 0.15, 0.06),
    "gold": ("noise", (150, 150, 150), 0.1, 0.05),
}

for c in list(bpy.data.collections):
    if c.name.startswith("form-") and c.name != COLLECTION:
        for o in list(c.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(c)
exec(open(f"{SHARE}/scripts/detail_bake.py").read(), globals())
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/forms-{FORM}.blend")
lc = next(c for c in bpy.context.view_layer.layer_collection.children if c.name == COLLECTION)
bpy.context.view_layer.active_layer_collection = lc
bpy.ops.export_scene.gltf(filepath=f"{SHARE}/export/models/{COLLECTION}.raw.glb", export_format="GLB", use_active_collection=True, export_yup=True,
                          export_apply=False, export_animations=True, export_animation_mode="NLA_TRACKS", export_draco_mesh_compression_enable=False)
