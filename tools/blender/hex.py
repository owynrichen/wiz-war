# Hex markers (Malefic Curses, wiz-war-pjh.1.16): one flat marker per hex card, inlaid in the floor of its square.
# A dark slate hexagonal plate with chipped bevel, an inlaid ring in the caster's colour (material `team`) and a
# glowing rune that tells the hexes apart by shape and colour: Amnesia a fading spiral (pale violet), Lethargy a
# crescent moon (sleepy blue), Pain a ring of thorns (red), Teleportation three swirling arrows (gold). Read from
# above first (the 2D board draws it top-down), about 0.8 of a square across, 0.03 high. Each is its own collection
# (`hex-of-<name>`, the engine's hex key) and exports to export/models/<id>.glb; source/hex.blend.
# Run in Blender with SHARE set; result: {id: glb path}.
import math
import os

import bmesh
import bpy

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
OUT = f"{SHARE}/export/models"
os.makedirs(OUT, exist_ok=True)

RUNES = {
    "hex-of-amnesia": "#c9b6ff",
    "hex-of-lethargy": "#6fb2ff",
    "hex-of-pain": "#ff4b4b",
    "hex-of-teleportation": "#ffcc4d",
}


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def material(name, colour, rough=0.85, emit=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(colour), 1)
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*srgb(colour), 1)
        b.inputs["Emission Strength"].default_value = emit
    return m


def solid(name, col, mats, build):
    """A mesh object from `build(bm)` returning faces per material slot index."""
    me = bpy.data.meshes.new(name)
    for m in mats:
        me.materials.append(m)  # slots before bm.to_mesh (Blender 5)
    bm = bmesh.new()
    build(bm)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    return ob


def prism(bm, outline, z0, z1, slot=0):
    """Extrude a closed outline (list of (x, y), counter-clockwise) from z0 to z1."""
    lo = [bm.verts.new((x, y, z0)) for x, y in outline]
    hi = [bm.verts.new((x, y, z1)) for x, y in outline]
    n = len(outline)
    top = bm.faces.new(hi)
    top.material_index = slot
    for i in range(n):
        f = bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
        f.material_index = slot


def band(bm, outer, inner, z0, z1, slot=0):
    """A flat band between two closed outlines with the same number of points (top and both walls)."""
    n = len(outer)
    ot = [bm.verts.new((x, y, z1)) for x, y in outer]
    it = [bm.verts.new((x, y, z1)) for x, y in inner]
    ob = [bm.verts.new((x, y, z0)) for x, y in outer]
    ib = [bm.verts.new((x, y, z0)) for x, y in inner]
    for i in range(n):
        j = (i + 1) % n
        for q in ((it[i], ot[i], ot[j], it[j]), (ob[i], ob[j], ot[j], ot[i]), (ib[j], ib[i], it[i], it[j])):
            bm.faces.new(q).material_index = slot


def strip(bm, pts, width, z0, z1, slot=0, taper=(1.0, 1.0)):
    """A raised stroke along a polyline, `width` wide (tapering from taper[0] to taper[1])."""
    left, right = [], []
    n = len(pts)
    for i, (x, y) in enumerate(pts):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, n - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        d = math.hypot(dx, dy) or 1
        w = width * 0.5 * (taper[0] + (taper[1] - taper[0]) * i / (n - 1))
        left.append((x - dy / d * w, y + dx / d * w))
        right.append((x + dy / d * w, y - dx / d * w))
    prism(bm, left + right[::-1], z0, z1, slot)


def poly(r, n, rot=0.0):
    return [(r * math.cos(rot + 2 * math.pi * i / n), r * math.sin(rot + 2 * math.pi * i / n)) for i in range(n)]


