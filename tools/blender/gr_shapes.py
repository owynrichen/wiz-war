# Classic Grimoire models, stage 2: detailed shapes (wiz-war-420k.11; blockouts approved by Owyn 2026-12-14). Same
# sizes and spots as gr_blockout.py, with the detail: the veil in three rippling layers with curling tendrils, the
# dagger's ridged blade, curled quillons, wrapped grip and gem pommel, the Shadowstone's inset rune and crystal chips.
#   edge-shadow       Wall of Shadow: a translucent violet-black veil on a square's edge, the size of a wall
#                     (1.12 long, 0.42 high, centred on the edge), rippling, its top fraying into wisps and its foot
#                     pooling into a low shadow mist; the dark core grades to a violet rim
#   item-dagger       Dagger, dropped: a slim steel blade, a small brass crossguard, a leather grip and a round
#                     pommel, lying in the item corner of its square like the Wizardblade (about 0.25 long)
#   item-shadowstone  Shadowstone: the Magic Stone family's rounded pebble (the Visionstone's size and spot), dark
#                     violet-black and cut into broad facets, a faint violet rune glowing on top
# Renders review/art/grimoire/blockout/<id>-<view>.png next to a wall, a Wizardblade and a Visionstone for scale, and
# saves source/gr-shapes.blend. Run on an empty scene (file_job.py with BLEND None, after read_homefile).
import math
import os

import bmesh
import bpy
from mathutils import Euler, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
OUT = f"{SHARE}/review/art/grimoire/shapes"


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def mat(name, hexc, rough=0.7, metal=0.0, emit=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(hexc), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*srgb(hexc), 1)
        b.inputs["Emission Strength"].default_value = emit
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        for a, v in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            try:
                setattr(m, a, v)
            except Exception:
                pass
    return m


def collection(name):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(c)
    return c


def link(ob, col, m):
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    col.objects.link(ob)
    if m:
        ob.data.materials.clear()
        ob.data.materials.append(m)
    return ob


def active():
    return bpy.context.view_layer.objects.active


# ---------------------------------------------------------------------------------------------- edge-shadow
def tendril(col, m, pts, r0, r1):
    cu = bpy.data.curves.new("tendril", "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution = "3D", 1.0, 2
    sp = cu.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for k, (p, cp) in enumerate(zip(pts, sp.points)):
        cp.co = (*p, 1.0)
        cp.radius = r0 + (r1 - r0) * k / (len(pts) - 1)
    sp.use_endpoint_u, sp.order_u = True, min(4, len(pts))
    ob = bpy.data.objects.new("tendril", cu)
    col.objects.link(ob)
    ob.data.materials.append(m)
    return ob


def edge_shadow(x):
    col = collection("edge-shadow")
    core = mat("shadow-core", "#1a1024", 0.9, alpha=0.78)
    mid = mat("shadow-mid", "#3a1f58", 0.8, emit=0.4, alpha=0.55)
    rim = mat("shadow-rim", "#7b3fc4", 0.6, emit=1.5, alpha=0.6)
    # three layered curtains, each rippling in its own phase, the back one darkest and tallest
    for layer, (dy, hgt, phase, m) in enumerate(((0.03, 0.44, 0.0, core), (0.0, 0.40, 1.3, core), (-0.03, 0.34, 2.4, mid))):
        bpy.ops.mesh.primitive_grid_add(x_subdivisions=30, y_subdivisions=8, size=1.0, location=(x, dy, hgt / 2), rotation=(math.radians(90), 0, 0))
        veil = link(active(), col, m)
        veil.name = "veil"
        veil.scale = (1.1 - layer * 0.04, hgt, 1)
        bpy.ops.object.transform_apply(scale=True, rotation=True)
        for v in veil.data.vertices:
            u = (v.co.x + 0.55) / 1.1
            h = (v.co.z - (hgt / 2 - hgt / 2)) / (hgt / 2)  # -1 at the floor, 1 at the top
            v.co.y += 0.03 * math.sin(u * 5 * math.pi + phase) * (0.4 + 0.6 * (h + 1) / 2)
            if h > 0.4:  # the top rolls in soft swells, like smoke
                # soft, rounded swells rather than spikes: a few broad ones per layer
                v.co.z += 0.04 * (0.5 + 0.5 * math.sin(u * (5 + layer) * math.pi + phase)) ** 2 * (h - 0.4) / 0.6
            if h < -0.7:  # the foot spreads a little into the mist
                v.co.y += 0.02 * (-0.7 - h) * (1 if layer % 2 else -1)
        veil.modifiers.new("thick", "SOLIDIFY").thickness = 0.012
    # tendrils of shadow curling up off the top, violet at their tips
    rnd = __import__("random").Random(3)
    for i in range(6):
        u = -0.45 + i * 0.18 + rnd.uniform(-0.04, 0.04)
        z0 = 0.4 + rnd.uniform(0, 0.05)
        pts = [(x + u, 0.0, z0), (x + u + 0.03, -0.02, z0 + 0.06), (x + u + 0.0, -0.03, z0 + 0.12), (x + u - 0.04, -0.01, z0 + 0.16)]
        tendril(col, core, pts, 0.012, 0.003)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.012, location=pts[-1])
        link(active(), col, rim).name = "wisp"
    # the pool of shadow mist along its foot: lumpy, a little wider than the wall
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=8, radius=1, location=(x, 0, 0.0))
    p = link(active(), col, core)
    p.scale = (0.62, 0.15, 0.04)
    p.name = "pool"
    d = p.modifiers.new("lumps", "DISPLACE")
    t = bpy.data.textures.new("pool-noise", "CLOUDS")
    t.noise_scale = 0.12
    d.texture, d.strength = t, 0.4
    return col


