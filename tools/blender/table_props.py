# Table dressing props (wiz-war-8ew.40, docs/3d-style-guide.md "Everything else": 2k triangles, 1 x 512² each).
# Run inside Blender. Deterministic. Blender axes: Z up, -Y toward the viewer (glTF +Z); 1 unit = 1 board square.
# Each prop is one collection named with its id, origin at the centre of its footprint on the table (z = 0).
# Parts are merged into one mesh per prop (one draw call per material); the client places them round the board
# edge (packages/client/src/TableDressing.tsx).
#
#   prop-candle     a beeswax candle in a brass dish with a ring handle; the flame is its own object, "flame",
#                   origin at the wick, which the client flickers (scale about its base)
#   prop-coins      a small stack and a scatter of gold coins
#   prop-book       a closed leather spellbook with gilt corners, a clasp, a tooled cover and an emblem; built at
#                   real size (the others are miniatures the client scales up)
#   prop-gems       a velvet pouch with spare energy gems spilling out
#   prop-teacup     a porcelain teacup of tea on a saucer
#   prop-dice-tray  a wooden dice tray lined with felt, two spare d4s in it
#   prop-scroll     a rolled scroll tied with a ribbon, an inkpot and a quill
#   prop-marker     a player marker: a turned pawn in the owner's colour ("team") on a wooden foot
# Detail (grain, hammering, leather) comes from the bake, table_props_bake.py.
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

PROPS = ["prop-candle", "prop-coins", "prop-book", "prop-gems", "prop-teacup", "prop-dice-tray", "prop-scroll", "prop-marker"]


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def flat(name, hexc, rough=0.8, metal=0.0, emit=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    rgb = srgb(hexc)
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Emission Color"].default_value = (*rgb, 1)
    b.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*rgb, 1)
    m["flat"] = (*rgb, 1)
    return m


def rot(deg, axis):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def at(x=0.0, y=0.0, z=0.0):
    return Matrix.Translation((x, y, z))


