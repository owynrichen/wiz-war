# Trap models (docs/3d-style-guide.md, Traps): the face-down trap token, and the Booby Trap's spikes.
# Run inside Blender. Deterministic. Blender axes: Z up, -Y the front (glTF +Z), origin at the centre of the
# square on the floor.
#
# Collection "trap" (the token everyone sees; opponents never learn which tokens are real):
#   token      a thick parchment disc with a rim in the owner's colour ("team") and a dark rune on its back
#   face-real  the token's underside, a red spike emblem: shown only when the client flips a real trap over
# Collection "trap-booby-trap" (the real trap: the owner sees it ghosted on its token; everyone sees it spring):
#   plate      an iron pressure plate, rimmed in the owner's colour
#   spikes     a ring of eight iron spikes; the client snaps it up when the trap is sprung
import math
import random

import bmesh
import bpy
from mathutils import Vector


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


MATS = [
    flat("team", "#e8e8e8", 0.6),
    flat("parchment", "#e6d3a3", 0.9),
    flat("ink", "#3a2618", 0.9),
    flat("gold", "#e8bb52", 0.3, metal=1.0),
    flat("iron", "#3a3c42", 0.55, metal=0.8),
    flat("blood", "#9e1c22", 0.6),
]
MI = {m.name: i for i, m in enumerate(MATS)}


class Part:
    def __init__(self, name, seed):
        self.name = name
        self.bm = bmesh.new()
        self.rnd = random.Random(seed)
        self.fixed = set()

    def mat(self, fs, mat, smooth=False):
        for f in fs:
            f.material_index = MI[mat]
            f.smooth = smooth
        return fs

    def disc(self, r, z0, z1, mat, segs=24, top=True, bottom=True, top_mat=None, bottom_mat=None):
        """A short cylinder: a token, a plate, a rim."""
        lo = [self.bm.verts.new((math.cos(a) * r, math.sin(a) * r, z0)) for a in (2 * math.pi * i / segs for i in range(segs))]
        hi = [self.bm.verts.new((math.cos(a) * r, math.sin(a) * r, z1)) for a in (2 * math.pi * i / segs for i in range(segs))]
        self.mat([self.bm.faces.new((lo[i], lo[(i + 1) % segs], hi[(i + 1) % segs], hi[i])) for i in range(segs)], mat, smooth=True)
        if top:
            self.mat([self.bm.faces.new(hi)], top_mat or mat)
        if bottom:
            self.mat([self.bm.faces.new(lo[::-1])], bottom_mat or mat)

    def ring(self, r0, r1, z, mat, segs=24, h=0.0):
        """A flat annulus at height z (h > 0 gives it a little thickness): a rim, an inlay."""
        a = [self.bm.verts.new((math.cos(t) * r0, math.sin(t) * r0, z + h)) for t in (2 * math.pi * i / segs for i in range(segs))]
        b = [self.bm.verts.new((math.cos(t) * r1, math.sin(t) * r1, z + h)) for t in (2 * math.pi * i / segs for i in range(segs))]
        fs = [self.bm.faces.new((a[i], a[(i + 1) % segs], b[(i + 1) % segs], b[i])) for i in range(segs)]
        for f in fs:
            f.normal_update()
            if f.normal.z < 0:
                f.normal_flip()
            self.fixed.add(f)
        return self.mat(fs, mat)

    def strokes(self, lines, z, w, mat, up=True):
        """Flat ink strokes [((x0, y0), (x1, y1))] at height z, facing up (or down for an underside)."""
        for (x0, y0), (x1, y1) in lines:
            a, b = Vector((x0, y0, z)), Vector((x1, y1, z))
            d = (b - a).normalized()
            n = Vector((-d.y, d.x, 0)) * w
            f = self.bm.faces.new([self.bm.verts.new(p) for p in (a - n, b - n, b + n, a + n)])
            f.normal_update()
            if (f.normal.z < 0) == up:
                f.normal_flip()
            self.fixed.add(f)
            self.mat([f], mat)

    def spike(self, base, h, r, mat, segs=5):
        base = Vector(base)
        ring = [self.bm.verts.new(base + Vector((math.cos(a) * r, math.sin(a) * r, 0))) for a in (2 * math.pi * i / segs for i in range(segs))]
        mid = [self.bm.verts.new(base + Vector((math.cos(a) * r * 0.55, math.sin(a) * r * 0.55, h * 0.55))) for a in (2 * math.pi * i / segs for i in range(segs))]
        tip = self.bm.verts.new(base + Vector((0, 0, h)))
        fs = [self.bm.faces.new((ring[i], ring[(i + 1) % segs], mid[(i + 1) % segs], mid[i])) for i in range(segs)]
        fs += [self.bm.faces.new((mid[i], mid[(i + 1) % segs], tip)) for i in range(segs)]
        return self.mat(fs, mat)

    def finish(self, col):
        bmesh.ops.recalc_face_normals(self.bm, faces=[f for f in self.bm.faces if f not in self.fixed])
        me = bpy.data.meshes.get(self.name) or bpy.data.meshes.new(self.name)
        me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
        for m in MATS:
            me.materials.append(m)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.get(self.name) or bpy.data.objects.new(self.name, me)
        ob.data = me
        for c in list(ob.users_collection):
            c.objects.unlink(ob)
        col.objects.link(ob)
        me.calc_loop_triangles()
        return len(me.loop_triangles)


