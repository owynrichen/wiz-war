# Treasure model: a kit of chest styles (docs/3d-style-guide.md, Treasures; data/art/treasure-kit.json).
# Run inside Blender. Deterministic. Blender axes: Z up, -Y the front (glTF +Z), origin at the centre of the
# chest's footprint on the floor. About 0.45 of a square wide. Every style carries the player's colour on
# material "team" (tinted by the client); the runic coffer's runes use "rune-glow" (tinted the same).
#
# Collection "treasure", one mesh object per style, named chest-<style>, plus "sack" (the hoard, carried).
# Metals are only partly metallic: fully metallic renders near-black without reflections to show.
import math
import random

import bmesh
import bpy
from mathutils import Vector

NAME = "treasure"
STYLES = ["banded", "gilded", "runic", "strongbox", "hoard"]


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
    return m


MATS = [
    flat("team", "#e8e8e8", 0.6),
    flat("wood", "#7a5634", 0.85),
    flat("wood-dark", "#4e3420", 0.9),
    flat("iron", "#4a4c54", 0.45, metal=0.3),
    flat("gold", "#e0b54e", 0.35, metal=0.3),
    flat("stone", "#8d9097", 0.9),
    flat("stone-dark", "#5d6067", 0.95),
    flat("rune-glow", "#ffffff", 1.0, emit=1.5),
    flat("gem-red", "#d8283c", 0.2),
    flat("gem-blue", "#2f7de0", 0.2),
    flat("gem-green", "#2fbf6a", 0.2),
    flat("rope", "#b89a6a", 0.9),
]
MI = {m.name: i for i, m in enumerate(MATS)}