class Part:
    def __init__(self, name, seed=1):
        self.name = name
        self.bm = bmesh.new()
        self.rnd = random.Random(seed)
        self.mats = []

    def m(self, name, *a, **k):
        mat = flat(name, *a, **k)
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def paint(self, fs, mi, smooth=False):
        for f in fs:
            f.material_index = mi
            f.smooth = smooth
        return fs

    def lathe(self, profile, segs, mi, M=Matrix.Identity(4), smooth=True, wob=0.0, caps=True):
        """Turned shape round Z (then placed by M); profile (r, z) from bottom to top. r = 0 ends close the shape;
        caps=False leaves the ends open (a painted band over another surface)."""
        rings = []
        for r, z in profile:
            ring = []
            for i in range(segs):
                a = 2 * math.pi * i / segs
                rr = r * (1 + self.rnd.uniform(-wob, wob)) if r > 0 else 0.0
                ring.append(self.bm.verts.new(M @ Vector((math.cos(a) * rr, math.sin(a) * rr, z))))
            rings.append(ring)
        fs = [self.bm.faces.new((r0[i], r0[(i + 1) % segs], r1[(i + 1) % segs], r1[i])) for r0, r1 in zip(rings, rings[1:]) for i in range(segs)]
        if caps and profile[0][0] > 0:
            fs.append(self.bm.faces.new(rings[0][::-1]))
        if caps and profile[-1][0] > 0:
            fs.append(self.bm.faces.new(rings[-1]))
        return self.paint(fs, mi, smooth)

    def torus(self, R, r, segs, rsegs, mi, M=Matrix.Identity(4), arc=1.0):
        """A ring round Z (arc < 1: an open handle, ends capped)."""
        n = segs + (0 if arc >= 1 else 1)
        rings = []
        for i in range(n):
            a = 2 * math.pi * arc * i / segs
            c, s = math.cos(a), math.sin(a)
            rings.append([self.bm.verts.new(M @ Vector(((R + r * math.cos(b)) * c, (R + r * math.cos(b)) * s, r * math.sin(b)))) for b in (2 * math.pi * j / rsegs for j in range(rsegs))])
        pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if arc >= 1 else [])
        fs = [self.bm.faces.new((r0[j], r1[j], r1[(j + 1) % rsegs], r0[(j + 1) % rsegs])) for r0, r1 in pairs for j in range(rsegs)]
        if arc < 1:
            fs.append(self.bm.faces.new(rings[0]))
            fs.append(self.bm.faces.new(rings[-1][::-1]))
        return self.paint(fs, mi, True)

    def hull(self, pts, mi, smooth=False):
        vs = [self.bm.verts.new(p) for p in pts]
        res = bmesh.ops.convex_hull(self.bm, input=vs)
        for g in res["geom_interior"] + res["geom_unused"]:
            if isinstance(g, bmesh.types.BMVert) and g.is_valid and not g.link_faces:
                self.bm.verts.remove(g)
        return self.paint([g for g in res["geom"] if isinstance(g, bmesh.types.BMFace)], mi, smooth)

    def slab(self, x0, x1, y0, y1, z0, z1, mi, c=0.0, M=Matrix.Identity(4), bottom=True):
        """A box with chamfered top edges, placed by M."""
        lo = [self.bm.verts.new(M @ Vector(p)) for p in ((x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0))]
        mid = [self.bm.verts.new(M @ Vector((p[0], p[1], z1 - c))) for p in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        top = [self.bm.verts.new(M @ Vector(p)) for p in ((x0 + c, y0 + c, z1), (x1 - c, y0 + c, z1), (x1 - c, y1 - c, z1), (x0 + c, y1 - c, z1))] if c > 0 else mid
        fs = [self.bm.faces.new(top)] + ([self.bm.faces.new(lo[::-1])] if bottom else [])
        for i in range(4):
            j = (i + 1) % 4
            fs.append(self.bm.faces.new((lo[i], lo[j], mid[j], mid[i])))
            if c > 0:
                fs.append(self.bm.faces.new((mid[i], mid[j], top[j], top[i])))
        return self.paint(fs, mi)

    def blob(self, c, size, mi, subdiv=2, jit=0.08, floor=0.0):
        r = bmesh.ops.create_icosphere(self.bm, subdivisions=subdiv, radius=1.0)
        for v in r["verts"]:
            k = 1 + self.rnd.uniform(-jit, jit)
            v.co = Vector(c) + Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2] * k))
            v.co.z = max(v.co.z, floor)
        return self.paint(list({f for v in r["verts"] for f in v.link_faces}), mi, True)

    def finish(self, col, name=None):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-6)
        bmesh.ops.dissolve_degenerate(self.bm, edges=self.bm.edges, dist=1e-6)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        name = name or self.name
        me = bpy.data.meshes.get(name) or bpy.data.meshes.new(name)
        me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
        for mat in self.mats:
            me.materials.append(mat)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(name, me)
        col.objects.link(ob)
        me.calc_loop_triangles()
        return ob, len(me.loop_triangles)