# ---------------------------------------------------------------------------------------------- item-dagger
def item_dagger(x):
    col = collection("item-dagger")
    steel, brass, leather, gemm = mat("dagger-steel", "#c9ced6", 0.3, 1.0), mat("dagger-brass", "#b8893a", 0.4, 1.0), mat("dagger-grip", "#5a3a22", 0.8), mat("dagger-gem", "#8a1e2e", 0.2, emit=0.3)
    # the blade: a diamond section with a raised central ridge, tapering to a point, built along +X
    me = bpy.data.meshes.new("blade")
    bm = bmesh.new()
    n = 8
    rings = []
    for k in range(n + 1):
        t = k / n
        xk = 0.035 + t * 0.15
        w = 0.016 * (1 - t ** 1.6) + 0.0005
        th = 0.0035 * (1 - t) + 0.0004
        rings.append([bm.verts.new((xk, 0, th)), bm.verts.new((xk, w, 0)), bm.verts.new((xk, 0, -th)), bm.verts.new((xk, -w, 0))])
    for a, b in zip(rings, rings[1:]):
        for q in range(4):
            bm.faces.new((a[q], a[(q + 1) % 4], b[(q + 1) % 4], b[q]))
    bm.faces.new(rings[0][::-1])
    bm.to_mesh(me)
    bm.free()
    blade = bpy.data.objects.new("blade", me)
    link(blade, col, steel)
    # the crossguard with curled quillon ends, the wrapped grip and a gem in the pommel
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.03, 0, 0))
    g = link(active(), col, brass)
    g.scale = (0.01, 0.06, 0.01)
    g.name = "guard"
    for sgn in (-1, 1):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.008, minor_radius=0.003, location=(0.036, sgn * 0.032, 0), rotation=(math.radians(90), 0, 0), major_segments=10, minor_segments=4)
        link(active(), col, brass).name = "quillon"
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.009, depth=0.06, location=(-0.005, 0, 0), rotation=(0, math.radians(90), 0))
    link(active(), col, leather).name = "grip"
    for k in range(5):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.0095, minor_radius=0.0018, location=(-0.03 + k * 0.012, 0, 0), rotation=(0, math.radians(90), 0), major_segments=10, minor_segments=3)
        link(active(), col, leather).name = "wrap"
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.014, location=(-0.042, 0, 0))
    link(active(), col, brass).name = "pommel"
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.006, location=(-0.054, 0, 0))
    link(active(), col, gemm).name = "gem"
    for o in list(col.objects):
        o.location.rotate(Euler((0, 0, math.radians(35))))
        o.rotation_euler.z += math.radians(35)
        o.location += Vector((x - 0.17, -0.19, 0.014))
    return col