class Part:
    def __init__(self, name, seed):
        self.name = name
        self.bm = bmesh.new()
        self.rnd = random.Random(seed)

    def mat(self, fs, mat, smooth=False):
        for f in fs:
            f.material_index = MI[mat]
            f.smooth = smooth
        return fs

    def box(self, x0, x1, y0, y1, z0, z1, mat, bottom=False, bevel=0.0):
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        for v in r["verts"]:
            v.co = Vector((x0 if v.co.x < 0 else x1, y0 if v.co.y < 0 else y1, z0 if v.co.z < 0 else z1))
        fs = list({f for v in r["verts"] for f in v.link_faces})
        self.mat(fs, mat)
        if not bottom:
            # sits on something: no face underneath
            for f in [f for f in fs if all(abs(v.co.z - z0) < 1e-6 for v in f.verts)]:
                self.bm.faces.remove(f)
        if bevel:
            # soften the upper edges; the bevel faces take the box's material
            edges = list({e for v in r["verts"] if v.is_valid for e in v.link_edges if all(w.co.z > z0 + 1e-6 for w in e.verts)})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, offset_type="OFFSET", segments=1, affect="EDGES", clamp_overlap=True, material=MI[mat])
        return fs

    def halfcyl(self, x0, x1, cy, cz, r, mat, segs=8, y_scale=1.0):
        """A half-cylinder along X (a domed lid), closed at both ends, flat side down at height cz."""
        ends = []
        for x in (x0, x1):
            ends.append([self.bm.verts.new((x, cy + math.cos(a) * r * y_scale, cz + math.sin(a) * r)) for a in (math.pi * i / segs for i in range(segs + 1))])
        fs = [self.bm.faces.new((ends[0][i], ends[0][i + 1], ends[1][i + 1], ends[1][i])) for i in range(segs)]
        fs += [self.bm.faces.new(ends[0][::-1]), self.bm.faces.new(ends[1])]
        return self.mat(fs, mat)

    def cyl(self, c, r, h, axis, mat, segs=8):
        """A short cylinder (a stud, a coin, a seal) from c along axis for h."""
        c, axis = Vector(c), Vector(axis).normalized()
        q = axis.to_track_quat("Z", "Y")
        rings = [[self.bm.verts.new(c + axis * z + q @ Vector((math.cos(a) * r, math.sin(a) * r, 0))) for a in (2 * math.pi * i / segs for i in range(segs))] for z in (0, h)]
        fs = [self.bm.faces.new((rings[0][i], rings[0][(i + 1) % segs], rings[1][(i + 1) % segs], rings[1][i])) for i in range(segs)]
        fs += [self.bm.faces.new(rings[0][::-1]), self.bm.faces.new(rings[1])]
        return self.mat(fs, mat)

    def blob(self, c, size, mat, subdiv=1, jit=0.15, smooth=True, floor=0.0):
        r = bmesh.ops.create_icosphere(self.bm, subdivisions=subdiv, radius=1.0)
        for v in r["verts"]:
            k = 1 + self.rnd.uniform(-jit, jit)
            v.co = Vector(c) + Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2] * k))
            v.co.z = max(v.co.z, floor)
        return self.mat(list({f for v in r["verts"] for f in v.link_faces}), mat, smooth)

    def gem(self, c, s, mat, spin=0.0):
        """A cut gem: a squat octahedron."""
        c = Vector(c)
        ring = [self.bm.verts.new(c + Vector((math.cos(a + spin) * s, math.sin(a + spin) * s, 0))) for a in (i * math.pi / 2 for i in range(4))]
        top, bot = self.bm.verts.new(c + Vector((0, 0, s * 0.8))), self.bm.verts.new(c - Vector((0, 0, s * 0.9)))
        fs = [self.bm.faces.new((ring[i], ring[(i + 1) % 4], top)) for i in range(4)] + [self.bm.faces.new((ring[(i + 1) % 4], ring[i], bot)) for i in range(4)]
        return self.mat(fs, mat)

    def quad(self, pts, mat):
        return self.mat([self.bm.faces.new([self.bm.verts.new(p) for p in pts])], mat)

    def finish(self, col):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.get(self.name) or bpy.data.meshes.new(self.name)
        me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
        for m in MATS:
            me.materials.append(m)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.get(self.name) or bpy.data.objects.new(self.name, me)
        ob.data = me
        if ob.name not in col.objects:
            for c in ob.users_collection:
                c.objects.unlink(ob)
            col.objects.link(ob)
        me.calc_loop_triangles()
        return len(me.loop_triangles)


W, D = 0.42, 0.28  # chest footprint (x, y)


def banded():
    """A classic domed wooden chest: wood body, team-coloured lid, iron bands over both, studs and a hasp."""
    p = Part("chest-banded", 1)
    h = 0.17
    p.box(-W / 2, W / 2, -D / 2, D / 2, 0.0, h, "wood")
    p.halfcyl(-W / 2, W / 2, 0, h, D / 2, "team", segs=8)
    for x in (-W * 0.3, W * 0.3):
        p.box(x - 0.022, x + 0.022, -D / 2 - 0.006, D / 2 + 0.006, 0.0, h + 0.003, "iron")
        p.halfcyl(x - 0.022, x + 0.022, 0, h, D / 2 + 0.008, "iron", segs=8)
    # a band along the lid's front edge and the hasp hanging over it
    p.box(-W / 2 - 0.004, W / 2 + 0.004, -D / 2 - 0.008, -D / 2 + 0.01, h - 0.025, h + 0.005, "iron")
    p.box(-0.03, 0.03, -D / 2 - 0.016, -D / 2 - 0.004, h - 0.07, h + 0.04, "gold")
    for x in (-W * 0.42, -W * 0.15, W * 0.15, W * 0.42):
        p.cyl((x, -D / 2 - 0.004, h * 0.45), 0.011, 0.01, (0, -1, 0), "gold", segs=6)
    return p