def collection(name):
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    for o in list(col.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return col


# ------------------------------------------------------------------------------------------------ candle


def candle(col):
    p = Part("prop-candle", 11)
    brass = p.m("candle-brass", "#c99a3e", 0.4, 0.7)
    wax = p.m("candle-wax", "#f0dfb4", 0.65)
    wick = p.m("candle-wick", "#2a1a10", 0.9)
    # dish: a wide shallow bowl with a rolled lip, a socket in the middle
    p.lathe([(0.0, 0.0), (0.15, 0.0), (0.175, 0.012), (0.185, 0.03), (0.172, 0.036), (0.15, 0.022), (0.07, 0.02), (0.056, 0.03), (0.06, 0.075), (0.072, 0.085), (0.052, 0.088), (0.0, 0.088)], 20, brass)
    # ring handle on the rim
    p.torus(0.045, 0.011, 10, 6, brass, at(0.2, 0, 0.03) @ rot(90, "X"))
    # the candle: a slightly uneven column with a melted, cupped top
    p.lathe([(0.0, 0.08), (0.046, 0.08), (0.047, 0.2), (0.045, 0.33), (0.047, 0.38), (0.04, 0.39), (0.03, 0.375), (0.0, 0.372)], 14, wax, wob=0.03)
    for i in range(3):  # drips down the side
        a = 1.1 + i * 2.1
        h = 0.3 - i * 0.05
        p.blob((math.cos(a) * 0.047, math.sin(a) * 0.047, h), (0.012, 0.012, 0.05), wax, subdiv=1, jit=0.1)
    p.slab(-0.004, 0.004, -0.004, 0.004, 0.37, 0.405, wick)
    ob, n = p.finish(col)
    # the flame: a teardrop, its origin at the wick so the client can stretch it from the base
    f = Part("flame", 12)
    glow = f.m("candle-flame", "#ffc457", 0.5, 0.0, 4.0)
    f.lathe([(0.0, 0.0), (0.018, 0.012), (0.024, 0.035), (0.017, 0.065), (0.007, 0.09), (0.0, 0.105)], 10, glow)
    fo, fn = f.finish(col, "flame")
    fo.location = (0, 0, 0.395)
    return n + fn


# ------------------------------------------------------------------------------------------------- coins


def coins(col):
    p = Part("prop-coins", 21)
    gold = p.m("coin-gold", "#e2b443", 0.35, 0.75)
    R, T = 0.06, 0.012
    prof = [(0.0, 0.0), (R * 0.93, 0.0), (R, T * 0.3), (R, T * 0.7), (R * 0.93, T), (R * 0.8, T * 0.85), (0.0, T * 0.85)]
    # a stack of five, a little out of true
    for i in range(5):
        p.lathe(prof, 16, gold, at(p.rnd.uniform(-0.006, 0.006), p.rnd.uniform(-0.006, 0.006), i * T) @ rot(p.rnd.uniform(0, 360), "Z"), smooth=False)
    # the scatter: flat on the table, two leaning on the stack and on each other
    spots = [(0.15, 0.04, 0, 0), (0.1, -0.12, 0, 0), (-0.04, -0.16, 0, 0), (0.24, -0.1, 0, 0), (-0.14, 0.08, 0, 0), (0.09, 0.08, 14, 40), (-0.07, -0.05, 18, 200)]
    for x, y, tilt, turn in spots:
        lift = math.sin(math.radians(tilt)) * R
        p.lathe(prof, 16, gold, at(x, y, lift) @ rot(turn, "Z") @ rot(tilt, "X"), smooth=False)
    return p.finish(col)[1]


# -------------------------------------------------------------------------------------------------- book


def book(col):
    """Built at real size (8 x 11 in, 1.4 in thick: 4 x 5.5 x 0.7 squares), not scaled up from a miniature."""
    p = Part("prop-book", 31)
    leather = p.m("book-leather", "#6b2a1e", 0.75)
    tooled = p.m("book-tooling", "#58211a", 0.7)
    pages = p.m("book-pages", "#eadcb8", 0.9)
    brass = p.m("book-brass", "#d0a443", 0.4, 0.7)
    W, D, H, C = 2.0, 2.75, 0.7, 0.08  # half width (spine to fore edge), half depth, height, cover thickness
    # covers, a touch bigger than the page block, and a rounded spine along -X
    p.slab(-W, W, -D, D, 0.0, C, leather, 0.02)
    p.slab(-W, W, -D, D, H - C, H, leather, 0.03)
    p.slab(-W + 0.12, W - 0.07, -D + 0.07, D - 0.07, C, H - C, pages)
    arc = [(-W - 0.12 * math.sin(math.pi * k / 8), H / 2 - (H / 2) * math.cos(math.pi * k / 8)) for k in range(9)]
    p.hull([Vector((x + dx, y, z)) for x, z in arc for y in (-D, D) for dx in (0.0, 0.15)], leather, smooth=True)
    # raised bands across the spine
    for y in (-1.6, -0.55, 0.55, 1.6):
        p.hull([Vector((x - 0.025, y + dy, z)) for x, z in arc for dy in (-0.07, 0.07)], tooled, smooth=True)
    # tooled cover: a raised double frame and a lozenge round the emblem
    for inset, w in ((0.28, 0.07), (0.45, 0.04)):
        x0, x1, y0, y1 = -W + inset + 0.1, W - inset, -D + inset, D - inset
        for bx0, bx1, by0, by1 in ((x0, x1, y0, y0 + w), (x0, x1, y1 - w, y1), (x0, x0 + w, y0, y1), (x1 - w, x1, y0, y1)):
            p.slab(bx0, bx1, by0, by1, H - 0.01, H + 0.025, tooled, 0.012)
    cx = 0.05
    p.hull([Vector((cx + x, y, H + z)) for x, y in ((0, 1.35), (0.95, 0), (0, -1.35), (-0.95, 0)) for z in (-0.01, 0.018)], tooled)
    # gilt corners on the front cover, a clasp over the fore edge and a round emblem
    for sx, sy in ((1, 1), (1, -1)):
        x, y = sx * W, sy * D
        p.hull([Vector(v) for v in ((x, y, H - 0.03), (x - sx * 0.55, y, H - 0.03), (x, y - sy * 0.55, H - 0.03), (x, y, H + 0.035), (x - sx * 0.47, y, H + 0.035), (x, y - sy * 0.47, H + 0.035))], brass)
        p.hull([Vector(v) for v in ((x, y, 0.0), (x - sx * 0.5, y, 0.0), (x, y - sy * 0.5, 0.0), (x, y, H - 0.03), (x - sx * 0.5, y, H - 0.03), (x, y - sy * 0.5, H - 0.03))], brass)
    p.slab(W - 0.55, W + 0.05, -0.25, 0.25, H - 0.02, H + 0.04, brass, 0.015)
    p.slab(W, W + 0.06, -0.25, 0.25, H * 0.3, H + 0.04, brass)
    p.lathe([(0.0, H), (0.5, H), (0.53, H + 0.04), (0.4, H + 0.08), (0.0, H + 0.09)], 24, brass, at(cx, 0, 0))
    p.lathe([(0.0, H + 0.08), (0.24, H + 0.08), (0.2, H + 0.12), (0.0, H + 0.13)], 12, tooled, at(cx, 0, 0), smooth=False)
    # not "prop-book": that is a wizard kit part name (data/art/wizard-kit.json), which the client hides unless chosen
    return p.finish(col, "spellbook")[1]


# -------------------------------------------------------------------------------------------------- gems


def gem_points(c, r, h, turn):
    """A cut gem lying on its side: an elongated hexagonal bipyramid with a table facet."""
    pts = []
    for k in range(6):
        a = math.radians(turn + 60 * k)
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r, 0)))
    M = at(*c) @ rot(turn, "Z") @ rot(80, "Y")
    out = [M @ v for v in pts]
    out += [M @ Vector((math.cos(math.radians(60 * k)) * r * 0.45, math.sin(math.radians(60 * k)) * r * 0.45, h * 0.4)) for k in range(6)]
    out.append(M @ Vector((0, 0, -h)))
    return out


