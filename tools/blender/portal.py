# Portal model: a carved stone arch with swirling energy (docs/3d-style-guide.md, wizwar-model skill).
# Run inside Blender with the trim sheet available (source/trim-stone-wood.png, from trim_sheet.py).
# Deterministic. Blender axes: the arch spans X across the board edge, -Y is the front (glTF +Z), Z up,
# origin at the centre of the opening on the floor. It stands between two columns like a door, but taller,
# so it reads from every camera angle.
#
# Materials:
#   stone-trim     the shared trim sheet: pillars and arch stones
#   portal-energy  a white spiral (on black) for the opening and the keystone rune. The client tints it with
#                  the portal's colour, draws it additively (as light) on both sides, and turns the spiral.
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
S = 1024.0
NAME = "portal"
R_IN = 0.3  # inner radius of the arch
SPRING = 0.42  # height where the arch springs from the pillars
PILLAR_X = R_IN + 0.045  # pillar centre
PILLAR_W = 0.09
DEPTH = 0.13
SWIRL = 256


def trim_image():
    im = bpy.data.images.get("trim-stone-wood")
    if not im:
        im = bpy.data.images.load(f"{SHARE}/source/trim-stone-wood.png")
        im.name = "trim-stone-wood"
    im.pack()
    return im


def swirl_image():
    """Spiral arms brightening toward the centre, fading out at the rim: white on black (it's added as light)."""
    y, x = np.mgrid[0:SWIRL, 0:SWIRL]
    u, v = (x + 0.5) / SWIRL * 2 - 1, (y + 0.5) / SWIRL * 2 - 1
    r, a = np.hypot(u, v), np.arctan2(v, u)
    rng = np.random.default_rng(5)
    arms = 0.5 + 0.5 * np.cos(3 * (a + 5.5 * r))
    arms = arms**2.2
    grain = 0.75 + 0.25 * np.cos(11 * (a - 9 * r) + rng.uniform(0, 6))
    core = np.exp(-((r / 0.28) ** 2))
    rim = np.clip((1 - r) / 0.25, 0, 1)
    val = np.clip((0.15 + 0.85 * arms * grain) * rim + core, 0, 1)
    px = np.stack([val, val, val, np.ones_like(val)], -1).astype(np.float32)
    im = bpy.data.images.get("portal-swirl")
    if im:
        bpy.data.images.remove(im)
    im = bpy.data.images.new("portal-swirl", SWIRL, SWIRL, alpha=False)
    im.pixels.foreach_set(px.ravel())
    im.filepath_raw = f"{SHARE}/source/portal-swirl.png"
    im.file_format = "PNG"
    im.save()
    im.pack()
    return im


def stone_material():
    m = bpy.data.materials.get("stone-trim") or bpy.data.materials.new("stone-trim")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.get("trim") or nt.nodes.new("ShaderNodeTexImage")
    tex.name = "trim"
    tex.image = trim_image()
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.85
    return m


def energy_material():
    m = bpy.data.materials.get("portal-energy") or bpy.data.materials.new("portal-energy")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.get("swirl") or nt.nodes.new("ShaderNodeTexImage")
    tex.name = "swirl"
    tex.image = swirl_image()
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 1.0
    b.inputs["Roughness"].default_value = 1.0
    m.use_backface_culling = False
    return m