# ---------------------------------------------------------------------------------------------- item-shadowstone
def item_shadowstone(x):
    """The Magic Stone family's rounded pebble (the Visionstone's size and spot), but dark and cut into broad facets,
    with a faint violet rune glowing on its top."""
    col = collection("item-shadowstone")
    gem, glow = mat("shadowstone", "#2a1838", 0.3), mat("shadowstone-glow", "#9a6ad8", 0.4, emit=3.0)
    me = bpy.data.meshes.new("shadowstone")
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.08)
    for v in bm.verts:
        v.co.x *= 1.0
        v.co.y *= 0.85
        v.co.z *= 0.5
    bm.to_mesh(me)
    bm.free()
    s = bpy.data.objects.new("stone", me)
    s.location = (x - 0.22, -0.22, 0.043)
    link(s, col, gem)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.026, minor_radius=0.004, location=(x - 0.22, -0.22, 0.084), major_segments=16, minor_segments=4)
    link(active(), col, glow).name = "rune"
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x - 0.22, -0.22, 0.084))
    r = link(active(), col, glow)
    r.scale = (0.036, 0.005, 0.003)
    r.rotation_euler.z = math.radians(30)
    r.name = "rune"
    # the rune sits in a carved groove, and a few dark crystal chips lie beside the stone
    bpy.ops.mesh.primitive_torus_add(major_radius=0.027, minor_radius=0.006, location=(x - 0.22, -0.22, 0.081), major_segments=16, minor_segments=4)
    link(active(), col, mat("shadowstone-groove", "#120a18", 0.6)).name = "groove"
    rnd = __import__("random").Random(5)
    for k in range(3):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=0, radius=0.012, location=(x - 0.22 + 0.08 * math.cos(k * 2.1), -0.22 + 0.07 * math.sin(k * 2.1), 0.006))
        c = link(active(), col, gem)
        c.scale = (1, 0.8, 1.6)
        c.rotation_euler = (rnd.uniform(0, 1), rnd.uniform(0, 1), rnd.uniform(0, 6))
        c.name = "chip"
    return col


# ---------------------------------------------------------------------------------------------- build and render
sc = bpy.context.scene
cols = {"edge-shadow": edge_shadow(-1.3), "item-dagger": item_dagger(0.3), "item-shadowstone": item_shadowstone(1.3)}
# scale references from the game's own models: a wall beside the veil, the Wizardblade and the Visionstone
refs = collection("refs")
for f, n, x in (("wall.blend", "wall", -1.3), ("items.blend", "item-wizardblade", 0.3), ("items.blend", "item-visionstone", 1.3)):
    path = f"{SHARE}/source/{f}"
    if os.path.exists(path):
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            dst.collections = [n] if n in src.collections else []
        for c in dst.collections:
            e = bpy.data.objects.new(f"ref-{n}", None)
            e.instance_type, e.instance_collection = "COLLECTION", c
            e.location = (x, 0.9 if n == "wall" else 0.45, 0)
            refs.objects.link(e)
tris = {n: sum(len(p.vertices) - 2 for o in c.objects if o.type == "MESH" for p in o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons) for n, c in cols.items()}

sc.render.engine = "BLENDER_EEVEE"
sc.world = sc.world or bpy.data.worlds.new("w")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb("#2b2830"), 1)
for cx in (-1.3, 0.3, 1.3):
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(cx, 0, 0))
    active().data.materials.append(mat("gr-tile", "#5e5a66", 0.95))
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(cx, 0.9 if cx < 0 else 0.45, -0.001))
    active().data.materials.append(mat("gr-tile2", "#4a4650", 0.95))
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3.0
sun.rotation_euler = (math.radians(45), 0, math.radians(25))
sc.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam


def shot(path, loc, aim, lens=50, res=(800, 800)):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sc.render.resolution_x, sc.render.resolution_y = res
    cam.data.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


for name, x, aim, dist in (("edge-shadow", -1.3, (-1.3, 0.3, 0.22), 2.0), ("item-dagger", 0.3, (0.13, -0.05, 0.02), 1.0), ("item-shadowstone", 1.3, (1.1, -0.05, 0.04), 0.9)):
    for v, az, el in (("front", 0, 15), ("34", 40, 30), ("top", 0, 89), ("close", 25, 20)):
        a, e = math.radians(az), math.radians(el)
        loc = Vector(aim) + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist
        shot(f"{OUT}/{name}-{v}.png", loc if v != "close" else Vector(aim) + (loc - Vector(aim)) * 0.5, aim, 50 if name == "edge-shadow" else 60)
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/gr-shapes.blend")
result = {"tris": tris, "refs": [o.name for o in refs.objects]}