def gems(col):
    p = Part("prop-gems", 41)
    velvet = p.m("gems-velvet", "#5b2e6e", 0.85)
    cord = p.m("gems-cord", "#d7b25a", 0.7)
    blue = p.m("gem-blue", "#58b8ff", 0.15, 0.0, 0.6)
    gold = p.m("gem-amber", "#ffbf3d", 0.15, 0.0, 0.6)
    # a slumped pouch with a gathered neck, lying on its side so its mouth faces the gems
    pouch = at(-0.1, 0.05, 0) @ rot(-30, "Z") @ rot(70, "Y")
    p.lathe([(0.0, -0.02), (0.08, 0.0), (0.12, 0.06), (0.115, 0.13), (0.07, 0.18), (0.04, 0.2), (0.06, 0.24), (0.0, 0.235)], 14, velvet, pouch, wob=0.08)
    p.torus(0.045, 0.01, 12, 5, cord, pouch @ at(0, 0, 0.195))
    for v in p.bm.verts:  # rest it on the table
        v.co.z = max(v.co.z, 0.0)
    shift = min(v.co.z for v in p.bm.verts)
    for v in p.bm.verts:
        v.co.z -= shift
    for i, (x, y, r, mi) in enumerate([(0.12, 0.0, 0.05, blue), (0.2, -0.1, 0.042, gold), (0.06, -0.12, 0.045, blue), (0.24, 0.07, 0.038, blue), (-0.02, -0.2, 0.036, gold)]):
        p.hull(gem_points((x, y, r * 0.95), r, r * 1.5, 37 * i), mi)
    return p.finish(col)[1]