def build():
    rnd = random.Random(31)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    STONE, ENERGY = 0, 1

    def map_stone(f, k):
        n = f.normal
        if abs(n.y) > 0.6:  # front and back faces: a block tile
            ax = (lambda p: p.x, lambda p: p.z)
            tc, tr = k % 4, (k // 4) % 4
            box = (tc * 256 + 4, tr * 128 + 4, 248, 120)
        else:  # tops, sides and soffits: the worn edge strip
            ax = (lambda p: p.x + p.z, lambda p: p.y)
            box = (8, 516, 1008, 120)
        a = [ax[0](l.vert.co) for l in f.loops]
        b = [ax[1](l.vert.co) for l in f.loops]
        for l in f.loops:
            p = l.vert.co
            ua = (ax[0](p) - min(a)) / max(max(a) - min(a), 1e-6)
            vb = (ax[1](p) - min(b)) / max(max(b) - min(b), 1e-6)
            l[uv].uv = ((box[0] + box[2] * ua) / S, (box[1] + box[3] * vb) / S)

    def solid(ring_lo, ring_hi, k, bottom=False):
        """A block from two matching 4-point outlines (front-left, front-right, back-right, back-left)."""
        vs = [bm.verts.new(p) for p in ring_lo + ring_hi]
        idx = [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)] + ([(0, 3, 2, 1)] if bottom else [])
        fs = [bm.faces.new([vs[n] for n in i]) for i in idx]
        bm.normal_update()
        for i, f in enumerate(fs):
            f.material_index = STONE
            map_stone(f, k + i)
        return fs

    def block(cx, w, z0, z1, d, k, jit=0.004):
        j = lambda: rnd.uniform(-jit, jit)  # noqa: E731
        lo = [Vector((cx + x, y, z0)) for x, y in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))]
        hi = [Vector((cx + x + j(), y, z1 + j())) for x, y in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))]
        return solid(lo, hi, k)

    tops = []
    # pillars: a plinth, two drums and an impost slab, on each side
    for s in (-1, 1):
        cx = s * PILLAR_X
        tops += [f for f in block(cx, PILLAR_W + 0.05, 0.0, 0.06, DEPTH + 0.04, 2) if f.normal.z > 0.5]
        tops += [f for f in block(cx, PILLAR_W, 0.062, 0.24, DEPTH, 5 + s) if f.normal.z > 0.5]
        tops += [f for f in block(cx, PILLAR_W - 0.004, 0.242, SPRING - 0.035, DEPTH, 9 + s) if f.normal.z > 0.5]
        tops += [f for f in block(cx, PILLAR_W + 0.035, SPRING - 0.033, SPRING, DEPTH + 0.025, 12) if f.normal.z > 0.5]

    # arch: wedge stones (voussoirs) round a semicircle, the middle one a taller keystone
    n = 9
    r_out = R_IN + 0.09
    for i in range(n):
        a0, a1 = math.pi * i / n + 0.008, math.pi * (i + 1) / n - 0.008
        key = i == n // 2
        ro = r_out + (0.035 if key else rnd.uniform(-0.006, 0.006))
        pts = lambda r, a: Vector((math.cos(a) * r, 0, SPRING + math.sin(a) * r))  # noqa: E731
        lo = [pts(R_IN, a0) + Vector((0, -DEPTH / 2, 0)), pts(R_IN, a1) + Vector((0, -DEPTH / 2, 0)), pts(R_IN, a1) + Vector((0, DEPTH / 2, 0)), pts(R_IN, a0) + Vector((0, DEPTH / 2, 0))]
        hi = [pts(ro, a0) + Vector((0, -DEPTH / 2 - (0.01 if key else 0), 0)), pts(ro, a1) + Vector((0, -DEPTH / 2 - (0.01 if key else 0), 0)), pts(ro, a1) + Vector((0, DEPTH / 2 + (0.01 if key else 0), 0)), pts(ro, a0) + Vector((0, DEPTH / 2 + (0.01 if key else 0), 0))]
        fs = solid(lo, hi, 20 + i * 2, bottom=True)
        tops += [f for f in fs if (f.calc_center_median() - Vector((0, 0, SPRING))).length > R_IN + 0.05 and abs(f.normal.y) < 0.6]
        if key:
            # a glowing rune on each face of the keystone
            for side in (-1, 1):
                c = pts((R_IN + ro) / 2, math.pi / 2) + Vector((0, side * (DEPTH / 2 + 0.012), 0))
                q = [bm.verts.new(c + Vector((dx, 0, dz))) for dx, dz in ((-0.025, -0.035), (0.025, -0.035), (0.025, 0.035), (-0.025, 0.035))]
                f = bm.faces.new(q)
                f.material_index = ENERGY
                for l, (u, v) in zip(f.loops, ((0.4, 0.35), (0.6, 0.35), (0.6, 0.65), (0.4, 0.65))):
                    l[uv].uv = (u, v)

    bmesh.ops.bevel(bm, geom=list({e for f in tops for e in f.edges}), offset=0.008, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)

    # energy: one panel filling the opening (rectangle below the spring line, semicircle above), UVs centred
    # on the arch's centre so the client can turn the spiral about it
    zc = SPRING
    w = R_IN - 0.005
    outline = [Vector((-w, 0, 0.065)), Vector((w, 0, 0.065))] + [Vector((math.cos(a) * w, 0, zc + math.sin(a) * w)) for a in (math.pi * i / 16 for i in range(17))]
    centre = bm.verts.new((0, 0, zc - 0.1))
    vs = [bm.verts.new(p) for p in outline]
    ring = vs[1:] + vs[:1]  # right foot, round the arch, left foot, back to the right foot
    scale = 2 * (zc - 0.065 + 0.04)
    for a, b in zip(ring, ring[1:] + ring[:1]):
        f = bm.faces.new((centre, a, b))
        f.material_index = ENERGY
        for l in f.loops:
            p = l.vert.co
            l[uv].uv = (0.5 + p.x / scale, 0.5 + (p.z - (zc - 0.1)) / scale)

    me = bpy.data.meshes.get(NAME) or bpy.data.meshes.new(NAME)
    me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
    for m in mats:
        me.materials.append(m)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.get(NAME) or bpy.data.objects.new(NAME, me)
    ob.data = me
    col = bpy.data.collections.get(NAME) or bpy.data.collections.new(NAME)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    if ob.name not in col.objects:
        for c in ob.users_collection:
            c.objects.unlink(ob)
        col.objects.link(ob)
    me.calc_loop_triangles()
    return len(me.loop_triangles)


mats = [stone_material(), energy_material()]
result = {NAME: build()}
