# Totem and Draconic, stage 3: texture pass (wiz-war-pjh.1.23, pjh.1.24). Run on source/bf-shapes.blend
# (bf_shapes.py), the same way as mythology_bake.py, whose helpers it reuses: each piece owns its materials; flat
# colours are kept; detail_bake.py bakes one UV atlas per piece with a greyscale painted-shade map (occlusion and
# the material's detail) and a normal map, multiplied over each flat colour, so `team` parts still tint.
#   - the spirits: fur (bear, wolf, cat), feathers (owl, raven) or scales (serpent) on their translucent spirit
#     colour; the stake's wood grain and carving
#   - the Totem Spirit: carved wood grain, its painted faces; its wings painted teal on the wood
#   - the Drake: overlapping scales, a pale ridged belly, horn and claw grain; its wing membranes their own leathery red
# Each piece goes to the origin and out to export/models/<id>.raw.glb. Renders to review/art/totem/texture/ and
# review/art/draconic/texture/, saves source/bf-textured.blend.
import math
import os

import bpy
from mathutils import Vector

g = globals()
SHARE = g.get("SHARE", "Y:/wiz-war-art")
_PIECES = g.get("PIECES")  # before mythology_bake.py sets its own
_B = open(f"{SHARE}/scripts/mythology_bake.py").read()
exec(_B[: _B.index("\nresult = {}")], g)  # detail_for, own_materials, export ...

ANIMALS = ["bear", "cat", "owl", "raven", "serpent", "wolf"]
OFFSET = {f"spirit-{a}": (-2.75 + i * 1.1, 0) for i, a in enumerate(ANIMALS)}
OFFSET.update({"creature-totem-spirit": (-1.0, 1.6), "creature-drake": (1.0, 1.6)})
g["OFFSET"] = OFFSET
MODEL_ID = {}
PIECES = _PIECES or list(OFFSET)
FLAT_KEYS = ("eye", "tongue", "paint")
_base_detail = detail_for


def bf_detail(name):
    n = name.lower()
    for keys, d in [
        (("spirit-bear", "spirit-wolf"), ("wave", ("X", 26, 10), 0.45, 0.2)),  # fur, like the approved Werewolf
        (("spirit-cat",), ("wave", ("X", 34, 8), 0.35, 0.16)),  # short fur
        (("spirit-owl", "spirit-raven"), ("folds", 90, 0.55, 0.22)),  # layered feathers
        (("spirit-serpent", "dr-scales"), ("voronoi", 70, 0.5, 0.22)),  # scales
        (("dr-belly",), ("wave", ("Z", 18, 1), 0.45, 0.2)),  # belly plates
        (("dr-wing",), ("noise", (40, 40, 40), 0.35, 0.18)),  # leathery membrane
        (("bf-wood", "ts-wood"), ("wave", ("X", 9, 5), 0.22, 0.12)),  # fine grain running up the wood, gently carved
    ]:
        if any(k in n for k in keys):
            return d
    return _base_detail(name)


def tint(col, name, colour, test):
    """Give the faces of the piece's body that pass test(local centre) their own material."""
    body = max((o for o in col.objects if o.type == "MESH"), key=lambda o: len(o.data.polygons))
    m = bpy.data.materials.get(name) or mat(name, colour, 0.75)
    body.data.materials.append(m)
    idx = len(body.data.materials) - 1
    ox, oy = OFFSET[col.name]
    n = 0
    for p in body.data.polygons:
        c = body.matrix_world @ p.center
        if test(c.x - ox, c.y - oy, c.z):
            p.material_index = idx
            n += 1
    return n


def mat(name, hexcol, rough=0.75):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    h = hexcol.lstrip("#")
    rgb = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*lin, 1)
    b.inputs["Roughness"].default_value = rough
    return m


result = {}
for name in PIECES:
    col = bpy.data.collections[name]
    for o in [o for o in col.objects if o.type == "CURVE"]:
        for x in bpy.context.view_layer.objects:
            x.select_set(False)
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.convert(target="MESH")
    if name == "creature-drake":  # the membranes, out past the shoulders and above the flank
        result[name + ":wing-faces"] = tint(col, "dr-wing", "#8a3328", lambda x, y, z: abs(x) > 0.17 and z > 0.3 and y > -0.08)
    if name == "creature-totem-spirit":  # the thunderbird wings, painted teal
        result[name + ":wing-faces"] = tint(col, "ts-paint-wing", "#2f8a86", lambda x, y, z: abs(x) > 0.2 and z > 0.62)
    own_materials(col)
    mats = {m.name: m for o in col.objects if o.type == "MESH" for m in o.data.materials if m}
    for m in mats.values():
        m["flat"] = list(m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value)
    flat = {n for n in mats if any(k in n.lower() for k in FLAT_KEYS)}
    spirit = name.startswith("spirit-")
    bake = {"SHARE": SHARE, "COLLECTION": name, "PREFIX": name, "SIZE": 512 if spirit else 1024, "FLAT": flat,
            "DETAIL": {n: bf_detail(n) for n in mats}, "AO_DISTANCE": 0.03, "AO_FLOOR": 0.5}
    exec(open(f"{SHARE}/scripts/detail_bake.py").read(), bake)
    result[name] = {"bake": bake["result"], "export": export(col, name),
                    "tris": sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in col.objects if o.type == "MESH")}

# review renders, the same framing as the shapes stage
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE"
cam = bpy.data.objects.get("cam")
sc.camera = cam


def shot(path, loc, aim, lens=50, ortho=None, res=(800, 800)):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sc.render.resolution_x, sc.render.resolution_y = res
    cam.data.type = "ORTHO" if ortho else "PERSP"
    if ortho:
        cam.data.ortho_scale = ortho
    else:
        cam.data.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


T, D = f"{SHARE}/review/art/totem/texture", f"{SHARE}/review/art/draconic/texture"
cols = [bpy.data.collections[n] for n in OFFSET]
ref = bpy.data.collections.get("ref-wizard")
everything = cols + ([ref] if ref else [])
for c in everything:
    c.hide_render = False
shot(f"{T}/spirits-34.png", (1.5, -5.5, 2.4), (0.0, 0, 0.25), 40, res=(1600, 700))
for name, (cx, cy) in OFFSET.items():
    for c in everything:
        c.hide_render = c.name != name
    base = D if name == "creature-drake" else T
    for v, az in (("front", 0), ("34", 40), ("side", -90), ("back", 180)):
        a = math.radians(az)
        if ref:  # the wizard for scale only in the three-quarter view
            ref.hide_render = not (name.startswith("creature") and v == "34")
        dist = 2.6 if name.startswith("creature") else 1.8
        shot(f"{base}/{name}-{v}.png", (cx + math.sin(a) * dist, cy - math.cos(a) * dist, 0.9 if name.startswith("creature") else 0.6),
             (cx, cy, 0.38 if name.startswith("creature") else 0.24))
    shot(f"{base}/{name}-close.png", (cx + 0.5, cy - 0.9, 0.7 if name.startswith("creature") else 0.5), (cx, cy, 0.45 if name.startswith("creature") else 0.32), 60)
for c in everything:
    c.hide_render = False
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/bf-textured.blend")