# ------------------------------------------------------------------------------------------------ teacup


def teacup(col):
    p = Part("prop-teacup", 51)
    china = p.m("cup-china", "#f2ece0", 0.35)
    band = p.m("cup-band", "#3d64a8", 0.35)
    tea = p.m("cup-tea", "#6a3412", 0.1)
    # saucer with a foot ring and a well
    p.lathe([(0.0, 0.0), (0.09, 0.0), (0.1, 0.008), (0.17, 0.012), (0.2, 0.026), (0.196, 0.032), (0.165, 0.022), (0.1, 0.018), (0.0, 0.018)], 24, china)
    p.lathe([(0.2015, 0.022), (0.2025, 0.028), (0.198, 0.033)], 24, band, caps=False)
    # the cup: a flared bowl on a foot, wall thickness shown at the rim, tea inside
    p.lathe([(0.0, 0.018), (0.05, 0.018), (0.056, 0.028), (0.08, 0.06), (0.105, 0.12), (0.112, 0.145), (0.104, 0.145), (0.098, 0.12), (0.075, 0.065), (0.0, 0.04)], 24, china)
    p.lathe([(0.1045, 0.112), (0.109, 0.128), (0.1115, 0.137)], 24, band, caps=False)
    p.lathe([(0.097, 0.118), (0.0, 0.118)], 24, tea, smooth=False)
    # handle: an open loop on the +X side
    p.torus(0.038, 0.009, 10, 6, china, at(0.112, 0, 0.09) @ rot(90, "X") @ rot(-110, "Z"), arc=0.62)
    return p.finish(col)[1]


# --------------------------------------------------------------------------------------------- dice tray


def d4_points(c, r, turn):
    raw = [Vector((1, 1, 1)), Vector((1, -1, -1)), Vector((-1, 1, -1)), Vector((-1, -1, 1))]
    up = -(raw[1] + raw[2] + raw[3]).normalized()
    q = up.rotation_difference(Vector((0, 0, 1)))
    M = at(*c) @ rot(turn, "Z")
    corners = [(q @ v).normalized() * r for v in raw]
    low = min(v.z for v in corners)
    return [M @ (a.lerp(b, 0.15) - Vector((0, 0, low))) for a in corners for b in corners if a is not b]


def dice_tray(col):
    p = Part("prop-dice-tray", 61)
    wood = p.m("tray-wood", "#7a4a26", 0.7)
    felt = p.m("tray-felt", "#2f5a3a", 0.95)
    ivory = p.m("tray-die", "#efe4c8", 0.45)
    W, D, H, T = 0.4, 0.27, 0.075, 0.035
    p.slab(-W, W, -D, D, 0.0, 0.02, wood)
    p.slab(-W + T, W - T, -D + T, D - T, 0.02, 0.026, felt)
    p.slab(-W, W, -D, -D + T, 0.0, H, wood, 0.008)
    p.slab(-W, W, D - T, D, 0.0, H, wood, 0.008)
    p.slab(-W, -W + T, -D + T, D - T, 0.0, H, wood, 0.008)
    p.slab(W - T, W, -D + T, D - T, 0.0, H, wood, 0.008)
    p.hull(d4_points((-0.1, 0.03, 0.026), 0.085, 20), ivory)
    p.hull(d4_points((0.14, -0.06, 0.026), 0.085, 75), ivory)
    return p.finish(col)[1]


# ------------------------------------------------------------------------------------------------ scroll


