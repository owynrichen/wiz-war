# Treasure model: a kit of chest styles (docs/3d-style-guide.md, Treasures; data/art/treasure-kit.json).
# Run inside Blender. Deterministic. Blender axes: Z up, -Y the front (glTF +Z), origin at the centre of the
# chest's footprint on the floor. About 0.45 of a square wide. Every style carries the player's colour on
# material "team" (tinted by the client); the runic coffer's runes use "rune-glow" (tinted the same).
#
# Collection "treasure", one mesh object per style, named chest-<style>, plus "sack" (the hoard, carried).
# Run treasure_bake.py afterwards for the fine detail (grain, hammering, engraving, chisel marks, weave).
# Gold and iron are properly metallic: the client gives metals a soft studio reflection to show
# (packages/client/src/modelPrep.ts), in the 3D view and the 2D top-down renders.
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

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
    m["flat"] = (*rgb, 1)  # the flat colour; treasure_bake.py multiplies its shade map over it
    return m


MATS = [
    flat("team", "#e8e8e8", 0.6),
    flat("wood", "#7a5634", 0.85),
    flat("wood-dark", "#4e3420", 0.9),
    flat("iron", "#3a3c42", 0.6, metal=0.8),  # dark and rough, so it reads as forged iron, not chrome
    flat("gold", "#e8bb52", 0.25, metal=1.0),
    flat("stone", "#8d9097", 0.9),
    flat("stone-dark", "#5d6067", 0.95),
    flat("rune-glow", "#ffffff", 1.0, emit=1.5),
    flat("rune-halo", "#ffffff", 1.0, emit=1.0),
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
        self.fixed = set()  # faces whose facing is set explicitly (see quad)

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

    def rune(self, c, u, v, size, mat, k):
        """A small glowing rune of 2-3 strokes on a face: c its centre, u/v the face's right and up."""
        shapes = [
            [((0, -1), (0, 1)), ((0, 0.3), (0.7, 0.9))],
            [((-0.6, -1), (0, 1)), ((0, 1), (0.6, -1))],
            [((0, -1), (0, 1)), ((-0.6, 0.5), (0.6, -0.5)), ((-0.6, -0.5), (0.6, 0.5))],
            [((-0.5, -1), (-0.5, 1)), ((-0.5, 1), (0.5, 0.3)), ((0.5, 0.3), (-0.5, -0.3))],
            [((-0.6, -1), (0.6, -1)), ((0, -1), (0, 1)), ((-0.5, 0.6), (0.5, 0.6))],
            [((-0.6, 1), (0.6, -1)), ((-0.6, -1), (0.6, 1))],
        ]
        u, v = Vector(u).normalized(), Vector(v).normalized()
        n = u.cross(v).normalized() * 0.002
        for (x0, y0), (x1, y1) in shapes[k % len(shapes)]:
            a = Vector(c) + (u * x0 + v * y0) * size + n
            b = Vector(c) + (u * x1 + v * y1) * size + n
            d = (b - a).normalized()
            w = d.cross(n).normalized() * size * 0.16
            self.quad([a - w, b - w, b + w, a + w], mat, out=n)
            if mat == "rune-glow":
                # a soft halo round each stroke, wider and just in front, drawn as light by the client
                e = d * size * 0.25
                hw = w * 3.2
                self.quad([a - e - hw + n, b + e - hw + n, b + e + hw + n, a - e + hw + n], "rune-halo", out=n)

    def quad(self, pts, mat, out=None):
        """A flat face; `out` (a direction) fixes which way it faces. Thin overlays (plaques, runes, trims)
        need it: the automatic normal fix can turn them inward, and the bake then shades them black."""
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        if out is not None:
            f.normal_update()
            if f.normal.dot(Vector(out)) < 0:
                f.normal_flip()
            self.fixed.add(f)
        return self.mat([f], mat)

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
        if ob.name not in col.objects:
            for c in ob.users_collection:
                c.objects.unlink(ob)
            col.objects.link(ob)
        me.calc_loop_triangles()
        return len(me.loop_triangles)


W, D = 0.42, 0.28  # chest footprint (x, y)


def banded():
    """A classic domed wooden chest: wooden body and a smooth round wooden lid, iron bands over both, a gold
    hasp and studs. The owner's colour is in the accents: an enamel plaque on the lid, corner caps, a trim."""
    p = Part("chest-banded", 1)
    h = 0.17
    p.box(-W / 2, W / 2, -D / 2, D / 2, 0.0, h, "wood")
    p.halfcyl(-W / 2, W / 2, 0, h, D / 2, "wood", segs=16)
    for x in (-W * 0.3, W * 0.3):
        p.box(x - 0.022, x + 0.022, -D / 2 - 0.006, D / 2 + 0.006, 0.0, h + 0.003, "iron")
        p.halfcyl(x - 0.022, x + 0.022, 0, h, D / 2 + 0.008, "iron", segs=16)
    # the lid's front edge: an iron band with a team-coloured trim under it
    # front layers, each 2 mm or more proud of the one behind it so none fight for depth: the team trim (4 mm)
    # under the vertical bands (6 mm) under the lid's edge band (11 mm, over the bands' curved ends at 8 mm)
    p.box(-W / 2 - 0.004, W / 2 + 0.004, -D / 2 - 0.011, -D / 2 + 0.01, h - 0.025, h + 0.005, "iron")
    p.box(-W / 2 + 0.01, W / 2 - 0.01, -D / 2 - 0.004, -D / 2 + 0.004, h - 0.045, h - 0.027, "team")
    # an enamel plaque curving over the top of the lid, between the bands
    pl = [(math.cos(a) * (D / 2 + 0.003), h + math.sin(a) * (D / 2 + 0.003)) for a in (math.pi * (0.25 + 0.5 * i / 6) for i in range(7))]
    for (y0, z0), (y1, z1) in zip(pl, pl[1:]):
        p.quad([Vector((-0.07, y0, z0)), Vector((0.07, y0, z0)), Vector((0.07, y1, z1)), Vector((-0.07, y1, z1))], "team", out=(0, y0 + y1, z0 + z1 - 2 * h))
    for x in (-0.074, 0.074):
        for (y0, z0), (y1, z1) in zip(pl, pl[1:]):
            p.quad([Vector((x - 0.006, y0 * 1.01, z0 + 0.001)), Vector((x + 0.006, y0 * 1.01, z0 + 0.001)), Vector((x + 0.006, y1 * 1.01, z1 + 0.001)), Vector((x - 0.006, y1 * 1.01, z1 + 0.001))], "gold", out=(0, y0 + y1, z0 + z1 - 2 * h))
    # team-coloured corner caps on the body
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * W / 2, sy * D / 2
            # a cap wrapping the corner: from just outside it, 0.026 inward along both faces
            x0, x1 = sorted((x + 0.003 * sx, x - 0.026 * sx))
            y0, y1 = sorted((y + 0.003 * sy, y - 0.026 * sy))
            p.box(x0, x1, y0, y1, h - 0.04, h + 0.004, "team")
            p.box(x0, x1, y0, y1, 0.0, 0.04, "team")
    # the hasp and studs in gold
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
    """An ornate stone coffer: a stepped plinth, carved frames round every face, corner pillars with caps, a
    stepped lid with a finial, and dozens of small runes glowing in the owner's colour."""
    p = Part("chest-runic", 3)
    rnd = p.rnd
    w, d, h = 0.4, 0.27, 0.15
    z0 = 0.03
    # plinth, a step wider than the body
    p.box(-w / 2 - 0.03, w / 2 + 0.03, -d / 2 - 0.03, d / 2 + 0.03, 0.0, z0, "stone-dark", bevel=0.008)
    p.box(-w / 2, w / 2, -d / 2, d / 2, z0, z0 + h, "stone")
    # carved frames: raised borders round the front, back and ends
    t, f = 0.018, 0.006
    for y in (-d / 2 - f, d / 2):
        p.box(-w / 2, w / 2, y, y + f, z0, z0 + t, "stone-dark")
        p.box(-w / 2, w / 2, y, y + f, z0 + h - t, z0 + h, "stone-dark")
    for x in (-w / 2 - f, w / 2):
        p.box(x, x + f, -d / 2, d / 2, z0, z0 + t, "stone-dark")
        p.box(x, x + f, -d / 2, d / 2, z0 + h - t, z0 + h, "stone-dark")
    # corner pillars with caps
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (w / 2), sy * (d / 2)
            p.box(x - 0.03, x + 0.03, y - 0.03, y + 0.03, z0, z0 + h + 0.02, "stone-dark", bevel=0.008)
            p.box(x - 0.036, x + 0.036, y - 0.036, y + 0.036, z0 + h + 0.02, z0 + h + 0.035, "stone-dark", bevel=0.006)
            p.gem((x, y, z0 + h + 0.05), 0.014, "gold", spin=0.785)
    # stepped lid and a finial
    top = z0 + h
    p.box(-w / 2 - 0.012, w / 2 + 0.012, -d / 2 - 0.012, d / 2 + 0.012, top, top + 0.03, "stone-dark", bevel=0.008)
    p.box(-w / 2 + 0.03, w / 2 - 0.03, -d / 2 + 0.03, d / 2 - 0.03, top + 0.03, top + 0.055, "stone", bevel=0.008)
    p.blob((0, 0, top + 0.075), (0.03, 0.03, 0.03), "stone-dark", subdiv=1, jit=0.0)
    p.gem((0, 0, top + 0.11), 0.02, "gold", spin=0.785)
    # runes: rows inside the frames on every face, round the lid's border, and on the lid's top panel
    k = 0
    for side in (-1, 1):
        y = side * (d / 2 + 0.003)
        for row, zz in enumerate((z0 + h * 0.38, z0 + h * 0.68)):
            for i in range(7):
                x = -w / 2 + 0.05 + i * (w - 0.1) / 6 + (0.012 if row else 0)
                p.rune((x, y, zz), (-side, 0, 0), (0, 0, 1), 0.016, "rune-glow", k)
                k += 1
    for side in (-1, 1):
        x = side * (w / 2 + 0.003)
        for i in range(4):
            yy = -d / 2 + 0.05 + i * (d - 0.1) / 3
            p.rune((x, yy, z0 + h * 0.5), (0, side, 0), (0, 0, 1), 0.016, "rune-glow", k)
            k += 1
    lz = top + 0.031
    for i in range(10):
        x = -w / 2 + 0.02 + i * (w + 0.0 - 0.04) / 9
        p.rune((x, -d / 2 + 0.01, lz), (1, 0, 0), (0, 1, 0), 0.008, "rune-glow", k)
        p.rune((x, d / 2 - 0.01, lz), (1, 0, 0), (0, 1, 0), 0.008, "rune-glow", k + 1)
        k += 2
    for i in range(6):
        a = 2 * math.pi * i / 6
        p.rune((math.cos(a) * 0.08, math.sin(a) * 0.05, top + 0.056), (math.cos(a + 1.57), math.sin(a + 1.57), 0), (math.cos(a), math.sin(a), 0), 0.012, "rune-glow", k)
        k += 1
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


def coin(p, c, tilt, r=0.02):
    """One coin: a thin six-sided disc with a rim."""
    p.cyl(c, r, 0.006, tilt, "gold", segs=6)


def hoard():
    """No lid at all: an open sack lying on its side, its mouth spilling a mound of coins, gems and a few stacks."""
    p = Part("chest-hoard", 5)
    rnd = p.rnd
    # the sack: a bag shape turned about its own axis (bottom, belly, gathered neck, then a flared, folded lip
    # with an inside wall, so the mouth reads as open), lying on its side, mouth toward the front left
    prof = [(0.0, -0.02), (0.08, 0.0), (0.12, 0.06), (0.125, 0.12), (0.1, 0.18), (0.055, 0.22), (0.05, 0.24), (0.075, 0.27), (0.08, 0.28)]
    inner = [(0.07, 0.275), (0.062, 0.26), (0.045, 0.235), (0.05, 0.2)]
    # bag-up (+Z) turned to lie on its side with the mouth toward the front left, at the coins
    axis = Matrix.Translation((0.1, 0.08, 0.095)) @ Matrix.Rotation(-0.5, 4, "Z") @ Matrix.Rotation(math.radians(98), 4, "X") @ Matrix.Diagonal((0.85, 0.85, 0.85, 1))
    folds = lambda r, z, a: r * (1 + 0.06 * math.sin(7 * a + z * 20))  # noqa: E731
    rings = []
    segs = 14
    for r, z in prof + inner:
        rings.append([p.bm.verts.new(axis @ Vector((math.cos(a) * folds(r, z, a), math.sin(a) * folds(r, z, a), z))) for a in (2 * math.pi * i / segs for i in range(segs))])
    fs = [p.bm.faces.new((r0[i], r0[(i + 1) % segs], r1[(i + 1) % segs], r1[i])) for r0, r1 in zip(rings, rings[1:]) for i in range(segs) if (r0[i].co - r1[i].co).length > 1e-6]
    p.mat(fs, "team", smooth=True)
    # the inside of the mouth, dark
    p.mat([p.bm.faces.new(rings[-1][::-1])], "wood-dark")
    # a loosened rope round the neck
    p.cyl(axis @ Vector((0, 0, 0.215)), 0.06, 0.025, (axis.to_3x3() @ Vector((0, 0, 1))), "rope", segs=12)
    # the spill: coins in a mound in front of the mouth, each tipped at random, then a few stacks and gems
    mouth = axis @ Vector((0, 0, 0.28))
    centre = Vector((-0.08, -0.06, 0))
    for i in range(46):
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0, 1) ** 0.6 * 0.17
        x, y = centre.x + math.cos(a) * r, centre.y + math.sin(a) * r * 0.8
        z = 0.004 + 0.075 * max(0.0, 1 - (r / 0.17) ** 2) + rnd.uniform(0, 0.01)
        coin(p, (x, y, z), (rnd.uniform(-0.6, 0.6), rnd.uniform(-0.6, 0.6), 1))
    # a trail of coins from the mouth down to the mound
    for i in range(8):
        t = i / 7
        c = mouth.lerp(centre + Vector((0.05, 0.03, 0.07)), t) + Vector((rnd.uniform(-0.02, 0.02), rnd.uniform(-0.02, 0.02), 0))
        coin(p, c, (rnd.uniform(-0.8, 0.8), rnd.uniform(-0.8, 0.8), 1))
    # a gold core under the coins so no floor shows between them
    p.blob((centre.x, centre.y, 0.0), (0.13, 0.1, 0.06), "gold", subdiv=1, jit=0.1, floor=0.004)
    # stacks
    for sx, sy, n in ((0.05, -0.15, 5), (-0.2, 0.02, 4), (0.12, -0.08, 3)):
        for k in range(n):
            coin(p, (sx + rnd.uniform(-0.003, 0.003), sy + rnd.uniform(-0.003, 0.003), 0.004 + k * 0.0062), (rnd.uniform(-0.05, 0.05), rnd.uniform(-0.05, 0.05), 1))
    for k, mat in enumerate(("gem-red", "gem-blue", "gem-green", "gem-red", "gem-blue", "gem-green")):
        a = 2 * math.pi * k / 6 + 0.4
        r = 0.05 + (k % 2) * 0.06
        p.gem((centre.x + math.cos(a) * r, centre.y + math.sin(a) * r * 0.8, 0.07 - r * 0.25), 0.022, mat, spin=a)
    return p


def sack():
    """The hoard when carried: the same sack, upright and tied shut."""
    p = Part("sack", 6)
    prof = [(0.0, 0.004), (0.09, 0.01), (0.12, 0.07), (0.115, 0.15), (0.07, 0.22), (0.03, 0.245), (0.045, 0.27), (0.03, 0.295), (0.0, 0.3)]
    folds = lambda r, z, a: r * (1 + 0.05 * math.sin(6 * a + z * 25))  # noqa: E731
    segs = 12
    rings = [[p.bm.verts.new((math.cos(a) * folds(r, z, a), math.sin(a) * folds(r, z, a), z)) for a in (2 * math.pi * i / segs for i in range(segs))] for r, z in prof]
    fs = [p.bm.faces.new((r0[i], r0[(i + 1) % segs], r1[(i + 1) % segs], r1[i])) for r0, r1 in zip(rings, rings[1:]) for i in range(segs)]
    p.mat(fs, "team", smooth=True)
    p.cyl((0, 0, 0.235), 0.036, 0.018, (0, 0, 1), "rope", segs=10)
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