def collection(name):
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    for o in list(col.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return col


R = 0.21  # token radius: about 0.45 of a square across
T = 0.05  # token thickness

# a rune: a circle of six spokes and an eye, as ink strokes
RUNE = [((-0.08, 0.0), (0.08, 0.0)), ((0.0, -0.08), (0.0, 0.08)), ((-0.06, -0.06), (0.06, 0.06)), ((-0.06, 0.06), (0.06, -0.06))]


def token():
    p = Part("token", 1)
    # the parchment body, a thick disc; a team-coloured rim band round its edge and a gold edge on top
    p.disc(R, 0.0, T, "parchment", segs=28)
    p.disc(R + 0.006, 0.012, T - 0.012, "team", segs=28, top=False, bottom=False)
    p.ring(R - 0.018, R + 0.001, T, "gold", segs=28, h=0.001)
    # the back: a dark rune in a ring
    p.ring(0.11, 0.125, T, "ink", segs=24, h=0.0015)
    p.strokes(RUNE, T + 0.0015, 0.008, "ink")
    for k in range(6):
        a = 2 * math.pi * k / 6
        c = (math.cos(a) * 0.15, math.sin(a) * 0.15)
        p.strokes([((c[0] - 0.012, c[1]), (c[0] + 0.012, c[1]))], T + 0.0015, 0.005, "ink")
    return p


def face_real():
    """The underside of a real trap: a red spike emblem in a blood-red ring (seen only when flipped over)."""
    p = Part("face-real", 2)
    z = -0.0015
    rings = [((0.12, 0.14), "blood")]
    for (r0, r1), mat in rings:
        a = [p.bm.verts.new((math.cos(t) * r0, math.sin(t) * r0, z)) for t in (2 * math.pi * i / 24 for i in range(24))]
        b = [p.bm.verts.new((math.cos(t) * r1, math.sin(t) * r1, z)) for t in (2 * math.pi * i / 24 for i in range(24))]
        for i in range(24):
            f = p.bm.faces.new((a[i], b[i], b[(i + 1) % 24], a[(i + 1) % 24]))
            f.normal_update()
            if f.normal.z > 0:
                f.normal_flip()
            p.fixed.add(f)
            p.mat([f], mat)
    # three solid spikes rising from a baseline (a tall one between two short), facing down. Drawn upside
    # down (pointing -Y), because the client flips the token over about X, which turns them upright
    for x, hgt, w in ((-0.055, 0.1, 0.03), (0.0, 0.15, 0.036), (0.055, 0.1, 0.03)):
        base = 0.065
        f = p.bm.faces.new([p.bm.verts.new(v) for v in ((x - w, base, z), (x, base - hgt, z), (x + w, base, z))])
        f.normal_update()
        if f.normal.z > 0:
            f.normal_flip()
        p.fixed.add(f)
        p.mat([f], "blood")
    p.strokes([((-0.1, 0.075), (0.1, 0.075))], z, 0.008, "blood", up=False)
    return p


def plate():
    """The pressure plate: an iron disc set in the floor, a team-coloured inlay ring, rivets round it."""
    p = Part("plate", 3)
    p.disc(0.26, 0.0, 0.022, "iron", segs=28)
    p.ring(0.2, 0.225, 0.022, "team", segs=28, h=0.001)
    p.disc(0.09, 0.022, 0.03, "iron", segs=16)
    for k in range(8):
        a = 2 * math.pi * k / 8 + math.pi / 8
        c = Vector((math.cos(a) * 0.24, math.sin(a) * 0.24, 0.022))
        p.spike(c, 0.006, 0.009, "gold", segs=4)
    return p


def spikes():
    """Eight long iron spikes round the plate, leaning slightly outward, with a few shorter ones between."""
    p = Part("spikes", 4)
    for k in range(8):
        a = 2 * math.pi * k / 8
        base = Vector((math.cos(a) * 0.2, math.sin(a) * 0.2, 0.0))
        p.spike(base, 0.26 + p.rnd.uniform(-0.02, 0.02), 0.03, "iron", segs=5)
        a2 = a + math.pi / 8
        p.spike(Vector((math.cos(a2) * 0.13, math.sin(a2) * 0.13, 0.0)), 0.16, 0.022, "iron", segs=4)
    # a central spike with a bloodied tip
    p.spike(Vector((0, 0, 0.0)), 0.3, 0.032, "iron", segs=5)
    p.spike(Vector((0, 0, 0.21)), 0.09, 0.013, "blood", segs=5)
    return p


result = {}
c1 = collection("trap")
for fn in (token, face_real):
    part = fn()
    result[part.name] = part.finish(c1)
c2 = collection("trap-booby-trap")
for fn in (plate, spikes):
    part = fn()
    result[part.name] = part.finish(c2)