def scroll(col):
    p = Part("prop-scroll", 71)
    parch = p.m("scroll-parchment", "#e6d3a3", 0.85)
    ribbon = p.m("scroll-ribbon", "#a8322a", 0.6)
    wood = p.m("scroll-wood", "#5a3418", 0.6)
    glass = p.m("scroll-ink", "#1e2c3c", 0.15)
    feather = p.m("scroll-feather", "#f3eee4", 0.8)
    # rolled scroll lying along X, rollers' knobs at each end
    R, L = 0.055, 0.26
    roll = at(-0.08, 0.06, R) @ rot(-15, "Z") @ rot(90, "Y")
    p.lathe([(R, -L), (R * 1.02, 0.0), (R, L)], 14, parch, roll, wob=0.02)
    p.lathe([(0.0, -0.005), (R + 0.006, 0.0), (R + 0.006, 0.022), (0.0, 0.026)], 14, ribbon, roll @ at(0, 0, -0.011))
    for s in (-1, 1):
        # the knob starts just inside the roll (wiz-war-so3w): its base disc on the roll's end cap z-fought
        p.lathe([(0.0, -0.004), (0.02, -0.004), (0.03, 0.02), (0.02, 0.045), (0.0, 0.05)], 10, wood, roll @ at(0, 0, s * L) @ rot(90 - 90 * s, "X"))
    # a corner of the sheet unrolled a little onto the table
    p.hull([Vector(v) for v in ((-0.3, -0.02, 0.0), (0.14, -0.08, 0.0), (0.16, -0.16, 0.0), (-0.28, -0.1, 0.0), (-0.3, -0.02, 0.004), (0.14, -0.08, 0.004), (0.16, -0.16, 0.004), (-0.28, -0.1, 0.004))], parch)
    # inkpot: a squat bottle with a collar
    ix, iy = 0.22, 0.08
    p.lathe([(0.0, 0.0), (0.07, 0.0), (0.078, 0.03), (0.068, 0.075), (0.035, 0.09), (0.03, 0.1), (0.04, 0.105), (0.036, 0.115), (0.026, 0.112), (0.0, 0.095)], 16, glass, at(ix, iy, 0))
    # quill standing in the pot, leaning back: a shaft and a feather vane
    q = at(ix, iy, 0.07) @ rot(-25, "X") @ rot(10, "Y")
    p.lathe([(0.0, 0.0), (0.004, 0.0), (0.004, 0.42), (0.0, 0.44)], 6, feather, q)
    vane = [(0.0, 0.12), (0.022, 0.16), (0.035, 0.26), (0.03, 0.36), (0.012, 0.43), (0.0, 0.45)]
    p.lathe(vane, 8, feather, q @ Matrix.Diagonal((1.0, 0.2, 1.0, 1.0)))
    return p.finish(col)[1]


# ------------------------------------------------------------------------------------------------ marker


def marker(col):
    p = Part("prop-marker", 81)
    team = p.m("team", "#e8e2d6", 0.55)
    wood = p.m("marker-wood", "#6a4021", 0.6)
    p.lathe([(0.0, 0.0), (0.1, 0.0), (0.105, 0.012), (0.098, 0.03), (0.0, 0.03)], 18, wood)
    p.lathe([(0.0, 0.03), (0.08, 0.03), (0.082, 0.042), (0.06, 0.055), (0.04, 0.09), (0.032, 0.14), (0.045, 0.152), (0.04, 0.162), (0.026, 0.168),
             (0.045, 0.19), (0.05, 0.215), (0.04, 0.24), (0.02, 0.252), (0.0, 0.255)], 18, team)
    return p.finish(col)[1]


BUILD = {"prop-candle": candle, "prop-coins": coins, "prop-book": book, "prop-gems": gems, "prop-teacup": teacup, "prop-dice-tray": dice_tray, "prop-scroll": scroll, "prop-marker": marker}


def build():
    tris = {}
    for pid in PROPS:
        tris[pid] = BUILD[pid](collection(pid))
    return tris


if __name__ == "__main__" or globals().get("RUN", True):
    result = {"tris": build()}