def gilded():
    """An ornate chest: team-painted body and lid, gold corners, feet, rim and a medallion, a knob on top."""
    p = Part("chest-gilded", 2)
    h = 0.16
    z0 = 0.035
    p.box(-W / 2, W / 2, -D / 2, D / 2, z0, z0 + h, "team")
    # a stepped lid: a slab and a smaller raised panel
    p.box(-W / 2 - 0.012, W / 2 + 0.012, -D / 2 - 0.012, D / 2 + 0.012, z0 + h, z0 + h + 0.03, "gold", bevel=0.008)
    p.box(-W / 2 + 0.03, W / 2 - 0.03, -D / 2 + 0.03, D / 2 - 0.03, z0 + h + 0.03, z0 + h + 0.065, "team", bevel=0.01)
    p.blob((0, 0, z0 + h + 0.08), (0.022, 0.022, 0.02), "gold", subdiv=1, jit=0.0)
    # gold corner posts and ball feet
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * W / 2, sy * D / 2
            p.box(x - 0.018, x + 0.018, y - 0.018, y + 0.018, z0, z0 + h, "gold")
            p.blob((x, y, 0.02), (0.026, 0.026, 0.022), "gold", subdiv=1, jit=0.0)
    # a gold rim round the body's foot, and a medallion with a red gem on the front
    p.box(-W / 2 - 0.006, W / 2 + 0.006, -D / 2 - 0.006, D / 2 + 0.006, z0, z0 + 0.02, "gold")
    p.cyl((0, -D / 2, z0 + h * 0.55), 0.045, 0.012, (0, -1, 0), "gold", segs=10)
    p.gem((0, -D / 2 - 0.02, z0 + h * 0.55), 0.02, "gem-red")
    return p


def runic():
    """A squat stone coffer: a heavy slab lid, carved runes on the front and lid glowing in the team colour."""
    p = Part("chest-runic", 3)
    w, d, h = 0.44, 0.3, 0.15
    p.box(-w / 2, w / 2, -d / 2, d / 2, 0.0, h, "stone", bevel=0.01)
    p.box(-w / 2 - 0.02, w / 2 + 0.02, -d / 2 - 0.02, d / 2 + 0.02, h, h + 0.055, "stone-dark", bevel=0.014)
    # chunky corner stones, standing proud of the body, so the coffer's outline differs from the chests'
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (w / 2 - 0.01), sy * (d / 2 - 0.01)
            p.box(x - 0.04, x + 0.04, y - 0.04, y + 0.04, 0.0, h + 0.075, "stone-dark", bevel=0.012)
    # rune strokes on the front, and a ring of them on the lid
    strokes = [((-0.14, 0.04), (-0.14, 0.11)), ((-0.14, 0.08), (-0.1, 0.11)), ((-0.04, 0.04), (0.0, 0.11)), ((0.0, 0.11), (0.04, 0.04)), ((-0.025, 0.07), (0.025, 0.07)), ((0.1, 0.04), (0.1, 0.11)), ((0.1, 0.075), (0.14, 0.05)), ((0.1, 0.075), (0.14, 0.1))]
    for (x0, z0), (x1, z1) in strokes:
        a, b = Vector((x0, -d / 2 - 0.003, z0)), Vector((x1, -d / 2 - 0.003, z1))
        n = Vector((-(z1 - z0), 0, x1 - x0)).normalized() * 0.006
        p.quad([a - n, b - n, b + n, a + n], "rune-glow")
    top = h + 0.056
    for k in range(6):
        a0 = 2 * math.pi * k / 6
        c = Vector((math.cos(a0) * 0.1, math.sin(a0) * 0.06, top))
        t = Vector((-math.sin(a0), math.cos(a0) * 0.6, 0)).normalized() * 0.022
        n = Vector((-t.y, t.x, 0)).normalized() * 0.006
        p.quad([c - t - n, c + t - n, c + t + n, c - t + n], "rune-glow")
    return p