def rune(kind, bm, z0, z1):
    if kind == "hex-of-amnesia":
        # a spiral fading inward, like a thought slipping away
        pts = [((0.03 + 0.21 * t) * math.cos(t * 4.2 * math.pi), (0.03 + 0.21 * t) * math.sin(t * 4.2 * math.pi)) for t in [i / 40 for i in range(41)]]
        strip(bm, pts, 0.045, z0, z1, taper=(0.25, 1.0))
    elif kind == "hex-of-lethargy":
        # a crescent moon with two small stars
        outer = [(0.2 * math.cos(a), 0.2 * math.sin(a)) for a in [math.radians(60 + 240 * i / 20) for i in range(21)]]
        inner = [(0.07 + 0.15 * math.cos(a), 0.04 + 0.15 * math.sin(a)) for a in [math.radians(300 - 240 * i / 20) for i in range(21)]]
        prism(bm, outer + inner, z0, z1)
        for cx, cy, r in ((0.14, 0.12, 0.045), (0.17, -0.06, 0.03)):
            star = [(cx + (r if i % 2 == 0 else r * 0.4) * math.cos(math.pi / 2 + i * math.pi / 4), cy + (r if i % 2 == 0 else r * 0.4) * math.sin(math.pi / 2 + i * math.pi / 4)) for i in range(8)]
            prism(bm, star, z0, z1)
    elif kind == "hex-of-pain":
        # a ring of thorns round a small spiked heart-point
        n = 12
        out = [((0.24 if i % 2 == 0 else 0.15) * math.cos(math.pi * i / n), (0.24 if i % 2 == 0 else 0.15) * math.sin(math.pi * i / n)) for i in range(2 * n)]
        inn = [(0.11 * math.cos(math.pi * i / n), 0.11 * math.sin(math.pi * i / n)) for i in range(2 * n)]
        band(bm, out, inn, z0, z1)
        star = [((0.08 if i % 2 == 0 else 0.03) * math.cos(math.pi / 2 + math.pi * i / 4), (0.08 if i % 2 == 0 else 0.03) * math.sin(math.pi / 2 + math.pi * i / 4)) for i in range(8)]
        prism(bm, star, z0, z1)
    else:
        # three arrows swirling round the centre
        for k in range(3):
            a0 = k * 2 * math.pi / 3
            arc = [(0.17 * math.cos(a0 + t), 0.17 * math.sin(a0 + t)) for t in [i * 1.5 / 12 for i in range(13)]]
            strip(bm, arc, 0.05, z0, z1)
            a = a0 + 1.5
            tip = (0.17 * math.cos(a + 0.35), 0.17 * math.sin(a + 0.35))
            l = (0.25 * math.cos(a), 0.25 * math.sin(a))
            r = (0.09 * math.cos(a), 0.09 * math.sin(a))
            prism(bm, [r, l, tip][::-1] if (l[0] - r[0]) * (tip[1] - r[1]) - (l[1] - r[1]) * (tip[0] - r[0]) < 0 else [r, l, tip], z0, z1)
        prism(bm, poly(0.035, 6), z0, z1)


def build(kind):
    col = bpy.data.collections.new(kind)
    bpy.context.scene.collection.children.link(col)
    stone = material("hex-stone", "#3a3540", 0.9)
    team = material("team", "#e8e4dc", 0.6)
    glow = material(f"{kind}-rune", RUNES[kind], 0.5, 2.5)
    # the plate: a bevelled slate hexagon inlaid flush with the floor
    def plate(bm):
        prism(bm, poly(0.4, 6, math.pi / 6), 0.0, 0.012)
        band(bm, poly(0.4, 6, math.pi / 6), poly(0.37, 6, math.pi / 6), 0.012, 0.018)
        prism(bm, poly(0.37, 6, math.pi / 6), 0.012, 0.016)
    solid(f"{kind}-plate", col, [stone], plate)
    # the caster's ring: a hexagonal inlay and an inner circle, in the team colour
    def ring(bm):
        band(bm, poly(0.345, 6, math.pi / 6), poly(0.31, 6, math.pi / 6), 0.016, 0.026)
        band(bm, poly(0.285, 36), poly(0.265, 36), 0.016, 0.024)
        for i in range(6):  # small studs at the corners
            a = math.pi / 6 + i * math.pi / 3
            c = (0.328 * math.cos(a), 0.328 * math.sin(a))
            prism(bm, [(c[0] + x, c[1] + y) for x, y in poly(0.028, 6)], 0.026, 0.032)
    solid(f"{kind}-ring", col, [team], ring)
    solid(f"{kind}-rune", col, [glow], lambda bm: rune(kind, bm, 0.016, 0.028))
    return col


def export(col):
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(o.name in col.objects)
    path = f"{OUT}/{col.name}.glb"
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format="GLB", export_apply=True, export_yup=True)
    return path


for c in list(bpy.data.collections):
    if c.name in RUNES:
        for o in list(c.objects):
            bpy.data.objects.remove(o)
        bpy.data.collections.remove(c)
result = {}
cols = [build(kind) for kind in RUNES]
for col in cols:
    result[col.name] = export(col)
for i, kind in enumerate(RUNES):  # side by side for review
    for o in bpy.data.collections[kind].objects:
        o.location.x = (i - 1.5) * 1.0
if globals().get("SAVE", True):
    bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/hex.blend")
