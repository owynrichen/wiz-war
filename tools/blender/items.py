# Dropped item models (docs/3d-style-guide.md, Dropped items): one per item card (item-<card>), plus the
# generic fallback (dropped-item). Run inside Blender. Deterministic. Blender axes: Z up, -Y the front (glTF +Z),
# origin at the centre of the square on the floor; each item lies in the square's front-left corner, about 0.3
# of a square across, so it never hides a wizard standing in the middle. Budget: 1k triangles each.
#
# The Magic Stones are one family: a rounded faceted stone, a glowing glyph on top, each its own colour.
# Glows are plain emissive materials (not tinted by the client): an item looks the same whoever dropped it.
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

CORNER = Matrix.Translation((-0.22, -0.22, 0.0))  # the front-left corner of the square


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


class Item:
    def __init__(self, name, seed):
        self.name = name
        self.bm = bmesh.new()
        self.rnd = random.Random(seed)
        self.mats = []
        self.fixed = set()

    def m(self, name, hexc, rough=0.8, metal=0.0, emit=0.0):
        mat = flat(name, hexc, rough, metal, emit)
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def paint(self, fs, mi, smooth=False):
        for f in fs:
            f.material_index = mi
            f.smooth = smooth
        return fs

    def blob(self, c, size, mi, subdiv=1, jit=0.15, smooth=False, floor=0.004):
        r = bmesh.ops.create_icosphere(self.bm, subdivisions=subdiv, radius=1.0)
        for v in r["verts"]:
            k = 1 + self.rnd.uniform(-jit, jit)
            v.co = Vector(c) + Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2] * k))
            v.co.z = max(v.co.z, floor)
        return self.paint(list({f for v in r["verts"] for f in v.link_faces}), mi, smooth)

    def hull(self, pts, mi):
        vs = [self.bm.verts.new(p) for p in pts]
        res = bmesh.ops.convex_hull(self.bm, input=vs)
        for g in res["geom_interior"] + res["geom_unused"]:
            if isinstance(g, bmesh.types.BMVert) and g.is_valid and not g.link_faces:
                self.bm.verts.remove(g)
        return self.paint([g for g in res["geom"] if isinstance(g, bmesh.types.BMFace)], mi)

    def lathe(self, profile, segs, mi, at=Matrix.Identity(4), smooth=True, cap=True):
        rings = [[self.bm.verts.new(at @ Vector((math.cos(a) * r, math.sin(a) * r, z))) for a in (2 * math.pi * i / segs for i in range(segs))] for r, z in profile]
        fs = [self.bm.faces.new((r0[i], r0[(i + 1) % segs], r1[(i + 1) % segs], r1[i])) for r0, r1 in zip(rings, rings[1:]) for i in range(segs)]
        if cap:
            fs.append(self.bm.faces.new(rings[-1]))
            fs.append(self.bm.faces.new(rings[0][::-1]))
        return self.paint(fs, mi, smooth)

    def box(self, x0, x1, y0, y1, z0, z1, mi, at=Matrix.Identity(4)):
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        for v in r["verts"]:
            v.co = at @ Vector((x0 if v.co.x < 0 else x1, y0 if v.co.y < 0 else y1, z0 if v.co.z < 0 else z1))
        return self.paint(list({f for v in r["verts"] for f in v.link_faces}), mi)

    def glyph(self, lines, c, size, mi, z):
        """Glowing strokes [((x0, y0), (x1, y1))] on a flat top at height z, facing up."""
        for (x0, y0), (x1, y1) in lines:
            a = Vector((c[0] + x0 * size, c[1] + y0 * size, z))
            b = Vector((c[0] + x1 * size, c[1] + y1 * size, z))
            d = (b - a).normalized()
            n = Vector((-d.y, d.x, 0)) * size * 0.14
            f = self.bm.faces.new([self.bm.verts.new(p) for p in (a - n, b - n, b + n, a + n)])
            f.normal_update()
            if f.normal.z < 0:
                f.normal_flip()
            self.fixed.add(f)
            self.paint([f], mi)

    def finish(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=[f for f in self.bm.faces if f not in self.fixed])
        bmesh.ops.transform(self.bm, matrix=CORNER, verts=self.bm.verts)
        me = bpy.data.meshes.get(self.name) or bpy.data.meshes.new(self.name)
        me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
        for mat in self.mats:
            me.materials.append(mat)
        self.bm.to_mesh(me)
        self.bm.free()
        col = bpy.data.collections.get(self.name) or bpy.data.collections.new(self.name)
        if col.name not in bpy.context.scene.collection.children:
            bpy.context.scene.collection.children.link(col)
        for o in list(col.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        ob = bpy.data.objects.new(self.name, me)
        col.objects.link(ob)
        me.calc_loop_triangles()
        return len(me.loop_triangles)


# ---------------------------------------------------------------------------------------------- magic stones

GLYPHS = {
    "boomstone": [((0, -1), (0.5, 0)), ((0.5, 0), (0, 1)), ((0, 1), (-0.4, 0.1)), ((-0.4, 0.1), (0, -1))],  # flame
    "brainstone": [((-0.6, 0.6), (0.6, 0.6)), ((0.6, 0.6), (0.6, -0.4)), ((0.6, -0.4), (-0.3, -0.4)), ((-0.3, -0.4), (-0.3, 0.2)), ((-0.3, 0.2), (0.2, 0.2))],  # swirl
    "lifestone": [((0, -0.9), (-0.7, 0.1)), ((-0.7, 0.1), (-0.35, 0.7)), ((-0.35, 0.7), (0, 0.3)), ((0, 0.3), (0.35, 0.7)), ((0.35, 0.7), (0.7, 0.1)), ((0.7, 0.1), (0, -0.9))],  # heart
    "mightstone": [((-0.6, -0.6), (0.6, -0.6)), ((-0.6, -0.6), (-0.6, 0.6)), ((0.6, -0.6), (0.6, 0.6)), ((-0.6, 0.6), (0.6, 0.6)), ((-0.2, 0.6), (-0.2, 0.0)), ((0.2, 0.6), (0.2, 0.0))],  # fist
    "powerstone": [((0.3, 1), (-0.3, 0.05)), ((-0.3, 0.05), (0.3, 0.05)), ((0.3, 0.05), (-0.3, -1))],  # bolt
    "speedstone": [((-0.8, 0), (0.7, 0)), ((0.7, 0), (0.2, 0.5)), ((0.7, 0), (0.2, -0.5)), ((-0.8, 0.4), (-0.3, 0.4)), ((-0.8, -0.4), (-0.3, -0.4))],  # arrow
    "spellstone": [((0, 1), (0.25, 0.25)), ((0.25, 0.25), (1, 0.15)), ((1, 0.15), (0.35, -0.3)), ((0.35, -0.3), (0.6, -1)), ((0.6, -1), (0, -0.55)), ((0, -0.55), (-0.6, -1)), ((-0.6, -1), (-0.35, -0.3)), ((-0.35, -0.3), (-1, 0.15)), ((-1, 0.15), (-0.25, 0.25)), ((-0.25, 0.25), (0, 1))],  # star
    "visionstone": [((-0.9, 0), (-0.4, 0.45)), ((-0.4, 0.45), (0.4, 0.45)), ((0.4, 0.45), (0.9, 0)), ((0.9, 0), (0.4, -0.45)), ((0.4, -0.45), (-0.4, -0.45)), ((-0.4, -0.45), (-0.9, 0)), ((-0.15, 0.15), (0.15, -0.15)), ((-0.15, -0.15), (0.15, 0.15))],  # eye
}
STONE_COLOURS = {"boomstone": "#ff7a2a", "brainstone": "#9b5de5", "lifestone": "#3ddc84", "mightstone": "#d0402e", "powerstone": "#f1c40f", "speedstone": "#4fc3f7", "spellstone": "#3d6bfe", "visionstone": "#a7f3eb"}


def magic_stone(kind, seed):
    it = Item(f"item-{kind}", seed)
    col = STONE_COLOURS[kind]
    body = it.m(f"stone-{kind}", col, 0.45, emit=0.8)
    glow = it.m(f"glow-{kind}", "#ffffff", 1.0, emit=4.0)
    # a rounded, faceted pebble, flattened on top so the glyph sits on a face
    it.blob((0, 0, 0.045), (0.085, 0.07, 0.05), body, subdiv=2, jit=0.06)
    top = max(v.co.z for v in it.bm.verts) - 0.008
    for v in it.bm.verts:
        v.co.z = min(v.co.z, top)
    it.glyph(GLYPHS[kind], (0, 0), 0.034, glow, top + 0.0015)
    return it


# ---------------------------------------------------------------------------------------------- the others


def bloodshard():
    """A cluster of dark-red crystals growing from a shard, glowing faintly from inside."""
    it = Item("item-bloodshard", 21)
    shard = it.m("bloodshard", "#b0182c", 0.25, emit=1.6)
    rnd = it.rnd

    def crystal(base, tip, r):
        base, tip = Vector(base), Vector(tip)
        q = (tip - base).normalized().to_track_quat("Z", "Y")
        pts = [base + q @ Vector((math.cos(a) * r, math.sin(a) * r, 0)) for a in (2 * math.pi * i / 6 for i in range(6))]
        pts += [base + (tip - base) * 0.75 + q @ Vector((math.cos(a) * r * 0.9, math.sin(a) * r * 0.9, 0)) for a in (2 * math.pi * i / 6 for i in range(6))]
        it.hull(pts + [tip], shard)

    crystal((0, 0, 0.0), (0.01, 0.005, 0.13), 0.028)
    crystal((0.02, 0.01, 0.0), (0.09, 0.04, 0.08), 0.02)
    crystal((-0.015, 0.01, 0.0), (-0.08, 0.03, 0.07), 0.018)
    crystal((0.0, -0.01, 0.0), (0.02, -0.08, 0.06), 0.016)
    # a broken base chunk
    it.hull([Vector((rnd.uniform(-0.05, 0.05), rnd.uniform(-0.04, 0.04), rnd.uniform(0, 0.03))) for _ in range(9)], shard)
    return it


def large_rock():
    it = Item("item-large-rock", 22)
    rock = it.m("rock", "#8a8580", 0.95)
    rock2 = it.m("rock-dark", "#5f5a55", 0.95)
    rnd = it.rnd
    it.hull([Vector((math.cos(a) * 0.09 * rnd.uniform(0.8, 1.1), math.sin(a) * 0.075 * rnd.uniform(0.8, 1.1), z)) for a in (i * 0.7 for i in range(9)) for z in (0.0, 0.05 + rnd.uniform(0, 0.04))] + [Vector((0.015, -0.01, 0.11))], rock)
    it.hull([Vector((0.1 + rnd.uniform(-0.02, 0.02), 0.045 + rnd.uniform(-0.02, 0.02), rnd.uniform(0, 0.035))) for _ in range(8)], rock2)
    return it


def wizardblade():
    it = Item("item-wizardblade", 23)
    steel = it.m("steel", "#c8ced6", 0.25, metal=1.0)
    gold = it.m("gold", "#e8bb52", 0.3, metal=1.0)
    grip = it.m("leather", "#5a3a22", 0.85)
    rune = it.m("blade-rune", "#7fd4ff", 1.0, emit=2.2)
    gem = it.m("gem-blue", "#2f7de0", 0.2)
    # lying flat along a diagonal of the corner: blade, crossguard, grip, pommel
    at = Matrix.Rotation(math.radians(35), 4, "Z")
    z = 0.012
    blade = [Vector(p) for p in ((-0.02, -0.012, z), (0.2, -0.009, z), (0.24, 0, z), (0.2, 0.009, z), (-0.02, 0.012, z))]
    top = [it.bm.verts.new(at @ (p + Vector((0, 0, 0.006)))) for p in blade]
    bot = [it.bm.verts.new(at @ (p - Vector((0, 0, 0.006)))) for p in blade]
    fs = [it.bm.faces.new(top), it.bm.faces.new(bot[::-1])]
    fs += [it.bm.faces.new((bot[i], bot[(i + 1) % 5], top[(i + 1) % 5], top[i])) for i in range(5)]
    it.paint(fs, steel)
    # a glowing rune line down the fuller
    for k in range(4):
        x0 = 0.01 + k * 0.045
        a, b = at @ Vector((x0, 0, z + 0.0065)), at @ Vector((x0 + 0.03, 0, z + 0.0065))
        n = (at.to_3x3() @ Vector((0, 1, 0))) * 0.003
        f = it.bm.faces.new([it.bm.verts.new(p) for p in (a - n, b - n, b + n, a + n)])
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
        it.fixed.add(f)
        it.paint([f], rune)
    it.box(-0.035, -0.022, -0.05, 0.05, z - 0.008, z + 0.01, gold, at=at)
    it.lathe([(0.011, 0), (0.012, 0.03), (0.011, 0.06)], 6, grip, at=at @ Matrix.Translation((-0.035, 0, z)) @ Matrix.Rotation(-math.pi / 2, 4, "Y"))
    it.blob(at @ Vector((-0.1, 0, z)), (0.016, 0.016, 0.014), gold, subdiv=1, jit=0.0)
    it.blob(at @ Vector((-0.1, 0, z + 0.012)), (0.008, 0.008, 0.006), gem, subdiv=1, jit=0.0, floor=0.0)
    return it


def master_key():
    it = Item("item-master-key", 24)
    gold = it.m("gold", "#e8bb52", 0.3, metal=1.0)
    gem = it.m("gem-red", "#d8283c", 0.2)
    at = Matrix.Rotation(math.radians(-25), 4, "Z")
    z = 0.01
    # the bow: a ring of eight segments with a gem in it, then the shaft and a toothed bit
    ring = []
    for i in range(8):
        a = 2 * math.pi * i / 8
        ring.append(at @ Vector((-0.08 + math.cos(a) * 0.04, math.sin(a) * 0.04, z)))
    for i in range(8):
        a, b = ring[i], ring[(i + 1) % 8]
        it.lathe([(0.009, 0), (0.009, (b - a).length)], 5, gold, at=Matrix.Translation(a) @ (b - a).to_track_quat("Z", "Y").to_matrix().to_4x4(), cap=False)
    it.blob(at @ Vector((-0.08, 0, z)), (0.014, 0.014, 0.01), gem, subdiv=1, jit=0.0, floor=0.0)
    it.lathe([(0.008, 0), (0.008, 0.16)], 6, gold, at=at @ Matrix.Translation((-0.04, 0, z)) @ Matrix.Rotation(math.pi / 2, 4, "Y"))
    for k, (x, l) in enumerate(((0.09, 0.03), (0.105, 0.022), (0.12, 0.034))):
        it.box(x - 0.006, x + 0.006, -l, 0.0, z - 0.006, z + 0.006, gold, at=at)
    return it


def fire_cloak():
    """A cloak dropped in a soft heap: deep red folds, hems glowing like embers, a gold clasp on top."""
    it = Item("item-fire-cloak", 25)
    cloth = it.m("cloak-red", "#a3201e", 0.85)
    trim = it.m("cloak-flame", "#ff8a2a", 1.0, emit=1.8)
    clasp = it.m("gold", "#e8bb52", 0.3, metal=1.0)
    # the heap: a flattened dome rippled into radial folds
    r = bmesh.ops.create_icosphere(it.bm, subdivisions=2, radius=1.0)
    for v in r["verts"]:
        a = math.atan2(v.co.y, v.co.x)
        fold = 1 + 0.12 * math.sin(7 * a + v.co.z * 3)
        v.co = Vector((v.co.x * 0.12 * fold, v.co.y * 0.1 * fold, max(0.004, v.co.z * 0.05 + 0.02)))
    it.paint(list({f for v in r["verts"] for f in v.link_faces}), cloth, smooth=True)
    # ember hems: a wavy band round the foot of the heap, and a second fold edge on top
    for k, (rx, ry, z, w) in enumerate(((0.123, 0.103, 0.012, 0.009), (0.07, 0.055, 0.05, 0.006))):
        ring_lo, ring_hi = [], []
        for i in range(28):
            a = 2 * math.pi * i / 28
            fold = 1 + 0.12 * math.sin(7 * a + k)
            ring_lo.append(it.bm.verts.new((math.cos(a) * rx * fold, math.sin(a) * ry * fold, z - w)))
            ring_hi.append(it.bm.verts.new((math.cos(a) * rx * fold, math.sin(a) * ry * fold, z + w)))
        it.paint([it.bm.faces.new((ring_lo[i], ring_lo[(i + 1) % 28], ring_hi[(i + 1) % 28], ring_hi[i])) for i in range(28)], trim, smooth=True)
    it.blob((0.01, -0.02, 0.07), (0.018, 0.018, 0.01), clasp, subdiv=1, jit=0.0, floor=0.0)
    return it


def universal_solvent():
    it = Item("item-universal-solvent", 26)
    glass = it.m("glass", "#b8e6cf", 0.1)
    acid = it.m("acid", "#7cff6b", 0.3, emit=1.4)
    cork = it.m("cork", "#a27a4e", 0.9)
    # a round flask lying on its side, corked, glowing acid inside showing through a band
    at = Matrix.Translation((0, 0, 0.055)) @ Matrix.Rotation(math.radians(80), 4, "Y") @ Matrix.Rotation(math.radians(20), 4, "X")
    it.lathe([(0.0, -0.055), (0.04, -0.05), (0.055, -0.02), (0.05, 0.02), (0.02, 0.045), (0.015, 0.07)], 10, glass, at=at)
    it.lathe([(0.054, -0.03), (0.0555, 0.016)], 10, acid, at=at, cap=False)
    it.lathe([(0.017, 0.07), (0.019, 0.09)], 8, cork, at=at)
    return it


def null_powder():
    it = Item("item-null-powder", 27)
    leather = it.m("leather", "#6b4528", 0.85)
    powder = it.m("null-powder", "#b9b6c8", 0.95)
    string = it.m("string", "#d8c79a", 0.9)
    it.blob((0.03, 0.02, 0.045), (0.06, 0.055, 0.05), leather, subdiv=2, jit=0.08, smooth=True)
    it.lathe([(0.02, 0.085), (0.026, 0.095)], 8, string, at=Matrix.Translation((0.03, 0.02, 0.0)))
    # the spill: a low grey heap and a few puffs in front of the pouch
    it.blob((-0.05, -0.04, 0.0), (0.07, 0.05, 0.02), powder, subdiv=2, jit=0.2, smooth=True)
    for k in range(3):
        it.blob((-0.1 + k * 0.03, -0.08 + k * 0.01, 0.0), (0.02, 0.015, 0.008), powder, subdiv=1, jit=0.2, smooth=True)
    return it


def handful_of_tacks():
    it = Item("item-handful-of-tacks", 28)
    cloth = it.m("cloth", "#8c7a5a", 0.9)
    brass = it.m("tack-head", "#e0b54e", 0.4, metal=0.3)
    steel = it.m("tack", "#dfe6ee", 0.35, metal=0.3)
    rnd = it.rnd
    # a small cloth bundle, open at the front, tacks spilling from it
    it.blob((0.03, 0.03, 0.035), (0.06, 0.055, 0.04), cloth, subdiv=2, jit=0.12, smooth=True)
    for k in range(7):
        c = Vector((-0.06 + rnd.uniform(-0.04, 0.04), -0.04 + rnd.uniform(-0.04, 0.04), 0.004))
        it.lathe([(0.016, 0.0), (0.016, 0.005)], 6, brass, at=Matrix.Translation(c))
        tip = c + Vector((rnd.uniform(-0.01, 0.01), rnd.uniform(-0.01, 0.01), 0.035))
        q = (tip - c).to_track_quat("Z", "Y").to_matrix().to_4x4()
        it.lathe([(0.004, 0.005), (0.0005, (tip - c).length)], 4, steel, at=Matrix.Translation(c) @ q, cap=False)
    return it


def dropped_item():
    it = Item("dropped-item", 29)
    leather = it.m("leather", "#6b4528", 0.85)
    string = it.m("string", "#d8c79a", 0.9)
    gold = it.m("gold", "#e8bb52", 0.3, metal=1.0)
    it.blob((0, 0, 0.05), (0.07, 0.065, 0.055), leather, subdiv=2, jit=0.08, smooth=True)
    it.lathe([(0.022, 0.095), (0.03, 0.105)], 8, string)
    it.blob((0.0, 0.0, 0.118), (0.018, 0.018, 0.016), leather, subdiv=1, jit=0.1, smooth=True)
    it.lathe([(0.016, 0.0), (0.016, 0.004)], 8, gold, at=Matrix.Translation((-0.07, -0.05, 0.002)))
    return it


BUILD = [lambda k=k, i=i: magic_stone(k, 10 + i) for i, k in enumerate(STONE_COLOURS)] + [bloodshard, large_rock, wizardblade, master_key, fire_cloak, universal_solvent, null_powder, handful_of_tacks, dropped_item]
result = {}
for fn in BUILD:
    it = fn()
    result[it.name] = it.finish()