def strongbox():
    """A heavy riveted iron strongbox, a team-coloured wax seal and a big gold padlock on the front."""
    p = Part("chest-strongbox", 4)
    w, d, h = 0.38, 0.27, 0.2
    p.box(-w / 2, w / 2, -d / 2, d / 2, 0.0, h, "iron", bevel=0.012)
    # the lid line and a team-painted lid band
    p.box(-w / 2 - 0.004, w / 2 + 0.004, -d / 2 - 0.004, d / 2 + 0.004, h - 0.05, h - 0.035, "team")
    # rivets along the edges of the front
    for x in (-w * 0.42, -w * 0.21, 0, w * 0.21, w * 0.42):
        for z in (0.03, h - 0.075):
            p.box(x - 0.008, x + 0.008, -d / 2 - 0.008, -d / 2, z - 0.008, z + 0.008, "iron")
    # padlock: a gold body hanging from an iron shackle
    p.box(-0.035, 0.035, -d / 2 - 0.035, -d / 2 - 0.012, h * 0.3, h * 0.3 + 0.06, "gold", bottom=True, bevel=0.006)
    sh = [Vector((math.cos(a) * 0.022, -d / 2 - 0.024, h * 0.3 + 0.06 + math.sin(a) * 0.026)) for a in (math.pi * i / 6 for i in range(7))]
    for a, b in zip(sh, sh[1:]):
        p.cyl(a, 0.006, (b - a).length, b - a, "iron", segs=4)
    # the wax seal on the lid
    p.cyl((0.0, 0.0, h), 0.04, 0.01, (0, 0, 1), "team", segs=10)
    return p


def hoard():
    """No lid at all: a heap of gold coins and gems spilling from a team-coloured sack lying on its side."""
    p = Part("chest-hoard", 5)
    rnd = p.rnd
    # the sack, lying on its side, open toward the front
    p.blob((0.06, 0.06, 0.09), (0.15, 0.11, 0.09), "team", subdiv=2, jit=0.08, floor=0.004)
    p.cyl((0.18, 0.1, 0.08), 0.04, 0.03, (1, 0.3, 0), "rope", segs=8)
    # the spill: a low mound of gold, then coins and gems on and round it
    p.blob((-0.07, -0.04, 0.0), (0.17, 0.13, 0.13), "gold", subdiv=2, jit=0.12, floor=0.004)
    for k in range(14):
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0.05, 0.2)
        c = Vector((-0.08 + math.cos(a) * r, -0.05 + math.sin(a) * r * 0.8, 0.0))
        c.z = max(0.004, 0.12 * (1 - (r / 0.2) ** 2)) + 0.002
        tilt = Vector((rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), 1))
        p.cyl(c, 0.022, 0.006, tilt, "gold", segs=8)
    for k, mat in enumerate(("gem-red", "gem-blue", "gem-green", "gem-red", "gem-blue")):
        a = 2 * math.pi * k / 5 + 0.4
        p.gem((-0.07 + math.cos(a) * 0.08, -0.04 + math.sin(a) * 0.06, 0.1 + rnd.uniform(0, 0.03)), 0.026, mat, spin=a)
    return p


def sack():
    """The hoard when carried: a tied, team-coloured sack sitting upright."""
    p = Part("sack", 6)
    p.blob((0, 0, 0.12), (0.12, 0.11, 0.12), "team", subdiv=2, jit=0.07, floor=0.004)
    p.blob((0, 0, 0.255), (0.035, 0.035, 0.03), "team", subdiv=1, jit=0.1)
    p.cyl((0, 0, 0.225), 0.042, 0.02, (0, 0, 1), "rope", segs=8)
    return p


col = bpy.data.collections.get(NAME) or bpy.data.collections.new(NAME)
if col.name not in bpy.context.scene.collection.children:
    bpy.context.scene.collection.children.link(col)
for o in list(col.objects):
    bpy.data.objects.remove(o, do_unlink=True)
result = {}
for fn in (banded, gilded, runic, strongbox, hoard, sack):
    part = fn()
    result[part.name] = part.finish(col)
